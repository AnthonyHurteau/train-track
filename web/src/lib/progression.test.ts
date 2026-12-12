import { describe, expect, it } from 'vitest'
import { progressionHint } from './progression'
import { exercise } from '@/__tests__/fixtures'
import type { BlockItem, LoggedSet, SessionLog } from './types'

const INV = { handleKg: 1.6, collarsKg: 0.4, dumbbells: 2, plates: [{ kg: 2, count: 4 }, { kg: 1, count: 8 }] }
const target: BlockItem = { exerciseId: 'x', repMin: 10, repMax: 12 }

const session = (i: number, sets: Partial<LoggedSet>[], workoutId = 'w', exerciseId = 'x'): SessionLog => ({
  id: String(i), workoutId, workoutKey: 'A', workoutName: '', startedAt: i, endedAt: i,
  entries: [{ exerciseId, block: 0, sets: sets.map((s, r) => ({ round: r + 1, ...s })) }],
})
const top = (kg = 8, difficulty = 2) => [{ reps: 12, weightKg: kg, difficulty }, { reps: 12, weightKg: kg, difficulty }]
const hint = (logs: SessionLog[], patch: Parameters<typeof exercise>[1] = {}, t = target) =>
  progressionHint({ logs, exercise: exercise('x', patch), target: t, inventory: INV })

describe('progressionHint', () => {
  it('says nothing until there is a decision: first time, reps still to add, or it was hard', () => {
    expect(hint([])).toBeNull()
    expect(hint([session(1, [{ reps: 12, weightKg: 8, difficulty: 2 }, { reps: 10, weightKg: 8, difficulty: 2 }])])).toBeNull()
    expect(hint([session(1, top(8, 4))])).toBeNull()
  })

  it('top of the range and easy: the next load you can build, back to the bottom of the range', () => {
    const p = hint([session(1, top())])!
    expect(p.kind).toBe('plates')
    expect(p.load).toEqual({ kg: 10, platesPerSide: [2, 1, 1] })
    expect(p.text).toContain('10 kg, back to 10 reps')
  })

  it('counts the last time the exercise was done in any workout, skipping sessions without it', () => {
    expect(hint([session(3, top(), 'w', 'other'), session(2, top(), 'B')])!.load?.kg).toBe(10)
    expect(hint([session(2, top(8, 5), 'B'), session(1, top())])).toBeNull() // the latest one decides
  })

  it('falls back to one dumbbell, then to buying plates', () => {
    expect(hint([session(1, top(10))])!.load?.kg).toBe(12)
    expect(hint([session(1, top(18))])!.text).toContain('buy plates')
  })

  it('no load hint for bodyweight, to-failure or unknown inventory', () => {
    expect(hint([session(1, top())], { equipment: 'bodyweight' })).toBeNull()
    expect(hint([session(1, [{ reps: 14, difficulty: 1 }])], {}, { exerciseId: 'x', toFailure: true })).toBeNull()
    expect(progressionHint({ logs: [session(1, top())], exercise: exercise('x'), target, inventory: null })).toBeNull()
  })

  it('timed holds: +10 s once the full time felt manageable; never for the bike', () => {
    const plank = { exerciseId: 'x', durationSec: 40 }
    expect(hint([session(1, [{ durationSec: 40, difficulty: 2 }])], { tracking: 'time' }, plank)!.text).toContain('50 s')
    expect(hint([session(1, [{ durationSec: 30, difficulty: 2 }])], { tracking: 'time' }, plank)).toBeNull()
    expect(hint([session(1, [{ durationSec: 300 }])], { tracking: 'time', equipment: 'bike' }, { exerciseId: 'x', durationSec: 300 })).toBeNull()
  })
})
