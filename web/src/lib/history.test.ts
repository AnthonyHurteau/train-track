import { describe, expect, it } from 'vitest'
import {
  formatSet,
  byDay, chartable, dayKey, exerciseSeries, metricFor, metricsFor, mondayOf, monthGrid, newRecords, personalRecords, progressRows, spanText, trendOf, trendText,
  weeklyVolume, weekStreak, daysThisWeek,
} from './history'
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
    expect(metricsFor({ tracking: 'reps', equipment: 'dumbbell' })).toEqual(['weight', 'reps', 'volume'])
    expect(metricsFor({ tracking: 'reps', equipment: 'bodyweight' })).toEqual(['reps'])
    expect(metricsFor({ tracking: 'time', equipment: 'dumbbell' })).toEqual(['time', 'weight'])
    expect(metricsFor({ tracking: 'time', equipment: 'bodyweight' })).toEqual(['time'])
  })

  it('timed sets with and without a weight: no 0 kg point, no record for the first weight, charts with data only', () => {
    const old = log('1', at(2026, 11, 3), [{ durationSec: 45 }])
    const now = log('2', at(2026, 11, 8), [{ durationSec: 45, weightKg: 14 }, { durationSec: 45, weightKg: 20 }])
    const more = log('3', at(2026, 11, 10), [{ durationSec: 45, weightKg: 22 }])
    const hold = { id: 'x', tracking: 'time', equipment: 'dumbbell' } as const
    expect(exerciseSeries([now, old], 'x', 'weight').map((p) => p.value)).toEqual([20])
    expect(exerciseSeries([now, old], 'x', 'time').map((p) => p.set.weightKg)).toEqual([undefined, 20])
    expect(newRecords([now, old], now)).toEqual([])
    expect(newRecords([more, now, old], more)).toEqual([{ exerciseId: 'x', kinds: ['weight'] }])
    expect(chartable([old], hold)).toEqual(['time'])
    expect(chartable([now, old], hold)).toEqual(['time', 'weight'])
    expect(chartable([old], { ...hold, tracking: 'reps' })).toEqual(['time'])
    expect(chartable([], hold)).toEqual(['time', 'weight'])
    // only done without a weight: still in the progress list, by its time
    expect(progressRows([old], [{ ...hold, tracking: 'reps' }]).map((r) => r.metric)).toEqual(['time'])
    expect(chartable(logs, { ...hold, tracking: 'reps' })).toEqual(['weight', 'reps', 'volume'])
  })

  it('no weight by choice (0 kg): reps like a bodyweight set, off the weight and volume charts, no record for the first weight', () => {
    const lift = { id: 'x', tracking: 'reps', equipment: 'dumbbell' } as const
    const none = log('1', at(2026, 11, 3), [{ reps: 15, weightKg: 0 }])
    const loaded = log('2', at(2026, 11, 8), [{ reps: 10, weightKg: 4 }])
    expect(formatSet({ round: 1, reps: 15, weightKg: 0 })).toBe('15 reps')
    expect(chartable([none], lift)).toEqual(['reps'])
    expect(exerciseSeries([loaded, none], 'x', 'weight').map((p) => p.value)).toEqual([4])
    expect(exerciseSeries([loaded, none], 'x', 'volume').map((p) => p.value)).toEqual([40])
    expect(personalRecords([none], 'x').map((r) => r.kind)).toEqual(['reps'])
    expect(newRecords([loaded, none], loaded)).toEqual([])
    // weight dropped since: the progress list follows the latest session, and more reps that way is no record
    const dropped = log('3', at(2026, 11, 12), [{ reps: 20, weightKg: 0 }])
    const all = [dropped, loaded]
    expect(newRecords(all, dropped)).toEqual([])
    expect(progressRows(all, [lift]).map((r) => [r.metric, r.lastT, r.series.at(-1)!.value])).toEqual([['reps', dropped.startedAt, 20]])
    expect(progressRows([loaded], [lift])[0]!.metric).toBe('weight')
  })

  it('volume: the session total, labelled by its heaviest set', () => {
    const s = exerciseSeries(logs, 'x', 'volume')
    expect(s.map((p) => [p.value, p.set.weightKg])).toEqual([[96, 8], [186, 8], [180, 10]])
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
    const earlier = log('0', at(2026, 10, 1), [{ reps: 10, weightKg: 10 }, { reps: 15, weightKg: 6 }])
    const withEarlier = personalRecords([...logs, earlier], 'x')
    expect(withEarlier.find((x) => x.kind === 'weight')!.t).toBe(at(2026, 10, 1))
    expect(withEarlier.find((x) => x.kind === 'reps')!.t).toBe(at(2026, 10, 1)) // same reps, same weight
  })

  it('most reps: on a tie, the heavier set holds it', () => {
    const tie = [
      log('b', at(2026, 11, 9), [{ reps: 12, weightKg: 10 }]),
      log('a', at(2026, 11, 2), [{ reps: 12, weightKg: 6 }, { reps: 12 }]),
    ]
    const reps = personalRecords(tie, 'x').find((x) => x.kind === 'reps')!
    expect([reps.value, reps.set?.weightKg, reps.t]).toEqual([12, 10, at(2026, 11, 9)])
    // within one session too
    const one = personalRecords([log('c', at(2026, 11, 2), [{ reps: 12, weightKg: 6 }, { reps: 12, weightKg: 8 }])], 'x')
    expect(one.find((x) => x.kind === 'reps')!.set?.weightKg).toBe(8)
    // more reps still beat a heavier set
    const more = personalRecords([...tie, log('d', at(2026, 11, 1), [{ reps: 13, weightKg: 4 }])], 'x')
    expect(more.find((x) => x.kind === 'reps')!.value).toBe(13)
  })

  it('new records: only beats, never a first time', () => {
    expect(newRecords(logs, logs[0]!)).toEqual([{ exerciseId: 'x', kinds: ['weight'] }])
    expect(newRecords(logs, logs[2]!)).toEqual([])
    expect(newRecords(logs, logs[1]!)).toEqual([{ exerciseId: 'x', kinds: ['reps', 'volume'] }])
  })

  it('tying most reps at a heavier weight is a record, at the same weight it is not', () => {
    const before = log('1', at(2026, 11, 3), [{ reps: 12, weightKg: 8 }, { reps: 6, weightKg: 20 }])
    const heavier = log('2', at(2026, 11, 8), [{ reps: 12, weightKg: 10 }])
    const same = log('3', at(2026, 11, 8), [{ reps: 12, weightKg: 8 }])
    expect(newRecords([heavier, before], heavier)).toEqual([{ exerciseId: 'x', kinds: ['reps'] }])
    expect(newRecords([same, before], same)).toEqual([])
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

  it('days this week: Monday first, this week only, twice a day counts once', () => {
    const week = [log('a', at(2026, 11, 6), []), log('b', at(2026, 11, 7, 7), []), log('c', at(2026, 11, 7, 19), []), log('d', at(2026, 11, 13, 23), [])]
    // Sunday the 6th is last week; Mon 7 (twice) and Sun 13 late are this one
    expect(daysThisWeek(week, new Date(2026, 11, 10))).toEqual([true, false, false, false, false, false, true])
    expect(daysThisWeek(week, new Date(2026, 11, 14))).toEqual(Array(7).fill(false))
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

describe('progress', () => {
  const day = 86400
  const pts = (...vs: [number, number][]) => vs.map(([d, value]) => ({ t: d * day, value }))

  it('trend: newest against the last session at least four weeks before, else the first', () => {
    expect(trendOf(pts([0, 8]))).toBeNull()
    expect(trendOf(pts([0, 6], [10, 8], [20, 10]))).toEqual({ delta: 4, days: 20 })
    expect(trendOf(pts([0, 6], [5, 7], [12, 8], [40, 10]))).toEqual({ delta: 2, days: 28 })
    expect(trendOf(pts([0, 10], [3, 9.5]))).toEqual({ delta: -0.5, days: 3 })
  })

  it('trend text', () => {
    expect(trendText({ delta: 2, days: 28 }, 'weight')).toBe('+2 kg in 4 weeks')
    expect(trendText({ delta: -1, days: 9 }, 'reps')).toBe('−1 rep in 9 days')
    expect(trendText({ delta: 3, days: 1 }, 'reps')).toBe('+3 reps in 1 day')
    expect(trendText({ delta: 15, days: 21 }, 'time')).toBe('+0:15 in 3 weeks')
    expect(trendText({ delta: 0, days: 20 }, 'weight')).toBe('Steady for 3 weeks')
    expect(trendText({ delta: 1200, days: 28 }, 'volume')).toMatch(/^\+1.200 kg in 4 weeks$/)
    expect(trendText({ delta: 0, days: 0 }, 'weight')).toBe('Same as earlier today')
    expect(spanText(0)).toBe('today')
    expect(spanText(13)).toBe('in 13 days')
  })

  it('rows: exercises with logged sets, most recent first, with their metric', () => {
    const two = [...logs, log('4', at(2026, 11, 9), [{ reps: 20 }], 'plank')]
    const rows = progressRows(two, [
      { id: 'plank', tracking: 'reps', equipment: 'bodyweight' },
      { id: 'x', tracking: 'reps', equipment: 'dumbbell' },
      { id: 'never', tracking: 'reps', equipment: 'dumbbell' },
    ])
    expect(rows.map((r) => [r.exerciseId, r.metric, r.series.length])).toEqual([['x', 'weight', 3], ['plank', 'reps', 1]])
    expect(rows[0]!.trend).toEqual({ delta: 2, days: 7 })
    expect(rows[1]!.trend).toBeNull()
  })

  it('weekly volume: Monday weeks, oldest first, empty weeks kept, skipped sets left out', () => {
    expect(mondayOf(new Date(2026, 11, 13, 20))).toEqual(new Date(2026, 11, 7))
    const w = weeklyVolume(logs, 3, new Date(2026, 11, 11))
    expect(w.map((x) => x.start)).toEqual([new Date(2026, 10, 23), new Date(2026, 10, 30), new Date(2026, 11, 7)])
    expect(w.map((x) => [x.sessions, x.sets, x.volumeKg])).toEqual([[0, 0, 0], [1, 1, 96], [2, 4, 180 + 186]])
  })
})
