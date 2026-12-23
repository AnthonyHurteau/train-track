/**
 * A workout's words as shown: in the app's language where it has them (`fr`), else as stored. Like a built-in
 * exercise's (`exercise-text`): a field the user changes reads as they typed it, in every language.
 */
import { locale } from './i18n'
import type { SessionLog, Workout } from './types'

const FIELDS = ['name', 'focus', 'notes'] as const
type Named = Pick<Workout, 'name' | 'fr'>

export function workoutName(w: Named): string
export function workoutName(w: Named | undefined): string | undefined
export function workoutName(w: Named | undefined): string | undefined {
  return w && ((locale.value === 'fr' ? w.fr?.name : undefined) ?? w.name)
}

/** The workout with its words in the app's language in place of the stored ones (`fr` stays along). */
export function shownWorkout(w: Workout): Workout {
  return locale.value === 'fr' && w.fr ? { ...w, ...w.fr } : w
}

/** A log's workout name: the workout's as shown, unless it was renamed since (or is gone): as logged. */
export function loggedName(l: Pick<SessionLog, 'workoutId' | 'workoutName'>, workouts: Map<string, Workout>): string {
  const w = workouts.get(l.workoutId)
  return w?.name === l.workoutName ? workoutName(w) : l.workoutName
}

/**
 * What to save of a `draft` made from `shown` (`shownWorkout(stored)` when the edit started): a field left
 * alone keeps its stored words in both languages, a changed one is the typed text for every language.
 */
export function wordsToSave<T extends Pick<Workout, (typeof FIELDS)[number] | 'fr'>>(draft: T, shown: Workout, stored: Workout): T {
  const out = { ...draft }
  const fr = { ...stored.fr }
  for (const k of FIELDS) {
    if (draft[k] === shown[k]) out[k] = stored[k]
    else delete fr[k]
  }
  if (Object.keys(fr).length) out.fr = fr
  else delete out.fr
  return out
}
