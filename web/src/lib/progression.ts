/**
 * Progression hints, in the program's order: reps → tempo → unilateral → rest → plates.
 *
 * Nothing about tempo, sides or rest changes is logged, so the ladder is counted in
 * sessions: each consecutive session at the top of the range (same weight, effort ≤ 3)
 * moves one rung up. A heavier weight starts the count over.
 */
import type { Block, BlockItem, Exercise, LoggedSet, PlateInventory, SessionLog } from './types'
import { formatKg, loadOptions } from './plates'
import { formatTempo } from './format'

export type HintKind = 'first' | 'reps' | 'hold' | 'tempo' | 'unilateral' | 'rest' | 'plates' | 'time' | 'beat'

export interface Hint {
  kind: HintKind
  text: string
  /** For `plates`: the load to switch to. */
  load?: { kg: number; platesPerSide: number[] }
}

const EASY_ENOUGH = 3

function sessionSets(logs: SessionLog[], workoutId: string, exerciseId: string): LoggedSet[][] {
  return logs
    .filter((l) => l.workoutId === workoutId)
    .map((l) => l.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets).filter((s) => !s.skipped))
    .filter((sets) => sets.length > 0)
}

const avgEffort = (sets: LoggedSet[]) => {
  const d = sets.map((s) => s.difficulty).filter((x) => x !== undefined)
  return d.length ? d.reduce((a, b) => a + b, 0) / d.length : EASY_ENOUGH
}
const maxWeight = (sets: LoggedSet[]) => Math.max(0, ...sets.map((s) => s.weightKg ?? 0))

export function progressionHint(args: {
  logs: SessionLog[]
  workoutId: string
  exercise: Exercise
  target: BlockItem
  block: Block
  inventory: PlateInventory | null
}): Hint | null {
  const { logs, workoutId, exercise, target, block, inventory } = args
  const sessions = sessionSets(logs, workoutId, exercise.id)
  const last = sessions[0]
  if (!last) return { kind: 'first', text: 'First time: pick a load that leaves 1–2 reps in the tank.' }

  // Timed holds: lengthen once the full time feels manageable.
  if (target.durationSec !== undefined || exercise.tracking === 'time') {
    if (exercise.equipment === 'bike') return null
    const goal = target.durationSec ?? 30
    const full = last.every((s) => (s.durationSec ?? 0) >= goal)
    if (full && avgEffort(last) <= EASY_ENOUGH) return { kind: 'time', text: `Full time held with room to spare: try ${goal + 10} s.` }
    return null
  }

  const bestReps = Math.max(...last.map((s) => s.reps ?? 0))
  if (target.toFailure || target.repMax === undefined) {
    return { kind: 'beat', text: `Beat ${bestReps} reps on at least one set.` }
  }

  const top = target.repMax
  const minReps = Math.min(...last.map((s) => s.reps ?? 0))
  if (minReps < top) {
    const aim = Math.min(top, minReps + 1)
    return { kind: 'reps', text: `Add reps: aim for ${aim}${aim < top ? ` (up to ${top})` : ''} on every set.` }
  }
  if (avgEffort(last) > EASY_ENOUGH) {
    return { kind: 'hold', text: `Top of the range, but it was hard. Repeat ${top} reps until it feels easier.` }
  }

  // Count consecutive sessions at the top, easy enough, at today's weight.
  const weight = maxWeight(last)
  let streak = 0
  for (const sets of sessions) {
    const ok = sets.every((s) => (s.reps ?? 0) >= top) && avgEffort(sets) <= EASY_ENOUGH && maxWeight(sets) === weight
    if (!ok) break
    streak++
  }

  const rungs: Array<() => Hint | null> = [
    () => {
      const t = target.tempo ?? { down: 2, pauseBottom: 0, up: 1, pauseTop: 0 }
      const slower = { ...t, down: Math.min(10, t.down + 1), pauseBottom: Math.max(1, t.pauseBottom) }
      return { kind: 'tempo', text: `Top of the range, done easily. Slow it down: tempo ${formatTempo(slower)}.` }
    },
    () =>
      exercise.equipment === 'dumbbell' && !exercise.perSide
        ? { kind: 'unilateral', text: 'Go one arm or one leg at a time, if the movement allows it.' }
        : null,
    () => (block.restSec > 30 ? { kind: 'rest', text: `Cut the rest to ${block.restSec - 15} s between rounds.` } : null),
  ]
  const available = rungs.map((r) => r()).filter((h): h is Hint => !!h)
  if (streak <= available.length) return available[streak - 1]!

  if (exercise.equipment !== 'dumbbell' || !inventory) return available.at(-1) ?? null
  const opts = loadOptions(inventory, inventory.dumbbells)
  const single = loadOptions(inventory, 1)
  const next = opts.find((o) => o.kg > weight + 1e-6) ?? single.find((o) => o.kg > weight + 1e-6)
  if (!next) return { kind: 'plates', text: "You're at the heaviest you can build. Time to buy plates." }
  return { kind: 'plates', text: `Add plates: ${formatKg(next.kg)} kg, back to ${target.repMin ?? top} reps.`, load: next }
}
