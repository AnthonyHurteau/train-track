import { describe, expect, it } from 'vitest'
import { progressionHint } from './progression'
import { block, exercise } from '@/__tests__/fixtures'
import type { BlockItem, LoggedSet, SessionLog } from './types'

const INV = { handleKg: 1.6, collarsKg: 0.4, dumbbells: 2, plates: [{ kg: 2, count: 4 }, { kg: 1, count: 8 }] }
const b = block(['x'], { restSec: 75 })
const target: BlockItem = { exerciseId: 'x', repMin: 10, repMax: 12 }

const session = (i: number, sets: Partial<LoggedSet>[], workoutId = 'w'): SessionLog => ({
  id: String(i), workoutId, workoutKey: 'A', workoutName: '', startedAt: i, endedAt: i,
  entries: [{ exerciseId: 'x', block: 0, sets: sets.map((s, r) => ({ round: r + 1, ...s })) }],
})
const top = (kg = 8, difficulty = 2) => [{ reps: 12, weightKg: kg, difficulty }, { reps: 12, weightKg: kg, difficulty }]
const hint = (logs: SessionLog[], patch: Parameters<typeof exercise>[1] = {}, t = target) =>
  progressionHint({ logs, workoutId: 'w', exercise: exercise('x', patch), target: t, block: b, inventory: INV })

describe('progressionHint', () => {
  it('first time', () => {
    expect(hint([])!.kind).toBe('first')
    expect(hint([session(1, top(), 'other')])!.kind).toBe('first')
  })

  it('reps first, one more on the weakest set', () => {
    const h = hint([session(1, [{ reps: 12, weightKg: 8 }, { reps: 10, weightKg: 8 }])])!
    expect(h.kind).toBe('reps')
    expect(h.text).toContain('aim for 11 (up to 12)')
  })

  it('holds when the top of the range was hard', () => {
    expect(hint([session(1, top(8, 4))])!.kind).toBe('hold')
  })

  it('climbs tempo → unilateral → rest → plates, one rung per easy session at the top', () => {
    const logs = [1, 2, 3, 4].map((i) => session(10 - i, top()))
    expect(hint(logs.slice(0, 1))!.kind).toBe('tempo')
    expect(hint(logs.slice(0, 1))!.text).toContain('3-1-1-0')
    expect(hint(logs.slice(0, 2))!.kind).toBe('unilateral')
    expect(hint(logs.slice(0, 3))!.text).toContain('60 s')
    const p = hint(logs)!
    expect(p.kind).toBe('plates')
    expect(p.load).toEqual({ kg: 10, platesPerSide: [2, 1, 1] })
    expect(p.text).toContain('back to 10 reps')
  })

  it('a heavier weight restarts the ladder', () => {
    expect(hint([session(3, top(10)), session(2, top(8)), session(1, top(8))])!.kind).toBe('tempo')
  })

  it('skips unilateral for bodyweight and per-side moves; plates fall back to one dumbbell, then to buying', () => {
    const two = [session(2, top()), session(1, top())]
    expect(hint(two, { equipment: 'bodyweight' })!.kind).toBe('rest')
    expect(hint(two, { perSide: true })!.kind).toBe('rest')
    const many = [5, 4, 3, 2].map((i) => session(i, top(10)))
    expect(hint(many)!.load?.kg).toBe(12)
    const maxed = [5, 4, 3, 2].map((i) => session(i, top(18)))
    expect(hint(maxed)!.text).toContain('buy plates')
  })

  it('to failure and timed holds', () => {
    expect(hint([session(1, [{ reps: 14 }, { reps: 11 }])], {}, { exerciseId: 'x', toFailure: true })!.text).toBe('Beat 14 reps on at least one set.')
    const plank = { exerciseId: 'x', durationSec: 40 }
    expect(hint([session(1, [{ durationSec: 40, difficulty: 2 }])], { tracking: 'time' }, plank)!.text).toContain('50 s')
    expect(hint([session(1, [{ durationSec: 30 }])], { tracking: 'time' }, plank)).toBeNull()
    expect(hint([session(1, [{ durationSec: 300 }])], { tracking: 'time', equipment: 'bike' }, { exerciseId: 'x', durationSec: 300 })).toBeNull()
  })
})
