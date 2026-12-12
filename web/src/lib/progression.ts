/**
 * Progression hint, shown only when there's a real decision to make: go heavier.
 *
 * Looks at the last session that did this exercise, in any workout (newest first in `logs`).
 * Every set at the top of the rep range with an average difficulty of 3 or less → the next
 * load the plate inventory can build (both dumbbells, else one). Timed holds: +10 s once the
 * full time felt manageable. Otherwise nothing: the target and "Last time" already say it.
 */
import type { BlockItem, Exercise, LoggedSet, PlateInventory, SessionLog } from './types'
import { formatKg, loadOptions } from './plates'

export type HintKind = 'plates' | 'time'

export interface Hint {
  kind: HintKind
  text: string
  /** For `plates`: the load to switch to. */
  load?: { kg: number; platesPerSide: number[] }
}

const EASY_ENOUGH = 3

function lastSets(logs: SessionLog[], exerciseId: string): LoggedSet[] | undefined {
  for (const l of logs) {
    const sets = l.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets).filter((s) => !s.skipped)
    if (sets.length) return sets
  }
  return undefined
}

const avgEffort = (sets: LoggedSet[]) => {
  const d = sets.map((s) => s.difficulty).filter((x) => x !== undefined)
  return d.length ? d.reduce((a, b) => a + b, 0) / d.length : EASY_ENOUGH
}

export function progressionHint(args: { logs: SessionLog[]; exercise: Exercise; target: BlockItem; inventory: PlateInventory | null }): Hint | null {
  const { logs, exercise, target, inventory } = args
  const last = lastSets(logs, exercise.id)
  if (!last || avgEffort(last) > EASY_ENOUGH) return null

  if (target.durationSec !== undefined || exercise.tracking === 'time') {
    if (exercise.equipment === 'bike') return null
    const goal = target.durationSec ?? 30
    return last.every((s) => (s.durationSec ?? 0) >= goal) ? { kind: 'time', text: `Full time held with room to spare: try ${goal + 10} s.` } : null
  }

  if (exercise.equipment !== 'dumbbell' || !inventory || target.toFailure || target.repMax === undefined) return null
  const top = target.repMax
  if (!last.every((s) => (s.reps ?? 0) >= top)) return null

  const weight = Math.max(0, ...last.map((s) => s.weightKg ?? 0))
  const next =
    loadOptions(inventory, inventory.dumbbells).find((o) => o.kg > weight + 1e-6) ?? loadOptions(inventory, 1).find((o) => o.kg > weight + 1e-6)
  if (!next) return { kind: 'plates', text: "Top of the range and easy, at the heaviest you can build. Time to buy plates." }
  return { kind: 'plates', text: `Top of the range and easy: go heavier, ${formatKg(next.kg)} kg, back to ${target.repMin ?? top} reps.`, load: next }
}
