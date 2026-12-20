/**
 * Rest alerts: a "rest's over" notification when the app isn't in front (phone locked, another app).
 *
 * A web app can't show a live countdown in the notification bar (that's native-only), and once it's in
 * the background its timers stop. So the server sends a Web Push at the end of the rest (`api/src/push.rs`).
 * Per device: turned on in Settings, it subscribes this browser and the server keeps the subscription.
 *
 * During a rest, `syncAlarm` keeps the server's alarm in step: set while there's time left, moved by
 * ±15 s, cleared on skip. In the last seconds, if the app is on screen, it's cleared too: the app's own
 * cue does the job, a notification on top would be noise. If the app goes to the background then, it's
 * set again.
 */
import { ref } from 'vue'
import { api } from './api'
import { isDemo } from './demo'

/** Alerts are on for this device (known after `alertStatus`, `enableAlerts` or `refreshSubscription`). */
export const alertsOn = ref(false)

/** localStorage: the account this device's subscription was made for (another account must opt in itself). */
const OWNER_KEY = 'tt.push-user'

/** Leave the alert to the app itself when it's on screen this close to the end. */
export const ON_SCREEN_MS = 3000
/** ±15 s taps on screen are sent once they stop (each new alarm starts a worker; the server limits them). */
export const MOVE_SETTLE_MS = 800

export type AlertStatus = 'unsupported' | 'install' | 'unavailable' | 'denied' | 'off' | 'on'

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** iOS allows Web Push only in an app added to the Home Screen. */
function needsInstall() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  return ios && !standalone
}

let key: Promise<string | null | undefined> | undefined
/**
 * The server's VAPID public key, null when it has none (alerts off on this server), undefined when it
 * couldn't be asked (offline, an error: not an answer, asked again next time).
 */
function serverKey(): Promise<string | null | undefined> {
  key ??= api.get<{ publicKey: string | null }>('/push').then((r) => r.publicKey).catch(() => {
    key = undefined
    return undefined
  })
  return key
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  // no service worker in dev (vite serve): then alerts aren't available
  const reg = await navigator.serviceWorker.getRegistration()
  return reg ? navigator.serviceWorker.ready : undefined
}

function bytes(b64url: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64url.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(s.length))
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i])

export async function alertStatus(): Promise<AlertStatus> {
  // the demo never touches this device's subscription (it may be a real account's)
  const s = isDemo() ? 'unavailable' : await status()
  alertsOn.value = s === 'on'
  return s
}
async function status(): Promise<AlertStatus> {
  if (!supported()) return needsInstall() ? 'install' : 'unsupported'
  if (!(await serverKey()) || !(await registration())) return 'unavailable'
  if (Notification.permission === 'denied') return 'denied'
  const sub = await (await registration())!.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

/** Subscribes this device for `user`. Returns the new status. */
export async function enableAlerts(user: string): Promise<AlertStatus> {
  if (isDemo()) return 'unavailable'
  // first, while still in the tap: iOS asks only from a user gesture
  const permission = await Notification.requestPermission()
  const k = await serverKey()
  const reg = await registration()
  if (!k || !reg) return 'unavailable'
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'
  const applicationServerKey = bytes(k)
  let sub = await reg.pushManager.getSubscription()
  // made with another server key (a new VAPID key): it can't be used, start over
  if (sub && !sameKey(sub.options.applicationServerKey, applicationServerKey)) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  try {
    await api.put('/push/subscription', sub.toJSON())
  } catch (e) {
    // refused (a push service the server doesn't send to) or failed: no subscription left that reads as "on"
    await sub.unsubscribe().catch(() => {})
    throw e
  }
  localStorage.setItem(OWNER_KEY, user)
  alertsOn.value = true
  return 'on'
}

export async function disableAlerts(): Promise<AlertStatus> {
  if (isDemo()) return 'unavailable'
  alertsOn.value = false
  const sub = await (await registration())?.pushManager.getSubscription()
  if (sub) {
    await api.post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {})
    await sub.unsubscribe()
  }
  localStorage.removeItem(OWNER_KEY)
  return 'off'
}

/**
 * On app start, signed in as `user`: tells the server again about this device's subscription (it forgets
 * one the push service called gone; a browser may also renew it). Drops one made for another server key,
 * or for another account (signed out without a sign-out, an expired session: that account's alerts stop
 * here, and this one turns them on itself if it wants them).
 */
export async function refreshSubscription(user: string) {
  if (!supported() || isDemo()) return
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub || Notification.permission !== 'granted') return
  const k = await serverKey()
  // no answer: keep the subscription as it is (dropping it would end this device's alerts for good)
  if (k === undefined) return
  if (!k || !sameKey(sub.options.applicationServerKey, bytes(k)) || localStorage.getItem(OWNER_KEY) !== user) {
    localStorage.removeItem(OWNER_KEY)
    alertsOn.value = false
    return void (await sub.unsubscribe())
  }
  alertsOn.value = true
  await api.put('/push/subscription', sub.toJSON()).catch(() => {})
}

/** Signing out: this device stops getting that account's alerts. */
export async function forgetDevice() {
  alertsOn.value = false
  if (!supported() || isDemo()) return
  localStorage.removeItem(OWNER_KEY)
  const sub = await (await registration())?.pushManager.getSubscription()
  if (!sub) return
  await api.post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {})
  await sub.unsubscribe().catch(() => {})
}

/**
 * A rest that won't end on this screen any more (a workout started or discarded, signing out): no alert.
 * Sent also while alerts aren't known to be on, on a device subscribed before (right after a reload, until
 * `refreshSubscription` has said): at worst a DELETE of nothing.
 */
export function clearAlarm(): Promise<void> {
  if (!alertsOn.value && (isDemo() || !localStorage.getItem(OWNER_KEY))) return Promise.resolve()
  return api.del('/push/alarm').then(() => {}, () => {})
}

export interface Rest {
  /** Epoch ms, or null when no rest is under way. */
  until: number | null
  title: string
  body: string
}

/**
 * Keeps the server's alarm in step with the rest. Call `sync` whenever the rest or the app's visibility
 * changes; it schedules its own calls (the hand-over near the end, a settled move). Requests are best
 * effort, sent one at a time in order.
 */
export function alarmSync(opts: { enabled: () => boolean; rest: () => Rest; now?: () => number; hidden?: () => boolean }) {
  const now = opts.now ?? Date.now
  const hidden = opts.hidden ?? (() => document.visibilityState === 'hidden')
  /**
   * The rest end the server's alarm is set for. A rest already under way when this starts (back on the session
   * screen, or a reload) may have one set by the screen before: taken as set, so a skip, a move or the hand-over
   * still reaches the server (at worst a DELETE of nothing).
   */
  // whether alerts are on isn't known yet after a reload (it waits on the service worker): assumed set either way
  const first = opts.rest().until
  let armed: number | null = first !== null && first - now() > 1000 ? first : null
  let handOver: ReturnType<typeof setTimeout> | undefined
  let settle: ReturnType<typeof setTimeout> | undefined
  let queue = Promise.resolve()
  /**
   * One request at a time, in order: a quick +15 s then a move to the background must not land the other
   * way round (the server would keep the older time). Usually nothing is in flight when the app goes away.
   */
  const send = (f: () => Promise<unknown>, failed?: () => void) => {
    queue = queue.then(() => f().then(() => {}, () => failed?.()))
  }

  function sync(settled = false) {
    clearTimeout(handOver)
    clearTimeout(settle)
    settle = undefined
    const r = opts.rest()
    const left = r.until === null ? 0 : r.until - now()
    const want = opts.enabled() && r.until !== null && left > 1000 && (hidden() || left > ON_SCREEN_MS)
    if (want && armed !== r.until) {
      if (armed !== null && !hidden() && !settled) {
        // a move on screen (±15 s): send it once the taps stop
        settle = setTimeout(() => sync(true), MOVE_SETTLE_MS)
      } else {
        const until = r.until!
        armed = until
        // a duration, not a clock time: the phone's clock may be off from the server's
        const body = { inMs: Math.max(0, until - now()), title: r.title, body: r.body }
        // going to the background: the page may be frozen right after, so the request must outlive it
        const keepalive = hidden()
        // refused (too many, or too far ahead): the server dropped the alarm; set it again on the next change
        send(() => api.put('/push/alarm', body, { keepalive }), () => armed === until && (armed = null))
      }
    } else if (!want && armed !== null) {
      armed = null
      const keepalive = hidden()
      send(() => api.del('/push/alarm', { keepalive }))
    }
    // On screen with an alarm set: hand over to the app's own cue when the end is near.
    if (armed !== null && !hidden()) handOver = setTimeout(() => sync(), Math.max(0, left - ON_SCREEN_MS) + 50)
  }
  return {
    sync: () => sync(),
    stop: () => {
      clearTimeout(handOver)
      clearTimeout(settle)
    },
    /** Resolves once the requests sent so far are done (tests). */
    flush: () => queue,
  }
}
