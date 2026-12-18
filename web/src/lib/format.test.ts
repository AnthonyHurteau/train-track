import { describe, expect, it } from 'vitest'
import { blockLabel, describeTempo, estimateBlockSec, estimateWorkoutMin, formatDuration, formatTarget, formatTempo, summarizeBlocks } from './format'
import { block, exercise, workout } from '@/__tests__/fixtures'
import { setLanguage } from './i18n'

describe('format', () => {
  it('describes a tempo in words, leaving out phases of 0', () => {
    expect(describeTempo({ down: 3, pauseBottom: 1, up: 1, pauseTop: 0 })).toBe('3s down · 1s hold · 1s up')
    expect(describeTempo({ down: 2, pauseBottom: 0, up: 1, pauseTop: 1 })).toBe('2s down · 1s up · 1s pause at top')
  })

  it('durations', () => {
    expect(formatDuration(40)).toBe('40 sec')
    expect(formatDuration(300)).toBe('5 min')
    expect(formatDuration(75)).toBe('1:15 min')
  })

  it('targets', () => {
    expect(formatTarget({ exerciseId: 'x', repMin: 12, repMax: 15 })).toBe('12–15')
    expect(formatTarget({ exerciseId: 'x', repMin: 12, repMax: 12 })).toBe('12')
    expect(formatTarget({ exerciseId: 'x', repMin: 15 })).toBe('15')
    expect(formatTarget({ exerciseId: 'x', toFailure: true })).toBe('To failure')
    expect(formatTarget({ exerciseId: 'x', durationSec: 40 })).toBe('40 sec')
    expect(formatTarget({ exerciseId: 'x', repMin: 10, repMax: 12 }, { perSide: true })).toBe('10–12 / side')
    expect(formatTarget({ exerciseId: 'x', durationSec: 30 }, { perSide: true })).toBe('30 sec / side')
    expect(formatTarget({ exerciseId: 'x' })).toBe('—')
    // with the unit, where the numbers stand alone
    expect(formatTarget({ exerciseId: 'x', repMin: 15, repMax: 20 }, undefined, { reps: true })).toBe('15–20 reps')
    expect(formatTarget({ exerciseId: 'x', repMin: 12 }, { perSide: true }, { reps: true })).toBe('12 reps / side')
    expect(formatTarget({ exerciseId: 'x', repMin: 1 }, undefined, { reps: true })).toBe('1 rep')
    expect(formatTarget({ exerciseId: 'x', durationSec: 40 }, undefined, { reps: true })).toBe('40 sec')
    expect(formatTarget({ exerciseId: 'x', toFailure: true }, undefined, { reps: true })).toBe('To failure')
    expect(formatTempo({ down: 3, pauseBottom: 1, up: 1, pauseTop: 0 })).toBe('3-1-1-0')
  })

  it('block labels and summaries', () => {
    expect(blockLabel(block(['a']))).toBe('Straight sets')
    expect(blockLabel(block(['a', 'b']))).toBe('Superset')
    expect(blockLabel(block(['a', 'b', 'c']))).toBe('Circuit')
    expect(blockLabel(block(['a'], { kind: 'warmup' }))).toBe('Warm-up')
    const w = workout([block(['bike'], { kind: 'warmup' }), block(['a', 'b']), block(['c', 'd']), block(['e']), block(['bike'], { kind: 'finisher' })])
    expect(summarizeBlocks(w)).toBe('2 supersets · 1 exercise · finisher')
    expect(summarizeBlocks(workout([block(['a']), block(['b'])]))).toBe('2 exercises')
  })

  it('in French', () => {
    setLanguage('fr')
    expect(formatDuration(40)).toBe('40 s')
    expect(formatDuration(75)).toBe('1:15 min')
    expect(describeTempo({ down: 3, pauseBottom: 1, up: 1, pauseTop: 0 })).toBe('3 s descente · 1 s pause · 1 s montée')
    expect(formatTarget({ exerciseId: 'x', repMin: 12 }, { perSide: true }, { reps: true })).toBe('12 rép. / côté')
    expect(formatTarget({ exerciseId: 'x', toFailure: true })).toBe('Jusqu’à l’échec')
    expect(blockLabel(block(['a']))).toBe('Séries classiques')
    const w = workout([block(['a', 'b']), block(['c', 'd']), block(['e']), block(['bike'], { kind: 'finisher' })])
    expect(summarizeBlocks(w)).toBe('2 supersets · 1 exercice · finisher')
  })

  it('estimates time from targets, tempo, sides and rest', () => {
    const ex = new Map([['s', exercise('s', { perSide: true })]])
    // 1 round of 10 reps at the default 3 s/rep + 10 s switch, no rest after the last round.
    expect(estimateBlockSec(block(['a'], { rounds: 1, items: [{ exerciseId: 'a', repMin: 10 }] }), new Map())).toBe(40)
    // Per side doubles work and adds a side switch.
    expect(estimateBlockSec(block(['s'], { rounds: 1, items: [{ exerciseId: 's', repMin: 10 }] }), ex)).toBe(80)
    // Rest only between rounds.
    expect(estimateBlockSec(block(['a'], { rounds: 3, restSec: 60, items: [{ exerciseId: 'a', durationSec: 30, restSec: 0 }] }), new Map())).toBe(3 * 30 + 2 * 60)
    // The last item's own rest is the block's (between rounds, before the next block): only set-up time.
    expect(estimateBlockSec(block(['a'], { rounds: 2, restSec: 60, items: [{ exerciseId: 'a', durationSec: 30, restSec: 45 }] }), new Map())).toBe(2 * (30 + 10) + 60)
    // Tempo replaces the default seconds per rep.
    const slow = { exerciseId: 'a', repMin: 10, tempo: { down: 3, pauseBottom: 1, up: 1, pauseTop: 0 } }
    expect(estimateBlockSec(block(['a'], { rounds: 1, items: [slow] }), new Map())).toBe(10 * 5 + 10)
    expect(estimateWorkoutMin(workout([block(['a'], { rounds: 1, items: [{ exerciseId: 'a', durationSec: 300, restSec: 0 }] })]), new Map())).toBe(5)
    const five = (more: object = {}) => block(['a'], { rounds: 1, items: [{ exerciseId: 'a', durationSec: 300, restSec: 0 }], ...more })
    expect(estimateWorkoutMin(workout([five({ restAfterSec: 120 }), five()]), new Map())).toBe(12) // 5 + 2 + 5
    expect(estimateWorkoutMin(workout([five(), five()]), new Map())).toBe(12) // 5 + 1:30 + 5, rounded
  })
})
