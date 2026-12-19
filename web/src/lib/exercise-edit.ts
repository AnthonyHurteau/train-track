import { copyData } from './utils'
import { t } from './i18n'
import { shownCues, shownDescription, shownName } from './exercise-text'
import type { Exercise, ExerciseInput, Muscle } from './types'

type Muscles = Exercise['muscles']

/** none → main → helps → none. Main is capped at 6 (server rule); a full main skips to helps. */
export function cycleMuscle(m: Muscles, muscle: Muscle): Muscles {
  const main = m.main.filter((x) => x !== muscle)
  const helps = m.helps.filter((x) => x !== muscle)
  if (m.main.includes(muscle)) return { main, helps: helps.length < 6 ? [...helps, muscle] : helps }
  if (m.helps.includes(muscle)) return { main, helps }
  if (main.length < 6) return { main: [...main, muscle], helps }
  return { main, helps: helps.length < 6 ? [...helps, muscle] : helps }
}

export function blankExercise(): ExerciseInput {
  return {
    name: '', description: '', cues: [], muscles: { main: [], helps: [] }, tracking: 'reps', perSide: false,
    equipment: 'dumbbell', animation: null, status: 'active',
  }
}

/** The editor's starting point: a built-in's words as shown (in French when the app is, see `lib/exercise-text`). */
export function toInput(e: Exercise): ExerciseInput {
  const { id: _i, createdAt: _c, updatedAt: _u, builtIn: _b, edited: _e, fr: _f, ...rest } = copyData(e)
  return { ...rest, name: shownName(e), description: shownDescription(e), cues: [...shownCues(e)] }
}

/** Trim and drop empty cues before saving. */
export function cleanInput(e: ExerciseInput): ExerciseInput {
  return { ...e, name: e.name.trim(), description: e.description.trim(), cues: e.cues.map((c) => c.trim()).filter(Boolean) }
}

/**
 * What to save from an edit of `from` that started as `shown` (`toInput(from)` then): cleaned, and each text
 * left as it was shown saved as stored. So a built-in edited in French keeps the catalog's English for the
 * fields not touched, and the API records no edit for them (their French stays); a changed one saves as typed.
 */
export function inputToSave(draft: ExerciseInput, from: Exercise, shown: ExerciseInput): ExerciseInput {
  const d = cleanInput(draft)
  const s = cleanInput(shown)
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
  return {
    ...d,
    name: d.name === s.name ? from.name : d.name,
    description: d.description === s.description ? from.description : d.description,
    cues: same(d.cues, s.cues) ? [...from.cues] : d.cues,
  }
}

export function exerciseProblem(e: ExerciseInput): string {
  if (!e.name.trim()) return t('exercise.needName')
  if (!e.muscles.main.length) return t('exercise.needMuscle')
  return ''
}
