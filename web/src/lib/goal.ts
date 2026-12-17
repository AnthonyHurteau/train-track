/**
 * The weekly goal: days a week the account means to train (1–7). It comes in with the account's preferences
 * (`lib/theme` fetches them) and is saved on its own (the API keeps the look). Unset: the active rotation's
 * length stands in (a 4-workout rotation, 4 days), within 1–7.
 */
import { ref } from 'vue'
import { api, sendNow, sha256Hex } from './api'
import { isDemo } from './demo'
import { queuePrefs } from './prefs-queue'

export const weeklyGoal = ref<number | undefined>()

/** From the account's preferences (anything unusable reads as not set). */
export function receivedGoal(g: unknown) {
  weeklyGoal.value = typeof g === 'number' && Number.isInteger(g) && g >= 1 && g <= 7 ? g : undefined
}

export const defaultGoal = (rotationLength: number) => Math.min(7, Math.max(1, rotationLength || 3))

let edits = 0
/** Counts changes made here (the account's fetched goal doesn't replace a newer one). */
export const goalEdits = () => edits

interface Waiting {
  timer: ReturnType<typeof setTimeout>
  n: number
  done: Array<() => void>
  payload: string
  sha?: string
}
let pending: Waiting | undefined
/** Sets it now and saves it a moment later (a stepper held through several values saves once, the last). */
export function setWeeklyGoal(n: number, waitMs = 600): Promise<void> {
  edits++
  weeklyGoal.value = n
  const done = pending?.done ?? []
  if (pending) clearTimeout(pending.timer)
  const payload = JSON.stringify({ weeklyGoal: n })
  return new Promise((resolve) => {
    done.push(resolve)
    const p: Waiting = { timer: setTimeout(() => void flushGoal(), waitMs), n, done, payload }
    pending = p
    // hashed ahead: a page being closed can then send it at once (`leave`)
    void sha256Hex(payload).then((h) => (p.sha = h), () => {})
  })
}

/** A goal waiting with its body hashed: closing the page now sends it in the same call (for tests). */
export const goalReadyToLeave = () => !!pending?.sha

/** Saves a waiting goal now (the account signs out, or the app goes to the background). */
export function flushGoal(keepalive = false): Promise<void> {
  const p = pending
  if (!p) return Promise.resolve()
  pending = undefined
  clearTimeout(p.timer)
  return queuePrefs(() => api.put('/preferences', { weeklyGoal: p.n }, { keepalive })).then(() => p.done.forEach((r) => r()))
}

/**
 * The page is being closed within the wait: sent in this very call (nothing awaited would run). It skips
 * the save queue: the API merges only the fields sent, and a look being saved sends none of the goal's; a
 * goal save still queued here dies with the page.
 */
function leave() {
  const p = pending
  if (!p) return
  if (!p.sha || isDemo()) return void flushGoal(true)
  pending = undefined
  clearTimeout(p.timer)
  void sendNow('PUT', '/preferences', p.payload, p.sha)
    .catch(() => {})
    .then(() => p.done.forEach((r) => r()))
}
if (typeof document !== 'undefined') {
  // to the background (the page lives on, and may be killed there): saved now, in order behind other saves
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && void flushGoal(true))
  window.addEventListener('pagehide', leave)
}

/** Signed out: forget it (`flushGoal` first, while still signed in, to keep a step just made). */
export function forgetGoal() {
  if (pending) clearTimeout(pending.timer)
  pending?.done.forEach((r) => r())
  pending = undefined
  weeklyGoal.value = undefined
}
