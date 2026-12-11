import { MUSCLE_LABEL } from './muscles'
import type { Exercise, Muscle } from './types'

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Matches every word against the name or a muscle label; optional muscle filter (main muscles). */
export function filterExercises(list: Exercise[], query: string, muscles?: Muscle[]): Exercise[] {
  const words = norm(query).split(/\s+/).filter(Boolean)
  return list.filter((e) => {
    if (muscles?.length && !e.muscles.main.some((m) => muscles.includes(m))) return false
    const hay = norm([e.name, ...[...e.muscles.main, ...e.muscles.helps].map((m) => MUSCLE_LABEL[m])].join(' '))
    return words.every((w) => hay.includes(w))
  })
}
