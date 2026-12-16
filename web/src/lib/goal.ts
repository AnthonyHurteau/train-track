/**
 * The weekly goal: days a week the account means to train (1–7). It comes in with the account's preferences
 * (`lib/theme` fetches them) and is saved on its own (the API keeps the look). Unset: the active rotation's
 * length stands in (a 4-workout rotation, 4 days), within 1–7.
 */
import { ref } from 'vue'
import { api } from './api'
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

let pending: ReturnType<typeof setTimeout> | undefined
/** Sets it now and saves it a moment later (a stepper held through several values saves once). */
export function setWeeklyGoal(n: number, waitMs = 600): Promise<void> {
  edits++
  weeklyGoal.value = n
  clearTimeout(pending)
  return new Promise((resolve) => {
    pending = setTimeout(() => void queuePrefs(() => api.put('/preferences', { weeklyGoal: n })).then(() => resolve()), waitMs)
  })
}

/** Signed out: forget it. */
export function forgetGoal() {
  clearTimeout(pending)
  weeklyGoal.value = undefined
}
