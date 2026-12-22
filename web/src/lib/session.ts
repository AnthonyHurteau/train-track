/** Pure session-mode logic: the step plan, prefill and turning logged steps into a SessionLog body. */
import type { LoggedSet, LogEntry, SessionLog, Workout } from './types'
import { itemsInRound, planOf, stepKey, stepsOf, type PlanBlock, type PlanItem, type PlanStep } from './session-plan'

/** localStorage: the session in progress (see stores/training), cleared on sign-out. */
export const ACTIVE_KEY = 'tt.session'

/** One set to do: an exercise in a round of a block (see `session-plan`). */
export type Step = PlanStep

/** The saved workout's steps: round-robin through each block, A1 A2 (rest) A1 A2 (rest) … then the next. */
export function buildSteps(w: Workout): Step[] {
  return stepsOf(planOf(w.blocks))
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

/**
 * The step after `index` when it's in the same round of the same superset (the exercise to set up next),
 * else undefined.
 */
export function nextInSuperset(steps: Step[], index: number): number | undefined {
  const s = steps[index]
  const n = steps[index + 1]
  return s && n && n.block === s.block && n.round === s.round ? index + 1 : undefined
}

export type RoundState = 'done' | 'skipped' | 'now' | 'todo'
interface OverviewItem {
  item: PlanItem
  /** Each round this item is in, with how it went. */
  rounds: { round: number; state: RoundState }[]
  now: boolean
  /** The step right after the current one. */
  next: boolean
}
interface OverviewBlock {
  bi: number
  block: PlanBlock
  state: 'done' | 'now' | 'todo'
  /** The current round (now), the last (done) or the first (todo). */
  round: number
  /** The items of `round` (an item added or dropped on the go is in only some rounds). */
  roundItems: PlanItem[]
  items: OverviewItem[]
}

/** The whole session at a glance: every block and exercise, with what's done, now and next. */
export function overview(plan: PlanBlock[], steps: Step[], done: Record<number, LoggedSet>, index: number): OverviewBlock[] {
  const at = new Map(steps.map((s, i) => [s.key, i]))
  const cur = steps[index]
  const next = steps[index + 1]
  return plan.map((block, bi) => {
    const mine = steps.flatMap((s, i) => (s.block === bi ? [i] : []))
    // The current block first: going back into a finished block makes it current again.
    const state = cur?.block === bi ? 'now' : mine.every((i) => done[i]) ? 'done' : 'todo'
    const round = state === 'now' ? cur!.round : state === 'done' ? block.rounds : 1
    const items = block.items.map((item) => {
      const rounds: OverviewItem['rounds'] = []
      for (let r = item.from ?? 1; r <= (item.to ?? block.rounds); r++) {
        const i = at.get(stepKey(item.uid, r))
        if (i === undefined) continue
        rounds.push({ round: r, state: i === index ? 'now' : done[i] ? (done[i]!.skipped ? 'skipped' : 'done') : 'todo' })
      }
      return { item, rounds, now: cur?.uid === item.uid, next: next?.uid === item.uid && next.block === bi }
    })
    return { bi, block, state, round, roundItems: itemsInRound(block, round), items: items.filter((x) => x.rounds.length) }
  })
}

const usable = (s: LoggedSet) => !s.skipped

function pick(sets: LoggedSet[], round: number): LoggedSet | undefined {
  const ok = sets.filter(usable)
  return ok.find((s) => s.round === round) ?? ok.at(-1)
}

/**
 * What you did last time: the same round of this exercise the last time you did it
 * in this workout, else the last time anywhere. `logs` are newest first. In a log that has it in several
 * blocks (the bike: warm-up and finisher), `block`'s own sets; else (the workout was edited since) any.
 */
export function prefill(logs: SessionLog[], workoutId: string, exerciseId: string, round: number, block?: number): LoggedSet | undefined {
  const find = (sameWorkout: boolean) => {
    for (const l of logs) {
      if (sameWorkout && l.workoutId !== workoutId) continue
      const mine = l.entries.filter((e) => e.exerciseId === exerciseId)
      const setsOf = (entries: LogEntry[]) => entries.flatMap((e) => e.sets)
      const s = (sameWorkout ? pick(setsOf(mine.filter((e) => e.block === block)), round) : undefined) ?? pick(setsOf(mine), round)
      if (s) return s
    }
  }
  return find(true) ?? find(false)
}

/** The weight of the last set of an exercise logged with one, in any workout (the same round if it can). */
function lastLoad(logs: SessionLog[], exerciseId: string, round: number): Pick<LoggedSet, 'weightKg' | 'platesPerSide' | 'fixed'> {
  for (const l of logs) {
    const s = pick(l.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets).filter((x) => x.weightKg !== undefined), round)
    if (s) return { weightKg: s.weightKg, platesPerSide: s.platesPerSide, fixed: s.fixed }
  }
  return {}
}

/**
 * What the set at `index` starts from: last time's same round (`prefill`), unless this exercise's previous set
 * in this session went another way: with another weight than last time's (the new one carries on to the next
 * rounds), or with no last time at all. Last time without a weight (timed sets didn't log one before): the last
 * one it was done with.
 */
export function startFrom(steps: Step[], done: Record<number, LoggedSet>, index: number, logs: SessionLog[], workoutId: string): LoggedSet | undefined {
  const step = steps[index]
  if (!step) return undefined
  let last = prefill(logs, workoutId, step.exerciseId, step.round, step.block)
  if (last && last.weightKg === undefined) last = { ...last, ...lastLoad(logs, step.exerciseId, step.round) }
  for (let i = index - 1; i >= 0; i--) {
    const s = steps[i]!
    const today = done[i]
    if (s.block !== step.block || s.exerciseId !== step.exerciseId || !today || !usable(today)) continue
    if (!last) return today
    const then = prefill(logs, workoutId, s.exerciseId, s.round, s.block)
    return today.weightKg !== undefined && today.weightKg !== then?.weightKg ? today : last
  }
  return last
}

/** Starting values for a set: `last`'s numbers (see `startFrom`) where they fit the target, else the target. */
export function draftFor(step: Step, last: LoggedSet | undefined, timed: boolean): LoggedSet {
  const t = step.target
  const set: LoggedSet = { round: step.round, difficulty: last?.difficulty ?? 3 }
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
