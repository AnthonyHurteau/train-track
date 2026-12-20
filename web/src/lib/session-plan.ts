/**
 * The plan of a session in progress, and changes made to it on the go: only that session changes, never
 * the saved workout or the rotation.
 *
 * A plan is the workout's blocks where each item has a stable `uid` and may cover only some rounds
 * (`from`/`to`), so what was already logged never moves: removing or swapping an exercise ends it after
 * its last logged round, a new one joins from the block's current round. Steps are keyed `uid:round`;
 * after an edit, logged sets follow their key and the session goes on at the first step not done.
 */
import type { Block, BlockItem, Exercise, LoggedSet } from './types'
import { defaultItem } from './workout-edit'

export interface PlanItem extends BlockItem {
  uid: string
  /** First round it's in (default 1). */
  from?: number
  /** Last round it's in (default: every round of the block). */
  to?: number
}

export interface PlanBlock extends Omit<Block, 'items'> {
  items: PlanItem[]
}

/** Rest before the next block when the block doesn't set one (a warm-up: time to get the dumbbells). */
const BLOCK_REST_SEC = 90
const WARMUP_REST_SEC = 30
export const defaultRestAfter = (b: Pick<Block, 'kind'>) => (b.kind === 'warmup' ? WARMUP_REST_SEC : BLOCK_REST_SEC)
export const restAfterOf = (b: Pick<Block, 'kind' | 'restAfterSec'>) => b.restAfterSec ?? defaultRestAfter(b)

/** A log has at most 20 rounds per block (API). */
export const MAX_ROUNDS = 20
/** A log has at most 64 entries (one per exercise and block) and 600 sets (API `SessionLog::validate`). */
export const MAX_LOG_ENTRIES = 64
export const MAX_LOG_SETS = 600

/** The entries and sets a plan's log would have with every step logged. */
function size(steps: PlanStep[]) {
  return { entries: new Set(steps.map((s) => `${s.block}:${s.exerciseId}`)).size, sets: steps.length }
}

/** The saved workout's blocks as a plan (uids from positions, so a plan made twice is the same). */
export function planOf(blocks: Block[]): PlanBlock[] {
  return blocks.map((b, bi) => ({ ...b, items: b.items.map((it, ii) => ({ ...it, uid: `b${bi}.${ii}` })) }))
}

/** The items done in `round` of a block, in order. */
export function itemsInRound(b: PlanBlock, round: number): PlanItem[] {
  return b.items.filter((it) => (it.from ?? 1) <= round && round <= (it.to ?? b.rounds))
}

export const stepKey = (uid: string, round: number) => `${uid}:${round}`

/** What a session needs to know of its progress: logged sets by step index, and where it is. */
export interface Live {
  plan: PlanBlock[]
  /** Step index → logged (or skipped) set. */
  done: Record<number, LoggedSet>
  index: number
}

interface Progress {
  doneKeys: Set<string>
  /** Highest logged round per item uid (absent: none). */
  lastDone: Map<string, number>
  /** Per block: the first round with a step not done yet (rounds + 1 when the block is finished). */
  current: number[]
  started: boolean[]
}

function progressOf(plan: PlanBlock[], keys: string[], done: Record<number, LoggedSet>): Progress {
  const doneKeys = new Set(Object.keys(done).map((i) => keys[Number(i)]).filter((k) => k !== undefined))
  const lastDone = new Map<string, number>()
  for (const k of doneKeys) {
    const [uid, r] = [k.slice(0, k.lastIndexOf(':')), Number(k.slice(k.lastIndexOf(':') + 1))]
    lastDone.set(uid, Math.max(lastDone.get(uid) ?? 0, r))
  }
  const current = plan.map((b) => {
    for (let r = 1; r <= b.rounds; r++) if (itemsInRound(b, r).some((it) => !doneKeys.has(stepKey(it.uid, r)))) return r
    return b.rounds + 1
  })
  const started = plan.map((b) => b.items.some((it) => lastDone.has(it.uid)))
  return { doneKeys, lastDone, current, started }
}

let seq = 0
const newUid = () => `n${Date.now().toString(36)}${(++seq).toString(36)}`

/** The new exercise's target: the old one's reps (or time) where they fit it, else a default. */
function targetFor(old: BlockItem, ex: Exercise): BlockItem {
  const keep = { restSec: old.restSec }
  if (ex.tracking === 'time') return { exerciseId: ex.id, durationSec: old.durationSec ?? 30, ...keep }
  if (old.durationSec !== undefined) return { ...defaultItem(ex), ...keep }
  return { exerciseId: ex.id, repMin: old.repMin, repMax: old.repMax, toFailure: old.toFailure, ...keep }
}

const clean = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

/**
 * Edits to a session's plan. Each returns the new `Live`, or null when it can't apply (nothing to change,
 * or it would leave nothing to do: finishing early is "Finish and save now").
 */
export class PlanEditor {
  private readonly keys: string[]
  private readonly p: Progress
  /** The last edit was refused because the session couldn't be saved any more (too many exercises or sets). */
  tooBig = false

  constructor(
    private readonly live: Live,
    stepKeys: string[],
  ) {
    this.keys = stepKeys
    this.p = progressOf(live.plan, stepKeys, live.done)
  }

  /** The first round still to do in block `bi` (past its rounds when it's finished). */
  current(bi: number): number {
    return this.p.current[bi] ?? 1
  }
  finished(bi: number): boolean {
    const b = this.live.plan[bi]
    return !b || this.current(bi) > b.rounds
  }
  started(bi: number): boolean {
    return this.p.started[bi] ?? false
  }
  /** Items with a set still to do in block `bi`, with their positions in the block. */
  open(bi: number): { item: PlanItem; ii: number }[] {
    const b = this.live.plan[bi]
    if (!b || this.finished(bi)) return []
    return b.items.map((item, ii) => ({ item, ii })).filter(({ item }) => this.toDo(b, item).length > 0)
  }
  /** The rounds of an item not done yet. */
  private toDo(b: PlanBlock, item: PlanItem): number[] {
    const out: number[] = []
    for (let r = item.from ?? 1; r <= Math.min(item.to ?? b.rounds, b.rounds); r++) if (!this.p.doneKeys.has(stepKey(item.uid, r))) out.push(r)
    return out
  }
  /** Whether `exerciseId` already runs in block `bi` in any of rounds `from`..`to` (one log entry per exercise and block). */
  private clashes(b: PlanBlock, exerciseId: string, from: number, to: number, except?: string): boolean {
    return b.items.some((it) => it.uid !== except && it.exerciseId === exerciseId && (it.from ?? 1) <= to && from <= (it.to ?? MAX_ROUNDS))
  }
  /** Fewest rounds block `bi` can have: every logged round stays. */
  minRounds(bi: number): number {
    const b = this.live.plan[bi]
    return Math.max(1, ...(b?.items.map((it) => this.p.lastDone.get(it.uid) ?? 0) ?? []))
  }

  private apply(mutate: (plan: PlanBlock[]) => boolean | void): Live | null {
    this.tooBig = false
    const plan: PlanBlock[] = JSON.parse(JSON.stringify(this.live.plan)) // plain data; may come as reactive proxies
    if (mutate(plan) === false) return null
    const byKey = new Map(Object.entries(this.live.done).map(([i, set]) => [this.keys[Number(i)], set]))
    const steps = stepsOf(plan)
    const done: Record<number, LoggedSet> = {}
    steps.forEach((s, i) => {
      const set = byKey.get(s.key)
      if (set) done[i] = set
    })
    if (steps.map((s) => s.key).join() === this.keys.join()) return null // nothing changed
    // past what a log can hold, it couldn't be saved: refused, unless it shrinks (a workout already past it)
    const [was, now] = [size(stepsOf(this.live.plan)), size(steps)]
    this.tooBig = (now.entries > MAX_LOG_ENTRIES && now.entries > was.entries) || (now.sets > MAX_LOG_SETS && now.sets > was.sets)
    if (this.tooBig) return null
    const index = steps.findIndex((_, i) => !done[i])
    if (index === -1) return null // nothing left to do
    return { plan: plan.filter((b) => b.items.length), done, index }
  }

  /** Drops an exercise from the rounds still to do (all of it if none was logged); null if none are left. */
  remove(bi: number, uid: string): Live | null {
    const last = this.p.lastDone.get(uid) ?? 0
    return this.apply((plan) => {
      const b = plan[bi]
      const ii = b?.items.findIndex((it) => it.uid === uid) ?? -1
      if (!b || ii === -1) return false
      if (last === 0) b.items.splice(ii, 1)
      else b.items[ii]!.to = last
    })
  }

  /** Does `ex` instead of an exercise from now on (the rounds logged stay with the old one). */
  swap(bi: number, uid: string, ex: Exercise): Live | null {
    const last = this.p.lastDone.get(uid) ?? 0
    return this.apply((plan) => {
      const b = plan[bi]
      const ii = b?.items.findIndex((it) => it.uid === uid) ?? -1
      const old = b?.items[ii]
      if (!b || !old || old.exerciseId === ex.id) return false
      if (this.clashes(b, ex.id, last ? last + 1 : (old.from ?? 1), old.to ?? MAX_ROUNDS, old.uid)) return false
      const next: PlanItem = clean({ ...targetFor(old, ex), uid: newUid(), from: last ? last + 1 : old.from, to: old.to })
      if (last === 0) b.items.splice(ii, 1, next)
      else {
        old.to = last
        b.items.splice(ii + 1, 0, next)
      }
    })
  }

  /** Adds an exercise to a block (a superset), from its current round. */
  add(bi: number, ex: Exercise): Live | null {
    const from = this.current(bi)
    return this.apply((plan) => {
      const b = plan[bi]
      if (!b || from > b.rounds || this.open(bi).length >= 8 || this.clashes(b, ex.id, from, MAX_ROUNDS)) return false
      b.items.push(clean({ ...defaultItem(ex), uid: newUid(), from: from > 1 ? from : undefined }))
    })
  }

  /** Adds an exercise as a block of its own, after what's started and before the finishers. */
  addBlock(ex: Exercise): Live | null {
    const plan = this.live.plan
    const afterStarted = plan.reduce((at, _, bi) => (this.started(bi) || this.finished(bi) ? bi + 1 : at), 0)
    const finisher = plan.findIndex((b, bi) => bi >= afterStarted && b.kind === 'finisher')
    const at = finisher === -1 ? plan.length : finisher
    return this.apply((p) => {
      p.splice(at, 0, { kind: 'main', rounds: 3, restSec: 75, items: [{ ...defaultItem(ex), uid: newUid() }] })
    })
  }

  /** Sets a block's rounds (never below a logged round). */
  setRounds(bi: number, rounds: number): Live | null {
    this.tooBig = false
    const b = this.live.plan[bi]
    if (!b || rounds === b.rounds || rounds < this.minRounds(bi) || rounds > MAX_ROUNDS) return null
    return this.apply((plan) => void (plan[bi]!.rounds = rounds))
  }

  /** Moves an exercise past its open neighbour in the block (the order of the rounds still to do). */
  move(bi: number, uid: string, dir: -1 | 1): Live | null {
    this.tooBig = false
    const open = this.open(bi)
    const at = open.findIndex((o) => o.item.uid === uid)
    const other = open[at + dir]
    if (at === -1 || !other) return null
    const ii = open[at]!.ii
    return this.apply((plan) => {
      const items = plan[bi]!.items
      ;[items[ii], items[other.ii]] = [items[other.ii]!, items[ii]!]
    })
  }

  /** Moves a block not started yet past a neighbour that isn't started either. */
  moveBlock(bi: number, dir: -1 | 1): Live | null {
    this.tooBig = false
    const to = bi + dir
    if (this.started(bi) || this.started(to) || this.finished(to) || to < 0 || to >= this.live.plan.length) return null
    return this.apply((plan) => {
      ;[plan[bi], plan[to]] = [plan[to]!, plan[bi]!]
    })
  }

  /** Drops what's left of a block. */
  removeBlock(bi: number): Live | null {
    const ends = new Map(this.live.plan[bi]?.items.map((it) => [it.uid, this.p.lastDone.get(it.uid) ?? 0]))
    return this.apply((plan) => {
      const b = plan[bi]
      if (!b || this.finished(bi)) return false
      b.items = b.items.filter((it) => ends.get(it.uid)).map((it) => ({ ...it, to: Math.min(it.to ?? b.rounds, ends.get(it.uid)!) }))
    })
  }
}

export interface PlanStep {
  block: number
  /** 1-based. */
  round: number
  /** Position in this round of the block (A1, A2…). */
  item: number
  uid: string
  key: string
  exerciseId: string
  target: PlanItem
  /** Seconds of rest after this step; 0 = go straight on. */
  restAfter: number
}

/** Round-robin through each block: A1 A2 (rest) A1 A2 (rest) … then the next block. */
export function stepsOf(plan: PlanBlock[]): PlanStep[] {
  const steps: PlanStep[] = []
  plan.forEach((b, bi) => {
    for (let round = 1; round <= b.rounds; round++) {
      const items = itemsInRound(b, round)
      items.forEach((target, item) => {
        const lastItem = item === items.length - 1
        // Within a round: the item's own rest; after a round: the block's; after the block: before the next.
        const restAfter = !lastItem ? (target.restSec ?? 0) : round < b.rounds ? b.restSec : restAfterOf(b)
        steps.push({ block: bi, round, item, uid: target.uid, key: stepKey(target.uid, round), exerciseId: target.exerciseId, target, restAfter })
      })
    }
  })
  // Nothing to rest for after the very last step.
  if (steps.length) steps[steps.length - 1]!.restAfter = 0
  return steps
}
