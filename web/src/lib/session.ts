/** Pure session-mode logic: the step plan, prefill and turning logged steps into a SessionLog body. */
import type { BlockItem, LoggedSet, LogEntry, SessionLog, Workout } from './types'

/** localStorage: the session in progress (see stores/training), cleared on sign-out. */
export const ACTIVE_KEY = 'tt.session'

export interface Step {
  block: number
  /** 1-based. */
  round: number
  item: number
  exerciseId: string
  target: BlockItem
  /** Seconds of rest after this step; 0 = go straight on. */
  restAfter: number
}

/** Round-robin through each block: A1 A2 (rest) A1 A2 (rest) … then the next block. */
export function buildSteps(w: Workout): Step[] {
  const steps: Step[] = []
  w.blocks.forEach((b, bi) => {
    for (let round = 1; round <= b.rounds; round++) {
      b.items.forEach((target, item) => {
        const lastItem = item === b.items.length - 1
        const restAfter = !lastItem ? (target.restSec ?? 0) : round < b.rounds ? b.restSec : (target.restSec ?? 0)
        steps.push({ block: bi, round, item, exerciseId: target.exerciseId, target, restAfter })
      })
    }
  })
  // Nothing to rest for after the very last step.
  if (steps.length) steps[steps.length - 1]!.restAfter = 0
  return steps
}

/**
 * The superset coming up at `index`: its steps in this round of the block, up to the next rest (at most
 * `max`). A single exercise when the block has one.
 */
export function upNext(steps: Step[], index: number, max = 6): number[] {
  const first = steps[index]
  const out: number[] = []
  for (let i = index; i < steps.length && out.length < max; i++) {
    const s = steps[i]!
    if (s.block !== first!.block || s.round !== first!.round) break
    out.push(i)
    if (s.restAfter > 0) break
  }
  return out
}

const usable = (s: LoggedSet) => !s.skipped

function pick(sets: LoggedSet[], round: number): LoggedSet | undefined {
  const ok = sets.filter(usable)
  return ok.find((s) => s.round === round) ?? ok.at(-1)
}

/**
 * What you did last time: the same round of this exercise the last time you did it
 * in this workout, else the last time anywhere. `logs` are newest first.
 */
export function prefill(logs: SessionLog[], workoutId: string, exerciseId: string, round: number): LoggedSet | undefined {
  const find = (sameWorkout: boolean) => {
    for (const l of logs) {
      if (sameWorkout && l.workoutId !== workoutId) continue
      const sets = l.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets)
      const s = pick(sets, round)
      if (s) return s
    }
  }
  return find(true) ?? find(false)
}

/** Starting values for a set: last time's numbers where they fit the target, else the target. */
export function draftFor(step: Step, last: LoggedSet | undefined, timed: boolean): LoggedSet {
  const t = step.target
  const set: LoggedSet = { round: step.round, difficulty: 3 }
  if (timed || t.durationSec !== undefined) set.durationSec = t.durationSec ?? last?.durationSec ?? 30
  else set.reps = last?.reps ?? t.repMin ?? 10
  if (last?.weightKg !== undefined) {
    set.weightKg = last.weightKg
    if (last.platesPerSide?.length) set.platesPerSide = [...last.platesPerSide]
    if (last.fixed) set.fixed = true
  }
  return set
}

/** Group logged steps (index → set) into entries, in workout order. */
export function buildEntries(steps: Step[], done: Record<number, LoggedSet>): LogEntry[] {
  const entries: LogEntry[] = []
  const byKey = new Map<string, LogEntry>()
  steps.forEach((s, i) => {
    const set = done[i]
    if (!set) return
    const key = `${s.block}:${s.exerciseId}`
    let e = byKey.get(key)
    if (!e) {
      e = { exerciseId: s.exerciseId, block: s.block, sets: [] }
      byKey.set(key, e)
      entries.push(e)
    }
    e.sets.push({ ...set, round: s.round })
  })
  return entries
}

/** Totals for the finish screen. Volume counts both dumbbells for pair work only as logged weight × reps. */
export function summarize(entries: LogEntry[]) {
  let sets = 0
  let reps = 0
  let volumeKg = 0
  for (const e of entries)
    for (const s of e.sets) {
      if (s.skipped) continue
      sets++
      reps += s.reps ?? 0
      volumeKg += (s.reps ?? 0) * (s.weightKg ?? 0)
    }
  return { sets, reps, volumeKg: Math.round(volumeKg) }
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}
