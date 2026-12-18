import { copyData } from './utils'
import { t } from './i18n'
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

export function toInput(e: Exercise): ExerciseInput {
  const { id: _i, createdAt: _c, updatedAt: _u, builtIn: _b, edited: _e, ...rest } = copyData(e)
  return rest
}

/** Trim and drop empty cues before saving. */
export function cleanInput(e: ExerciseInput): ExerciseInput {
  return { ...e, name: e.name.trim(), description: e.description.trim(), cues: e.cues.map((c) => c.trim()).filter(Boolean) }
}

export function exerciseProblem(e: ExerciseInput): string {
  if (!e.name.trim()) return t('exercise.needName')
  if (!e.muscles.main.length) return t('exercise.needMuscle')
  return ''
}
