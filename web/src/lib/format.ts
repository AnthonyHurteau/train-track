import type { Block, BlockItem, Exercise, Tempo, Workout } from './types'
import { restAfterOf } from './session-plan'
import { t, type Key } from './i18n'

export function formatDuration(sec: number): string {
  if (sec < 60) return t('unit.sec', { n: sec })
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return t('unit.min', { n: s ? `${m}:${String(s).padStart(2, '0')}` : m })
}

export function formatTempo(t: Tempo): string {
  return `${t.down}-${t.pauseBottom}-${t.up}-${t.pauseTop}`
}

/** What one tempo means, for a workout in progress: "3s down · 1s hold · 1s up" (phases of 0 left out). */
export function describeTempo(tempo: Tempo): string {
  return [
    tempo.down && t('tempo.down', { n: tempo.down }),
    tempo.pauseBottom && t('tempo.hold', { n: tempo.pauseBottom }),
    tempo.up && t('tempo.up', { n: tempo.up }),
    tempo.pauseTop && t('tempo.top', { n: tempo.pauseTop }),
  ].filter(Boolean).join(' · ')
}

/**
 * "12–15", "15+", "To failure", "40 sec" — plus "per side" where it applies. `reps`: say what the numbers
 * count ("12–15 reps"), where they stand alone (the workout in progress).
 */
export function formatTarget(item: BlockItem, ex?: Pick<Exercise, 'perSide'>, opts?: { reps?: boolean }): string {
  let s: string
  const reps = (n: number | string, count: number) => (opts?.reps ? t('unit.reps', { n, count }) : String(n))
  if (item.durationSec !== undefined) s = formatDuration(item.durationSec)
  else if (item.toFailure) s = t('target.failure')
  else if (item.repMin !== undefined && item.repMax !== undefined && item.repMax !== item.repMin)
    s = reps(`${item.repMin}–${item.repMax}`, item.repMax)
  else if (item.repMin !== undefined) s = reps(item.repMin, item.repMin)
  else s = '—'
  return ex?.perSide && s !== '—' ? t('target.perSide', { target: s }) : s
}

export function blockLabel(b: Block): string {
  return t(`block.${blockKind(b)}`)
}

/** What kind of block it is, for its label. */
function blockKind(b: Block): 'warmup' | 'finisher' | 'circuit' | 'superset' | 'straight' {
  if (b.kind === 'warmup' || b.kind === 'finisher') return b.kind
  return b.items.length >= 3 ? 'circuit' : b.items.length === 2 ? 'superset' : 'straight'
}

const DEFAULT_SEC_PER_REP = 3
const SWITCH_SEC = 10

function tempoSec(t?: Tempo) {
  return t ? Math.max(1, t.down + t.pauseBottom + t.up + t.pauseTop) : DEFAULT_SEC_PER_REP
}

/** Rough work + rest time of one pass through an item. The last of a round gets only the set-up time: the block's rest comes then. */
function itemSec(item: BlockItem, ex?: Exercise, last = false): number {
  const sides = ex?.perSide ? 2 : 1
  let work: number
  if (item.durationSec !== undefined) work = item.durationSec
  else if (item.toFailure) work = 15 * DEFAULT_SEC_PER_REP
  else {
    const reps = ((item.repMin ?? 10) + (item.repMax ?? item.repMin ?? 10)) / 2
    work = reps * tempoSec(item.tempo)
  }
  return work * sides + (sides - 1) * SWITCH_SEC + (last ? Math.min(item.restSec ?? SWITCH_SEC, SWITCH_SEC) : (item.restSec ?? SWITCH_SEC))
}

export function estimateBlockSec(b: Block, exercises: Map<string, Exercise>): number {
  const round = b.items.reduce((s, i, k) => s + itemSec(i, exercises.get(i.exerciseId), k === b.items.length - 1), 0)
  return b.rounds * round + Math.max(0, b.rounds - 1) * b.restSec
}

export function estimateWorkoutMin(w: Workout, exercises: Map<string, Exercise>): number {
  // Each block, then the rest before the next one (none after the last).
  const sec = w.blocks.reduce((s, b, i) => s + estimateBlockSec(b, exercises) + (i < w.blocks.length - 1 ? restAfterOf(b) : 0), 0)
  return Math.round(sec / 60)
}

/** "3 supersets · finisher", "1 circuit · finisher", "6 exercises". Warm-ups are left out. */
export function summarizeBlocks(w: Pick<Workout, 'blocks'>): string {
  const counts = new Map<'finisher' | 'exercise' | 'superset' | 'circuit', number>()
  for (const b of w.blocks) {
    if (b.kind === 'warmup') continue
    const kind = blockKind(b)
    const label = kind === 'straight' ? 'exercise' : (kind as 'finisher' | 'superset' | 'circuit')
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts].map(([label, n]) => t(`summary.${label}` as Key, { n })).join(' · ')
}
