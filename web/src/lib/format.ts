import type { Block, BlockItem, Exercise, Tempo, Workout } from './types'
import { restAfterOf } from './session-plan'

export function formatDuration(sec: number): string {
  if (sec < 60) return `${sec} sec`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s ? `${m}:${String(s).padStart(2, '0')} min` : `${m} min`
}

export function formatTempo(t: Tempo): string {
  return `${t.down}-${t.pauseBottom}-${t.up}-${t.pauseTop}`
}

/** What one tempo means, for a workout in progress: "3s down · 1s hold · 1s up" (phases of 0 left out). */
export function describeTempo(t: Tempo): string {
  return [
    t.down && `${t.down}s down`,
    t.pauseBottom && `${t.pauseBottom}s hold`,
    t.up && `${t.up}s up`,
    t.pauseTop && `${t.pauseTop}s pause at top`,
  ].filter(Boolean).join(' · ')
}

/**
 * "12–15", "15+", "To failure", "40 sec" — plus "per side" where it applies. `reps`: say what the numbers
 * count ("12–15 reps"), where they stand alone (the workout in progress).
 */
export function formatTarget(item: BlockItem, ex?: Pick<Exercise, 'perSide'>, opts?: { reps?: boolean }): string {
  let t: string
  const unit = opts?.reps ? ' reps' : ''
  if (item.durationSec !== undefined) t = formatDuration(item.durationSec)
  else if (item.toFailure) t = 'To failure'
  else if (item.repMin !== undefined && item.repMax !== undefined && item.repMax !== item.repMin)
    t = `${item.repMin}–${item.repMax}${unit}`
  else if (item.repMin !== undefined) t = `${item.repMin}${item.repMin === 1 && unit ? ' rep' : unit}`
  else t = '—'
  return ex?.perSide && t !== '—' ? `${t} / side` : t
}

export function blockLabel(b: Block): string {
  if (b.kind === 'warmup') return 'Warm-up'
  if (b.kind === 'finisher') return 'Finisher'
  if (b.items.length >= 3) return 'Circuit'
  if (b.items.length === 2) return 'Superset'
  return 'Straight sets'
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
  const counts = new Map<string, number>()
  for (const b of w.blocks) {
    if (b.kind === 'warmup') continue
    const label = b.kind === 'finisher' ? 'finisher' : b.items.length === 1 ? 'exercise' : blockLabel(b).toLowerCase()
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts]
    .map(([label, n]) => (label === 'finisher' && n === 1 ? label : `${n} ${label}${n === 1 ? '' : 's'}`))
    .join(' · ')
}
