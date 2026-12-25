import { animationFor } from '@/animations'
import type { Exercise, PlateInventory } from './types'
import { num, t } from './i18n'

/** A dumbbell you can use: its weight and the plates on each side, heaviest first; or a fixed one (no plates). */
export interface Load {
  kg: number
  platesPerSide: number[]
  fixed?: true
}

const round2 = (x: number) => Math.round(x * 100) / 100

/** Per-side weights are summed in grams: exact, and each a key of its own. */
const GRAMS = 1000

/** The best way to make a per-side weight from some sizes on: fewest plates, then fewest of the heaviest. */
interface Way {
  plates: number
  /** Plates of this layer's size. */
  k: number
  /** The per-side grams left to the lighter sizes. */
  rest: number
}

/**
 * Every weight you can build on `dumbbells` identical modular dumbbells at once, plates symmetric on
 * both sides. For each weight, the way with the fewest plates (on a tie, the fewest of the heavier sizes).
 * A subset sum over per-side weights, lightest size first: each layer keeps one way per weight.
 */
export function buildable(inv: PlateInventory, dumbbells: number): Load[] {
  const n = Math.max(1, dumbbells)
  const sizes = [...inv.plates].filter((p) => p.kg > 0).sort((a, b) => b.kg - a.kg)
  const base = inv.handleKg + inv.collarsKg
  // layers[i]: per-side grams → the best way using sizes i.. (layers[sizes.length]: nothing on it)
  const layers: Map<number, Way>[] = Array.from({ length: sizes.length + 1 }, () => new Map())
  layers[sizes.length]!.set(0, { plates: 0, k: 0, rest: 0 })
  for (let i = sizes.length - 1; i >= 0; i--) {
    const g = Math.round(sizes[i]!.kg * GRAMS)
    const max = Math.floor(sizes[i]!.count / (2 * n))
    const layer = layers[i]!
    for (const [w, way] of layers[i + 1]!)
      for (let k = 0; k <= max; k++) {
        const at = w + k * g
        const plates = way.plates + k
        const prev = layer.get(at)
        if (!prev || plates < prev.plates || (plates === prev.plates && k < prev.k)) layer.set(at, { plates, k, rest: w })
      }
  }
  const best = new Map<number, { plates: number; w: number }>()
  for (const [w, way] of layers[0]!) {
    const kg = round2(base + (2 * w) / GRAMS)
    const prev = best.get(kg)
    if (!prev || way.plates < prev.plates) best.set(kg, { plates: way.plates, w })
  }
  const platesFor = (w: number) => {
    const side: number[] = []
    sizes.forEach((s, i) => {
      const way = layers[i]!.get(w)!
      for (let k = 0; k < way.k; k++) side.push(s.kg)
      w = way.rest
    })
    return side
  }
  return [...best].map(([kg, { w }]) => ({ kg, platesPerSide: platesFor(w) })).sort((a, b) => a.kg - b.kg)
}

/** Whether you can hold a pair: two modular handles, or two of some fixed dumbbell. */
export function hasPair(inv: PlateInventory): boolean {
  return inv.dumbbells > 1 || (inv.fixed ?? []).some((f) => f.count >= 2)
}

/**
 * Every weight for `dumbbells` bells at once: built on the modular handles (only if you own that many),
 * plus the fixed dumbbells you own at least `min(dumbbells, 2)` of. A fixed dumbbell wins over building the
 * same weight: nothing to load.
 */
export function loadOptions(inv: PlateInventory, dumbbells: number): Load[] {
  const n = Math.max(1, dumbbells)
  const byKg = new Map<number, Load>()
  if (inv.dumbbells >= n) for (const o of buildable(inv, n)) byKg.set(o.kg, o)
  for (const f of inv.fixed ?? []) if (f.kg > 0 && f.count >= Math.min(n, 2)) byKg.set(round2(f.kg), { kg: round2(f.kg), platesPerSide: [], fixed: true })
  return [...byKg.values()].sort((a, b) => a.kg - b.kg)
}

/** The options for a pair: every modular handle loaded alike (or none, with one handle), plus fixed pairs. */
export function pairOptions(inv: PlateInventory): Load[] {
  return loadOptions(inv, Math.max(2, inv.dumbbells))
}

/** Option closest to `kg` (ties → lighter); undefined when there are none. */
export function nearestLoad(options: Load[], kg: number): Load | undefined {
  let best: Load | undefined
  for (const o of options) if (!best || Math.abs(o.kg - kg) < Math.abs(best.kg - kg) - 1e-9) best = o
  return best
}

export function formatKg(kg: number): string {
  return num(round2(kg))
}

/** A set logged at 0 kg: a dumbbell exercise done without any weight, by choice (no `weightKg`: none was asked). */
export const NO_LOAD: Load = { kg: 0, platesPerSide: [] }
/** "8 kg", or "No weight". */
export const weightText = (kg: number) => (kg > 0 ? `${formatKg(kg)} kg` : t('weight.none'))
/** "8 kg last time", "no weight last time". */
export const lastWeightText = (kg: number) => (kg > 0 ? t('session.kgLastTime', { kg: formatKg(kg) }) : t('session.noWeightLastTime'))

/**
 * Seed exercises held with one bell that have no animation yet (the animation's `dumbbell.grip` says it
 * once they do): two hands on one bell, or one arm at a time. The wrist curls, hammer tilts and wrist
 * rotations are a bell in each hand (the user's call), so they are not in it.
 */
const ONE_BELL = new Set([
  'goblet-squat', 'overhead-triceps-extension', 'single-leg-calf-raise', 'one-arm-row',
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
