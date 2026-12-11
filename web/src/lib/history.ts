/** History: per-exercise series, personal records, and calendar helpers. Logs come newest first. */
import type { Exercise, LoggedSet, SessionLog } from './types'

export type Metric = 'weight' | 'reps' | 'time'

export interface Point {
  /** Epoch seconds (session start). */
  t: number
  value: number
  /** The set behind the value, for the tooltip. */
  set: LoggedSet
  logId: string
}

/** What to chart for an exercise: top weight for dumbbell work, best reps otherwise, longest hold for timed. */
export function metricFor(ex: Pick<Exercise, 'tracking' | 'equipment'>): Metric {
  if (ex.tracking === 'time') return 'time'
  return ex.equipment === 'dumbbell' ? 'weight' : 'reps'
}

function setsOf(log: SessionLog, exerciseId: string): LoggedSet[] {
  return log.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets).filter((s) => !s.skipped)
}

/** Heaviest, then most reps; for reps: most reps; for time: longest. */
function best(sets: LoggedSet[], metric: Metric): LoggedSet | undefined {
  const key = (s: LoggedSet) =>
    metric === 'weight' ? [s.weightKg ?? 0, s.reps ?? 0] : metric === 'reps' ? [s.reps ?? 0, s.weightKg ?? 0] : [s.durationSec ?? 0, 0]
  return [...sets].sort((a, b) => {
    const [a0, a1] = key(a)
    const [b0, b1] = key(b)
    return b0! - a0! || b1! - a1!
  })[0]
}

const valueOf = (s: LoggedSet, m: Metric) => (m === 'weight' ? (s.weightKg ?? 0) : m === 'reps' ? (s.reps ?? 0) : (s.durationSec ?? 0))

/** One point per session that did the exercise, oldest first. */
export function exerciseSeries(logs: SessionLog[], exerciseId: string, metric: Metric): Point[] {
  const pts: Point[] = []
  for (const l of logs) {
    const b = best(setsOf(l, exerciseId), metric)
    if (b) pts.push({ t: l.startedAt, value: valueOf(b, metric), set: b, logId: l.id })
  }
  return pts.sort((a, b) => a.t - b.t)
}

export interface Record {
  kind: 'weight' | 'reps' | 'time' | 'volume'
  label: string
  value: number
  set?: LoggedSet
  t: number
}

/** Personal records for one exercise. The earliest session to reach a value holds it. */
export function personalRecords(logs: SessionLog[], exerciseId: string): Record[] {
  const out = new Map<Record['kind'], Record>()
  const take = (r: Record) => {
    const cur = out.get(r.kind)
    if (r.value > 0 && (!cur || r.value > cur.value || (r.value === cur.value && r.t < cur.t))) out.set(r.kind, r)
  }
  for (const l of logs) {
    const sets = setsOf(l, exerciseId)
    if (!sets.length) continue
    for (const s of sets) {
      take({ kind: 'weight', label: 'Heaviest', value: s.weightKg ?? 0, set: s, t: l.startedAt })
      take({ kind: 'reps', label: 'Most reps', value: s.reps ?? 0, set: s, t: l.startedAt })
      take({ kind: 'time', label: 'Longest', value: s.durationSec ?? 0, set: s, t: l.startedAt })
    }
    const volume = sets.reduce((v, s) => v + (s.reps ?? 0) * (s.weightKg ?? 0), 0)
    take({ kind: 'volume', label: 'Best session', value: Math.round(volume), t: l.startedAt })
  }
  return (['weight', 'reps', 'time', 'volume'] as const).map((k) => out.get(k)).filter((r): r is Record => !!r)
}

/** Records `log` set (beat everything before it). `logs` may include `log` itself. */
export function newRecords(logs: SessionLog[], log: SessionLog): { exerciseId: string; kinds: Record['kind'][] }[] {
  const before = logs.filter((l) => l.startedAt < log.startedAt)
  const ids = [...new Set(log.entries.map((e) => e.exerciseId))]
  const out: { exerciseId: string; kinds: Record['kind'][] }[] = []
  for (const id of ids) {
    const prev = personalRecords(before, id)
    if (!before.some((l) => setsOf(l, id).length)) continue // first time is not a record
    const now = personalRecords([log], id)
    const kinds = now.filter((r) => r.value > (prev.find((p) => p.kind === r.kind)?.value ?? 0)).map((r) => r.kind)
    if (kinds.length) out.push({ exerciseId: id, kinds })
  }
  return out
}

/** Local calendar day, "2026-12-11". */
export function dayKey(epochSec: number): string {
  const d = new Date(epochSec * 1000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function byDay(logs: SessionLog[]): Map<string, SessionLog[]> {
  const m = new Map<string, SessionLog[]>()
  for (const l of logs) {
    const k = dayKey(l.startedAt)
    m.set(k, [...(m.get(k) ?? []), l])
  }
  return m
}

/** Weeks (Monday first) covering a month; days outside the month are null. `month` is 0-based. */
export function monthGrid(year: number, month: number): (Date | null)[][] {
  const first = new Date(year, month, 1)
  const days = new Date(year, month + 1, 0).getDate()
  const lead = (first.getDay() + 6) % 7
  const cells: (Date | null)[] = [...Array<null>(lead).fill(null)]
  for (let d = 1; d <= days; d++) cells.push(new Date(year, month, d))
  while (cells.length % 7) cells.push(null)
  const weeks: (Date | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/** Consecutive ISO weeks (Mon–Sun) with at least one session, counting back from this week (or last week if none yet). */
export function weekStreak(logs: SessionLog[], now = new Date()): number {
  const monday = (d: Date) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
    return x.getTime()
  }
  const weeks = new Set(logs.map((l) => monday(new Date(l.startedAt * 1000))))
  const cursor = new Date(monday(now))
  if (!weeks.has(cursor.getTime())) cursor.setDate(cursor.getDate() - 7)
  let n = 0
  while (weeks.has(cursor.getTime())) {
    n++
    cursor.setDate(cursor.getDate() - 7)
  }
  return n
}

/** "8 kg × 12", "12 reps", "0:45", "Skipped". */
export function formatSet(s: LoggedSet): string {
  if (s.skipped) return 'Skipped'
  const kg = s.weightKg !== undefined ? `${Math.round(s.weightKg * 100) / 100} kg` : ''
  const time = s.durationSec !== undefined ? `${Math.floor(s.durationSec / 60)}:${String(s.durationSec % 60).padStart(2, '0')}` : ''
  if (kg && s.reps !== undefined) return `${kg} × ${s.reps}`
  return [kg, s.reps !== undefined ? `${s.reps} reps` : '', time].filter(Boolean).join(' · ')
}
