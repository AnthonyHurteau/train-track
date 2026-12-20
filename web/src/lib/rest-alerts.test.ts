import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { alarmSync, MOVE_SETTLE_MS, ON_SCREEN_MS, type Rest } from './rest-alerts'
import { mockFetch } from '@/__tests__/helpers'

describe('alarmSync', () => {
  let now = 0
  let hidden = false
  let rest: Rest = { until: null, title: "Rest's over", body: 'Next: Floor press' }
  let calls: ReturnType<typeof mockFetch>
  const make = (enabled = true) => alarmSync({ enabled: () => enabled, rest: () => rest, now: () => now, hidden: () => hidden })
  /** Requests sent: "PUT 90000" / "DELETE", with keepalive marked "!". */
  const sent = () =>
    calls.map((c) => `${c.init.method}${c.init.body ? ' ' + JSON.parse(c.init.body as string).inMs : ''}${c.init.keepalive ? ' !' : ''}`)
  async function settle(a: ReturnType<typeof alarmSync>) {
    // the body hash runs on crypto.subtle: let the queued requests go through
    for (let i = 0; i < 5; i++) {
      await a.flush()
      await vi.waitFor(() => {})
    }
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    now = 1_000_000
    hidden = false
    rest = { until: null, title: "Rest's over", body: 'Next: Floor press' }
    calls = mockFetch(...Array.from({ length: 10 }, () => ({ status: 204 })))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('sets the alarm when a rest starts and clears it on a skip', async () => {
    const a = make()
    rest.until = now + 90_000
    a.sync()
    rest.until = null
    a.sync()
    await settle(a)
    expect(sent()).toEqual(['PUT 90000', 'DELETE'])
  })

  it('on screen, hands over to the app near the end; set again if the app goes to the background', async () => {
    const a = make()
    rest.until = now + 10_000
    a.sync()
    now += 10_000 - ON_SCREEN_MS + 50
    vi.advanceTimersByTime(10_000 - ON_SCREEN_MS + 50)
    await settle(a)
    expect(sent()).toEqual(['PUT 10000', 'DELETE'])
    hidden = true
    a.sync()
    await settle(a)
    expect(sent().at(-1)).toBe(`PUT ${ON_SCREEN_MS - 50} !`)
  })

  it('sends ±15 s taps on screen once they stop', async () => {
    const a = make()
    rest.until = now + 60_000
    a.sync()
    for (let i = 1; i <= 3; i++) {
      rest.until = now + 60_000 + i * 15_000
      a.sync()
      vi.advanceTimersByTime(MOVE_SETTLE_MS / 2)
    }
    vi.advanceTimersByTime(MOVE_SETTLE_MS)
    await settle(a)
    expect(sent()).toEqual(['PUT 60000', 'PUT 105000'])
  })

  it('a move as the app goes to the background is sent at once, to outlive the page', async () => {
    const a = make()
    rest.until = now + 60_000
    a.sync()
    rest.until = now + 75_000
    hidden = true
    a.sync()
    await settle(a)
    expect(sent()).toEqual(['PUT 60000', 'PUT 75000 !'])
  })

  it('refused (too many starts): set again on the next change, not taken as done', async () => {
    calls = mockFetch({ status: 429, body: { error: 'too_many_attempts' } }, { status: 204 })
    const a = make()
    rest.until = now + 60_000
    a.sync()
    await settle(a)
    a.sync() // same rest, e.g. the app going to the background and back
    await settle(a)
    expect(sent()).toEqual(['PUT 60000', 'PUT 60000'])
  })

  it('back on a rest under way (a reload, the screen reopened): a skip still clears the alarm set before', async () => {
    rest.until = now + 60_000
    const a = make()
    a.sync() // taken as already set: nothing sent again
    rest.until = null
    a.sync()
    await settle(a)
    expect(sent()).toEqual(['DELETE'])
  })

  it('nothing when alerts are off, or for the last second', async () => {
    rest.until = now + 900
    const off = make(false)
    off.sync()
    hidden = true
    make().sync()
    await settle(off)
    expect(sent()).toEqual([])
  })

  it('a rest under way while alerts are off (not yet known after a reload): its alarm from before is cleared', async () => {
    rest.until = now + 60_000
    const off = make(false)
    off.sync()
    await settle(off)
    expect(sent()).toEqual(['DELETE'])
  })
})

describe('the device subscription', () => {
  const KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
  const keyBytes = () => Uint8Array.from(atob(KEY.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)).buffer
  function device() {
    const sub = { endpoint: 'https://web.push.apple.com/x', options: { applicationServerKey: keyBytes() }, toJSON: () => ({ endpoint: 'https://web.push.apple.com/x' }), unsubscribe: vi.fn(async () => true) }
    const reg = { pushManager: { getSubscription: vi.fn(async () => sub), subscribe: vi.fn(async () => sub) } }
    vi.stubGlobal('PushManager', class {})
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: vi.fn(async () => 'granted') })
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => reg, ready: Promise.resolve(reg) } })
    return sub
  }
  afterEach(() => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it("stays with the account that turned it on; another account doesn't inherit it", async () => {
    const { enableAlerts, refreshSubscription, alertsOn } = await import('./rest-alerts')
    const sub = device()
    const calls = mockFetch({ status: 200, body: { publicKey: KEY } }, { status: 204 }, { status: 204 })
    expect(await enableAlerts('ana')).toBe('on')
    await refreshSubscription('ana')
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(['GET /api/push', 'PUT /api/push/subscription', 'PUT /api/push/subscription'])
    expect(sub.unsubscribe).not.toHaveBeenCalled()

    await refreshSubscription('ben') // ana's session ended without a sign-out
    expect(sub.unsubscribe).toHaveBeenCalledOnce()
    expect(calls).toHaveLength(3) // nothing registered for ben
    expect(alertsOn.value).toBe(false)
  })

  it('a subscription the server refuses (a push service it doesn\'t send to) is dropped: nothing reads as "on"', async () => {
    vi.resetModules()
    const { enableAlerts, alertsOn } = await import('./rest-alerts')
    const sub = device()
    mockFetch({ status: 200, body: { publicKey: KEY } }, { status: 400, body: { error: 'bad_request', message: 'x', reason: 'push_service', vars: {} } })
    await expect(enableAlerts('ana')).rejects.toMatchObject({ reason: 'push_service' })
    expect(sub.unsubscribe).toHaveBeenCalledOnce()
    expect(alertsOn.value).toBe(false)
    expect(localStorage.getItem('tt.push-user')).toBeNull()
  })

  it("keeps the subscription when the server can't be asked (offline, an error), and tries again later", async () => {
    const { enableAlerts } = await import('./rest-alerts')
    const sub = device()
    mockFetch({ status: 200, body: { publicKey: KEY } }, { status: 204 })
    expect(await enableAlerts('ana')).toBe('on')
    vi.resetModules()
    const fresh = await import('./rest-alerts') // a new page load: the key not known yet
    const calls = mockFetch({ status: 403, body: { error: 'password_change_required' } }, { status: 200, body: { publicKey: KEY } }, { status: 204 })
    await fresh.refreshSubscription('ana')
    expect(sub.unsubscribe).not.toHaveBeenCalled()
    await fresh.refreshSubscription('ana')
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(['GET /api/push', 'GET /api/push', 'PUT /api/push/subscription'])
    expect(fresh.alertsOn.value).toBe(true)
  })
})

describe('clearAlarm', () => {
  afterEach(() => {
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('right after a reload (alerts not known yet), clears the alarm on a device subscribed before', async () => {
    const { clearAlarm, alertsOn } = await import('./rest-alerts')
    alertsOn.value = false
    let calls = mockFetch({ status: 204 })
    await clearAlarm()
    expect(calls).toEqual([]) // never subscribed here: no alarm to clear
    localStorage.setItem('tt.push-user', 'ana')
    calls = mockFetch({ status: 204 })
    await clearAlarm()
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(['DELETE /api/push/alarm'])
  })
})
