import { animationFor } from '@/animations'
import type { Exercise, PlateInventory } from './types'

/** A dumbbell you can build: its weight and the plates on each side, heaviest first. */
export interface Load {
  kg: number
  platesPerSide: number[]
}

const round2 = (x: number) => Math.round(x * 100) / 100

/**
 * Every weight you can build on `dumbbells` identical dumbbells at once, plates
 * symmetric on both sides. For each weight, the way with the fewest plates.
 */
export function loadOptions(inv: PlateInventory, dumbbells: number): Load[] {
  const n = Math.max(1, dumbbells)
  const sizes = [...inv.plates].filter((p) => p.kg > 0).sort((a, b) => b.kg - a.kg)
  const base = inv.handleKg + inv.collarsKg
  const best = new Map<number, number[]>()
  const walk = (i: number, side: number[]) => {
    if (i === sizes.length) {
      const kg = round2(base + 2 * side.reduce((s, p) => s + p, 0))
      const prev = best.get(kg)
      if (!prev || side.length < prev.length) best.set(kg, [...side])
      return
    }
    const { kg, count } = sizes[i]!
    const max = Math.floor(count / (2 * n))
    for (let k = 0; k <= max; k++) walk(i + 1, [...side, ...Array<number>(k).fill(kg)])
  }
  walk(0, [])
  return [...best].map(([kg, platesPerSide]) => ({ kg, platesPerSide })).sort((a, b) => a.kg - b.kg)
}

/** Option closest to `kg` (ties → lighter); undefined when there are none. */
export function nearestLoad(options: Load[], kg: number): Load | undefined {
  let best: Load | undefined
  for (const o of options) if (!best || Math.abs(o.kg - kg) < Math.abs(best.kg - kg) - 1e-9) best = o
  return best
}

export function formatKg(kg: number): string {
  return `${round2(kg).toLocaleString('en', { maximumFractionDigits: 2 })}`
}

/**
 * Seed exercises held with one bell that have no animation yet (the animation's `dumbbell.grip` says it
 * once they do): two hands on one bell, or one arm at a time. The wrist curls are a bell in each hand
 * (the user's call), so they are not in it.
 */
const ONE_BELL = new Set([
  'goblet-squat', 'overhead-triceps-extension', 'single-leg-calf-raise', 'one-arm-row',
  'wrist-rotation', 'hammer-tilt',
])

/**
 * How many dumbbells the exercise uses at once: its animation's grip (`pair` = 2, `goblet` / `near` = 1),
 * else the seed list above, else 2 (a pair, the picker's usual default).
 */
export function dumbbellsUsed(ex: Pick<Exercise, 'id' | 'animation'>): 1 | 2 {
  const grip = animationFor(ex)?.dumbbell?.grip
  if (grip) return grip === 'pair' ? 2 : 1
  return ONE_BELL.has(ex.id) ? 1 : 2
}
