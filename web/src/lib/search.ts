import { muscleLabel } from './muscles'
import type { Exercise, Muscle } from './types'

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Matches every word against the name or a muscle's name (in the current language); optional muscle filter (main muscles). */
export function filterExercises(list: Exercise[], query: string, muscles?: Muscle[]): Exercise[] {
  const words = norm(query).split(/\s+/).filter(Boolean)
  return list.filter((e) => {
    if (muscles?.length && !e.muscles.main.some((m) => muscles.includes(m))) return false
    const hay = norm([e.name, ...[...e.muscles.main, ...e.muscles.helps].map(muscleLabel)].join(' '))
    return words.every((w) => hay.includes(w))
  })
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
    .sort((a, b) => b.main - a.main || b.all - a.all || a.e.name.localeCompare(b.e.name))
    .map((x) => x.e)
}
