import { describe, expect, it } from 'vitest'
import { buildEntries, buildSteps, draftFor, formatClock, nextInSuperset, overview, prefill, startFrom, summarize, upNext } from './session'
import { planOf } from './session-plan'
import { block, workout } from '@/__tests__/fixtures'
import type { SessionLog } from './types'

const w = workout([
  block(['bike'], { kind: 'warmup', rounds: 1, restSec: 0, restAfterSec: 20 }),
  block(['a', 'b'], { rounds: 2, restSec: 75 }),
  { kind: 'finisher', rounds: 2, restSec: 60, items: [{ exerciseId: 'p', durationSec: 30, restSec: 15 }, { exerciseId: 'q', durationSec: 30 }] },
])

describe('buildSteps', () => {
  const steps = buildSteps(w)
  it('goes round-robin through each block', () => {
    expect(steps.map((s) => `${s.exerciseId}${s.round}`)).toEqual(['bike1', 'a1', 'b1', 'a2', 'b2', 'p1', 'q1', 'p2', 'q2'])
  })
  it('rests between rounds, inside circuits and between blocks (90 s, 30 after a warm-up, unless set), never after the end', () => {
    expect(steps.map((s) => s.restAfter)).toEqual([20, 0, 75, 0, 90, 15, 60, 15, 0])
  })
})

describe('upNext', () => {
  const steps = buildSteps(w)
  it("is this round's superset, stopping at the block's end or a rest", () => {
    expect(upNext(steps, 1)).toEqual([1, 2]) // a1 b1
    expect(upNext(steps, 3)).toEqual([3, 4]) // a2 b2, not on into the finisher
    expect(upNext(steps, 0)).toEqual([0]) // the warm-up, not on into block 1
    expect(upNext(steps, 5)).toEqual([5]) // p rests 15 s before q
    expect(upNext(steps, 2)).toEqual([2]) // mid-superset: what's left of it
    expect(upNext(steps, 9)).toEqual([])
    expect(upNext(steps, 1, 1)).toEqual([1])
  })
})

describe('nextInSuperset', () => {
  const steps = buildSteps(w) // bike1 a1 b1 a2 b2 p1 q1 p2 q2
  it('is the next exercise of this round of the superset only', () => {
    expect(nextInSuperset(steps, 1)).toBe(2) // a1 → b1
    expect(nextInSuperset(steps, 2)).toBeUndefined() // b1 ends the round
    expect(nextInSuperset(steps, 0)).toBeUndefined() // the warm-up, then a new block
    expect(nextInSuperset(steps, 8)).toBeUndefined()
  })
})

describe('overview', () => {
  const plan = planOf(w.blocks)
  const steps = buildSteps(w)
  // bike1 done, a1 done, b1 skipped, now a2
  const o = overview(plan, steps, { 0: { round: 1 }, 1: { round: 1 }, 2: { round: 1, skipped: true } }, 3)
  it('marks each block done, now or to do, with its round', () => {
    expect(o.map((b) => [b.state, b.round])).toEqual([['done', 1], ['now', 2], ['todo', 1]])
  })
  it("marks each item's rounds, the current one and the next", () => {
    const [a, b] = o[1]!.items
    expect(a!.rounds.map((r) => r.state)).toEqual(['done', 'now'])
    expect(b!.rounds.map((r) => r.state)).toEqual(['skipped', 'todo'])
    expect([a!.now, a!.next, b!.now, b!.next]).toEqual([true, false, false, true])
    expect(o[2]!.items.every((x) => !x.now && !x.next)).toBe(true)
  })
  it('going back into a finished block makes it current again', () => {
    const back = overview(plan, steps, { 0: { round: 1 } }, 0)
    expect(back[0]!.state).toBe('now')
    expect(back[0]!.items[0]!.rounds).toEqual([{ round: 1, state: 'now' }])
  })
  it('lists an item only in the rounds it has (added or dropped on the go)', () => {
    const p = planOf(w.blocks)
    p[1]!.items[1]!.to = 1 // b dropped after round 1
    const s = steps.filter((x) => x.key !== 'b1.1:2')
    const v = overview(p, s, {}, 0)
    expect(v[1]!.items[1]!.rounds.map((r) => r.round)).toEqual([1])
    expect(v[1]!.roundItems.map((i) => i.exerciseId)).toEqual(['a', 'b'])
  })
})

const log = (id: string, workoutId: string, sets: Array<[string, number, number]>, skipped = false): SessionLog => ({
  id, workoutId, workoutKey: '', workoutName: '', startedAt: 0, endedAt: 0,
  entries: sets.map(([exerciseId, round, kg]) => ({ exerciseId, block: 1, sets: [{ round, reps: 10, weightKg: kg, skipped }] })),
})

describe('prefill', () => {
  const logs = [
    log('3', 'other', [['a', 1, 20]]),
    log('2', 'w', [['a', 1, 8], ['a', 2, 9]]),
    log('1', 'w', [['b', 1, 5]]),
  ]
  it('prefers the same round in the same workout', () => {
    expect(prefill(logs, 'w', 'a', 2)!.weightKg).toBe(9)
    expect(prefill(logs, 'w', 'a', 1)!.weightKg).toBe(8)
  })
  it('falls back to the last set, then to any workout', () => {
    expect(prefill(logs, 'w', 'a', 3)!.weightKg).toBe(9)
    expect(prefill(logs, 'w', 'b', 2)!.weightKg).toBe(5)
    expect(prefill(logs, 'x', 'a', 1)!.weightKg).toBe(20)
    expect(prefill(logs, 'w', 'zzz', 1)).toBeUndefined()
  })
  it('an exercise in two blocks: each block has its own last time', () => {
    const two = log('5', 'w', [])
    two.entries = [{ exerciseId: 'bike', block: 0, sets: [{ round: 1, difficulty: 1 }] }, { exerciseId: 'bike', block: 4, sets: [{ round: 1, difficulty: 5 }] }]
    expect(prefill([two], 'w', 'bike', 1, 0)!.difficulty).toBe(1)
    expect(prefill([two], 'w', 'bike', 1, 4)!.difficulty).toBe(5)
    expect(prefill([two], 'w', 'bike', 1, 2)!.difficulty).toBe(1) // moved to another block since
  })
  it('ignores skipped sets', () => {
    expect(prefill([log('9', 'w', [['a', 1, 50]], true), ...logs], 'w', 'a', 1)!.weightKg).toBe(8)
  })
})

describe('startFrom', () => {
  const steps = buildSteps(w) // a1 is step 1, a2 step 3
  const logs = [log('2', 'w', [['a', 1, 8], ['a', 2, 9]])]
  it('is last time’s same round when the round before went as last time', () => {
    expect(startFrom(steps, { 1: { round: 1, reps: 12, weightKg: 8 } }, 3, logs, 'w')!.weightKg).toBe(9)
    expect(startFrom(steps, {}, 1, logs, 'w')!.weightKg).toBe(8)
  })
  it('carries a weight changed today to the next round', () => {
    expect(startFrom(steps, { 1: { round: 1, reps: 10, weightKg: 12, difficulty: 4 } }, 3, logs, 'w')).toMatchObject({ weightKg: 12, reps: 10, difficulty: 4 })
  })
  it('without history, starts from the round before', () => {
    expect(startFrom(steps, { 1: { round: 1, reps: 11, weightKg: 6, difficulty: 2 } }, 3, [], 'w')).toMatchObject({ weightKg: 6, reps: 11, difficulty: 2 })
  })
  it('last time without a weight: the last one it was done with, in any workout', () => {
    const timed = log('3', 'w', [])
    timed.entries = [{ exerciseId: 'a', block: 1, sets: [{ round: 1, durationSec: 40, difficulty: 4 }] }]
    expect(startFrom(steps, {}, 1, [timed, log('2', 'other', [['a', 1, 14]])], 'w')).toMatchObject({ durationSec: 40, difficulty: 4, weightKg: 14 })
    expect(startFrom(steps, {}, 1, [timed], 'w')!.weightKg).toBeUndefined()
  })
  it('no weight by choice (0 kg) is a weight like another: kept next time, and for the next rounds', () => {
    expect(startFrom(steps, {}, 1, [log('3', 'w', [['a', 1, 0]]), ...logs], 'w')!.weightKg).toBe(0)
    expect(startFrom(steps, { 1: { round: 1, reps: 12, weightKg: 0 } }, 3, logs, 'w')!.weightKg).toBe(0)
    expect(draftFor(steps[1]!, { round: 1, reps: 12, weightKg: 0 }, false).weightKg).toBe(0)
  })
  it('ignores a skipped round and other exercises', () => {
    expect(startFrom(steps, { 1: { round: 1, skipped: true }, 2: { round: 1, weightKg: 30 } }, 3, logs, 'w')!.weightKg).toBe(9)
    expect(startFrom(steps, { 1: { round: 1, skipped: true } }, 3, [], 'w')).toBeUndefined()
  })
})

describe('draftFor', () => {
  const [, a1] = buildSteps(w)
  it('uses the target without history', () => {
    expect(draftFor(a1!, undefined, false)).toEqual({ round: 1, difficulty: 3, reps: 10 })
  })
  it('carries reps and plates from last time', () => {
    const d = draftFor(a1!, { round: 1, reps: 12, weightKg: 8, platesPerSide: [2, 1] }, false)
    expect(d).toMatchObject({ reps: 12, weightKg: 8, platesPerSide: [2, 1] })
  })
  it('carries the difficulty from last time (0 too)', () => {
    expect(draftFor(a1!, { round: 1, reps: 12, difficulty: 4 }, false).difficulty).toBe(4)
    expect(draftFor(a1!, { round: 1, reps: 12, difficulty: 0 }, false).difficulty).toBe(0)
    expect(draftFor(buildSteps(w)[5]!, { round: 1, durationSec: 30, difficulty: 2 }, true).difficulty).toBe(2)
  })
  it('timed steps get the target duration', () => {
    const p = buildSteps(w)[5]!
    expect(draftFor(p, { round: 1, durationSec: 50 }, true).durationSec).toBe(30)
  })
})

describe('buildEntries', () => {
  it('groups by block and exercise, in order, with rounds', () => {
    const steps = buildSteps(w)
    const entries = buildEntries(steps, { 1: { round: 0, reps: 10, weightKg: 8 }, 3: { round: 0, reps: 9, weightKg: 8 }, 2: { round: 0, skipped: true } })
    expect(entries).toEqual([
      { exerciseId: 'a', block: 1, sets: [{ round: 1, reps: 10, weightKg: 8 }, { round: 2, reps: 9, weightKg: 8 }] },
      { exerciseId: 'b', block: 1, sets: [{ round: 1, skipped: true }] },
    ])
    expect(summarize(entries)).toEqual({ sets: 2, reps: 19, volumeKg: 152 })
  })
})

it('formats clocks', () => {
  expect(formatClock(5)).toBe('0:05')
  expect(formatClock(75.4)).toBe('1:15')
  expect(formatClock(3725)).toBe('1:02:05')
  expect(formatClock(-3)).toBe('0:00')
})
