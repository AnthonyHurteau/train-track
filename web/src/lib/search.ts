import { muscleLabel } from './muscles'
import { locale } from './i18n'
import { searchNames, shownName } from './exercise-text'
import type { Exercise, Muscle } from './types'

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** By the name shown, in the app's language. */
export const byShownName = (a: Exercise, b: Exercise) => shownName(a).localeCompare(shownName(b), locale.value, { sensitivity: 'base' })

/**
 * Matches every word against the name (as shown, or a built-in's English) or a muscle's name (in the current
 * language); optional muscle filter (main muscles). Sorted by the name shown.
 */
export function filterExercises(list: Exercise[], query: string, muscles?: Muscle[]): Exercise[] {
  const words = norm(query).split(/\s+/).filter(Boolean)
  return list
    .filter((e) => {
      if (muscles?.length && !e.muscles.main.some((m) => muscles.includes(m))) return false
      const hay = norm([...searchNames(e), ...[...e.muscles.main, ...e.muscles.helps].map(muscleLabel)].join(' '))
      return words.every((w) => hay.includes(w))
    })
    .sort(byShownName)
}

/**
 * Exercises like `ex` (for a swap): sharing a main muscle, most shared first (then most help muscles
 * shared, then by name); `ex` itself left out.
 */
export function similarExercises(list: Exercise[], ex: Exercise): Exercise[] {
  const shared = (a: Muscle[], b: Muscle[]) => a.filter((m) => b.includes(m)).length
  return list
    .filter((e) => e.id !== ex.id && shared(e.muscles.main, ex.muscles.main) > 0)
    .map((e) => ({ e, main: shared(e.muscles.main, ex.muscles.main), all: shared([...e.muscles.main, ...e.muscles.helps], [...ex.muscles.main, ...ex.muscles.helps]) }))
    .sort((a, b) => b.main - a.main || b.all - a.all || byShownName(a.e, b.e))
    .map((x) => x.e)
}
