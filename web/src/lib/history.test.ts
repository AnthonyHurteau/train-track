import { describe, expect, it } from 'vitest'
import { byDay, dayKey, exerciseSeries, metricFor, monthGrid, newRecords, personalRecords, weekStreak } from './history'
import type { LoggedSet, SessionLog } from './types'

const at = (y: number, m: number, d: number, h = 18) => new Date(y, m, d, h).getTime() / 1000
const log = (id: string, t: number, sets: Partial<LoggedSet>[], ex = 'x'): SessionLog => ({
  id, workoutId: 'w', workoutKey: 'A', workoutName: 'Push', startedAt: t, endedAt: t + 1800,
  entries: [{ exerciseId: ex, block: 0, sets: sets.map((s, i) => ({ round: i + 1, ...s })) }],
})

// Newest first, like the API.
const logs = [
  log('3', at(2026, 11, 10), [{ reps: 10, weightKg: 10 }, { reps: 8, weightKg: 10 }]),
  log('2', at(2026, 11, 8), [{ reps: 12, weightKg: 8 }, { reps: 15, weightKg: 6 }, { round: 3, skipped: true, weightKg: 50 }]),
  log('1', at(2026, 11, 3), [{ reps: 12, weightKg: 8 }]),
]

describe('series and records', () => {
  it('picks the metric from the exercise', () => {
    expect(metricFor({ tracking: 'reps', equipment: 'dumbbell' })).toBe('weight')
    expect(metricFor({ tracking: 'reps', equipment: 'bodyweight' })).toBe('reps')
    expect(metricFor({ tracking: 'time', equipment: 'bodyweight' })).toBe('time')
  })

  it('one best point per session, oldest first, skipped sets ignored', () => {
    const s = exerciseSeries(logs, 'x', 'weight')
    expect(s.map((p) => [p.logId, p.value, p.set.reps])).toEqual([['1', 8, 12], ['2', 8, 12], ['3', 10, 10]])
    expect(exerciseSeries(logs, 'x', 'reps').map((p) => p.value)).toEqual([12, 15, 10])
    expect(exerciseSeries(logs, 'nope', 'weight')).toEqual([])
  })

  it('records keep the earliest session that reached them', () => {
    const r = personalRecords(logs, 'x')
    expect(r.map((x) => [x.kind, x.value])).toEqual([['weight', 10], ['reps', 15], ['volume', 186]])
    expect(personalRecords([...logs, log('0', at(2026, 10, 1), [{ reps: 15 }])], 'x').find((x) => x.kind === 'reps')!.t).toBe(at(2026, 10, 1))
  })

  it('new records: only beats, never a first time', () => {
    expect(newRecords(logs, logs[0]!)).toEqual([{ exerciseId: 'x', kinds: ['weight'] }])
    expect(newRecords(logs, logs[2]!)).toEqual([])
    expect(newRecords(logs, logs[1]!)).toEqual([{ exerciseId: 'x', kinds: ['reps', 'volume'] }])
  })
})

describe('calendar', () => {
  it('local day keys and grouping', () => {
    expect(dayKey(at(2026, 0, 5, 23))).toBe('2026-01-05')
    expect(byDay([...logs, log('4', at(2026, 11, 10, 7), [])]).get('2026-12-10')!.map((l) => l.id)).toEqual(['3', '4'])
  })

  it('month grid starts on Monday and pads with nulls', () => {
    const g = monthGrid(2026, 11) // Dec 2026 starts on a Tuesday
    expect(g[0]![0]).toBeNull()
    expect(g[0]![1]!.getDate()).toBe(1)
    expect(g.flat().filter(Boolean)).toHaveLength(31)
    expect(g.every((w) => w.length === 7)).toBe(true)
  })

  it('week streak counts back from this week, or last week if this one is empty', () => {
    const now = new Date(2026, 11, 11) // Friday
    expect(weekStreak(logs, now)).toBe(2)
    expect(weekStreak(logs, new Date(2026, 11, 14))).toBe(2) // next Monday, nothing yet
    expect(weekStreak(logs, new Date(2026, 11, 22))).toBe(0)
    expect(weekStreak([], now)).toBe(0)
  })
})

it('formats sets', async () => {
  const { formatSet } = await import('./history')
  expect(formatSet({ round: 1, weightKg: 8, reps: 12 })).toBe('8 kg × 12')
  expect(formatSet({ round: 1, reps: 20 })).toBe('20 reps')
  expect(formatSet({ round: 1, durationSec: 45 })).toBe('0:45')
  expect(formatSet({ round: 1, skipped: true })).toBe('Skipped')
})
