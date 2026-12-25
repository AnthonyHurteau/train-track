/**
 * The hint on a set. The coach's (`target.hint`) comes first, until what it asks for is done; else the app's
 * own, shown only when there's a real decision to make: go heavier.
 *
 * Looks at the last session that did this exercise the way the target asks (reps or time), in any workout
 * (newest first in `logs`).
 * Every set at the top of the rep range with an average difficulty of 3 or less → the next
 * load the plate inventory can build (both dumbbells, else one). Timed holds: +10 s once the
 * full time felt manageable. Otherwise nothing: the target and "Last time" already say it.
 */
import type { BlockItem, CoachHint, Exercise, LoggedSet, PlateInventory, SessionLog } from './types'
import { NO_LOAD, formatKg, loadOptions, pairOptions, type Load } from './plates'
import { t } from './i18n'

type HintKind = 'plates' | 'time' | 'coach'

interface Hint {
  kind: HintKind
  text: string
  /** The load to switch to (`plates`, and a coach's hint with a weight that can be built). */
  load?: Load
}

const EASY_ENOUGH = 3

type Unit = 'reps' | 'durationSec'
const setsOf = (l: SessionLog, exerciseId: string) =>
  l.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets).filter((s) => !s.skipped)

/** The last session's sets counted in `unit`: a timed one (the circuit) says nothing of a rep range, nor the reverse. */
function lastSets(logs: SessionLog[], exerciseId: string, unit: Unit): LoggedSet[] | undefined {
  for (const l of logs) {
    const sets = setsOf(l, exerciseId).filter((s) => s[unit] !== undefined)
    if (sets.length) return sets
  }
  return undefined
}

const sameKg = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 1e-6

/** The coach's hint, unless its weight was used since. One without a weight stays until the coach changes it. */
function coachHint(h: CoachHint, logs: SessionLog[], exercise: Exercise, inventory: PlateInventory | null, unit: Unit): Hint | null {
  const kg = exercise.equipment === 'dumbbell' ? h.weightKg : undefined // nothing else logs a weight
  if (kg == null) return { kind: 'coach', text: h.text }
  if (logs.some((l) => l.startedAt >= h.since && setsOf(l, exercise.id).some((s) => s[unit] !== undefined && sameKg(s.weightKg, kg)))) return null
  const load =
    kg === 0
      ? NO_LOAD
      : inventory
      ? (pairOptions(inventory).find((o) => sameKg(o.kg, kg)) ?? loadOptions(inventory, 1).find((o) => sameKg(o.kg, kg)))
      : undefined
  return { kind: 'coach', text: h.text, load }
}

const avgEffort = (sets: LoggedSet[]) => {
  const d = sets.map((s) => s.difficulty).filter((x) => x !== undefined)
  return d.length ? d.reduce((a, b) => a + b, 0) / d.length : EASY_ENOUGH
}

export function progressionHint(args: { logs: SessionLog[]; exercise: Exercise; target: BlockItem; inventory: PlateInventory | null }): Hint | null {
  const { logs, exercise, target, inventory } = args
  const timed = target.durationSec !== undefined || exercise.tracking === 'time'
  const unit: Unit = timed ? 'durationSec' : 'reps'
  const coach = target.hint && coachHint(target.hint, logs, exercise, inventory, unit)
  if (coach) return coach

  const last = lastSets(logs, exercise.id, unit)
  if (!last || avgEffort(last) > EASY_ENOUGH) return null

  if (timed) {
    if (exercise.equipment === 'bike') return null
    const goal = target.durationSec ?? 30
    return last.every((s) => (s.durationSec ?? 0) >= goal) ? { kind: 'time', text: t('hint.time', { n: goal + 10 }) } : null
  }

  if (exercise.equipment !== 'dumbbell' || !inventory || target.toFailure || target.repMax === undefined) return null
  const top = target.repMax
  if (!last.every((s) => (s.reps ?? 0) >= top)) return null

  const weight = Math.max(0, ...last.map((s) => s.weightKg ?? 0))
  const next =
    pairOptions(inventory).find((o) => o.kg > weight + 1e-6) ?? loadOptions(inventory, 1).find((o) => o.kg > weight + 1e-6)
  if (!next) return { kind: 'plates', text: t('hint.buyPlates') }
  return { kind: 'plates', text: t('hint.heavier', { kg: formatKg(next.kg), n: target.repMin ?? top }), load: next }
}
