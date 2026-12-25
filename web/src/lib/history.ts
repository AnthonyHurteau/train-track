/** History: per-exercise series, personal records, and calendar helpers. Logs come newest first. */
import type { Exercise, LoggedSet, SessionLog } from './types'
import { num, t } from './i18n'

/** `volume`: the session's reps × kg, summed. */
export type Metric = 'weight' | 'reps' | 'time' | 'volume'

interface Point {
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

/** What the exercise page can switch between; the first is `metricFor`. */
export function metricsFor(ex: Pick<Exercise, 'tracking' | 'equipment'>): Metric[] {
  if (ex.tracking === 'time') return ex.equipment === 'dumbbell' ? ['time', 'weight'] : ['time']
  return ex.equipment === 'dumbbell' ? ['weight', 'reps', 'volume'] : ['reps']
}

/**
 * `metricsFor` with something logged to chart: a hold without weights has no weight chart, a dumbbell exercise
 * only done for time charts its time. Nothing logged at all: `metricsFor`.
 */
export function chartable(logs: SessionLog[], ex: Pick<Exercise, 'id' | 'tracking' | 'equipment'>): Metric[] {
  const all = metricsFor(ex)
  const has = (m: Metric) => exerciseSeries(logs, ex.id, m).some((p) => p.value > 0)
  const some = all.filter(has)
  return some.length ? some : has('time') ? ['time'] : all
}

function setsOf(log: SessionLog, exerciseId: string): LoggedSet[] {
  return log.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets).filter((s) => !s.skipped)
}

/** Heaviest, then most reps; for reps: most reps; for time: longest, then heaviest. */
function best(sets: LoggedSet[], metric: Metric): LoggedSet | undefined {
  const key = (s: LoggedSet) =>
    metric === 'weight' || metric === 'volume' ? [s.weightKg ?? 0, s.reps ?? 0] : metric === 'reps' ? [s.reps ?? 0, s.weightKg ?? 0] : [s.durationSec ?? 0, s.weightKg ?? 0]
  return [...sets].sort((a, b) => {
    const [a0, a1] = key(a)
    const [b0, b1] = key(b)
    return b0! - a0! || b1! - a1!
  })[0]
}

const valueOf = (s: LoggedSet, m: Metric) => (m === 'weight' ? (s.weightKg ?? 0) : m === 'reps' ? (s.reps ?? 0) : (s.durationSec ?? 0))
const volumeOf = (sets: LoggedSet[]) => Math.round(sets.reduce((v, s) => v + (s.reps ?? 0) * (s.weightKg ?? 0), 0))

/** One point per session that did the exercise, oldest first. For `volume`, `set` is the session's heaviest. */
export function exerciseSeries(logs: SessionLog[], exerciseId: string, metric: Metric): Point[] {
  const pts: Point[] = []
  for (const l of logs) {
    // a set done without a weight (0, or not logged: timed ones didn't have it before) isn't a lift of 0 kg
    const sets = setsOf(l, exerciseId).filter((s) => (metric !== 'weight' && metric !== 'volume') || (s.weightKg ?? 0) > 0)
    const b = best(sets, metric)
    if (b) pts.push({ t: l.startedAt, value: metric === 'volume' ? volumeOf(sets) : valueOf(b, metric), set: b, logId: l.id })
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

/**
 * Personal records for one exercise. On a tie, "Most reps" goes to the heavier set; otherwise (and between
 * equal sets) the earliest session to reach the value holds it.
 */
export function personalRecords(logs: SessionLog[], exerciseId: string): Record[] {
  const out = new Map<Record['kind'], Record>()
  const weight = (r: Record) => (r.kind === 'reps' ? (r.set?.weightKg ?? 0) : 0)
  const take = (r: Record) => {
    const cur = out.get(r.kind)
    if (r.value <= 0) return
    if (!cur || r.value > cur.value) return void out.set(r.kind, r)
    if (r.value < cur.value) return
    if (weight(r) > weight(cur) || (weight(r) === weight(cur) && r.t < cur.t)) out.set(r.kind, r)
  }
  for (const l of logs) {
    const sets = setsOf(l, exerciseId)
    if (!sets.length) continue
    for (const s of sets) {
      take({ kind: 'weight', label: t('record.weight'), value: s.weightKg ?? 0, set: s, t: l.startedAt })
      take({ kind: 'reps', label: t('record.reps'), value: s.reps ?? 0, set: s, t: l.startedAt })
      take({ kind: 'time', label: t('record.time'), value: s.durationSec ?? 0, set: s, t: l.startedAt })
    }
    take({ kind: 'volume', label: t('record.volume'), value: volumeOf(sets), t: l.startedAt })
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
    const beats = (r: Record) => {
      const p = prev.find((x) => x.kind === r.kind)
      // the first weight ever logged beats nothing, nor does its volume (done without one until then)
      if (!p) return r.kind !== 'weight' && r.kind !== 'volume'
      // more reps by dropping the weight altogether is no record over weighted ones
      if (r.kind === 'reps' && r.set?.weightKg === 0 && prev.some((x) => x.kind === 'weight')) return false
      if (r.value > p.value) return true
      // Tying "Most reps" at a heavier weight takes the record too.
      return r.kind === 'reps' && r.value === p.value && (r.set?.weightKg ?? 0) > (p.set?.weightKg ?? 0)
    }
    const kinds = now.filter(beats).map((r) => r.kind)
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
  const monday = (d: Date) => mondayOf(d).getTime()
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

/** "8 kg × 12", "12 reps" (no weight), "0:45", "Skipped". */
export function formatSet(s: LoggedSet): string {
  if (s.skipped) return t('set.skipped')
  const kg = s.weightKg ? `${num(Math.round(s.weightKg * 100) / 100)} kg` : ''
  const time = s.durationSec !== undefined ? `${Math.floor(s.durationSec / 60)}:${String(s.durationSec % 60).padStart(2, '0')}` : ''
  if (kg && s.reps !== undefined) return `${kg} × ${s.reps}`
  return [kg, s.reps !== undefined ? t('unit.reps', { n: s.reps }) : '', time].filter(Boolean).join(' · ')
}

const DAY = 86400

/** How far back "the latest change" looks: the last session at least this long before the newest one. */
const TREND_WINDOW_DAYS = 28

interface Trend {
  delta: number
  /** Days between the baseline session and the latest one. */
  days: number
}

/**
 * The latest change of a series (oldest first): the newest value against the last session at least
 * four weeks before it, or the first session when the history is shorter. Null under two sessions.
 */
export function trendOf(series: Pick<Point, 't' | 'value'>[]): Trend | null {
  if (series.length < 2) return null
  const last = series.at(-1)!
  const cutoff = last.t - TREND_WINDOW_DAYS * DAY
  const base = [...series].reverse().find((p) => p.t <= cutoff) ?? series[0]!
  return { delta: Math.round((last.value - base.value) * 100) / 100, days: Math.round((last.t - base.t) / DAY) }
}

/** "in 9 days", "in 4 weeks", "today" (`steady`: "for 9 days"). */
export function spanText(days: number, steady = false): string {
  if (days < 1) return t('span.today')
  const weeks = days >= 14
  return t(`span.${steady ? 'for' : 'in'}.${weeks ? 'weeks' : 'days'}`, { n: weeks ? Math.round(days / 7) : days })
}

/** "+2 kg in 4 weeks", "−1 rep in 9 days", "+0:15 in 3 weeks", "Steady for 3 weeks". */
export function trendText(tr: Trend, metric: Metric): string {
  if (tr.delta === 0) return tr.days < 1 ? t('trend.sameToday') : t('trend.steady', { span: spanText(tr.days, true) })
  const sign = tr.delta > 0 ? '+' : '−'
  const a = Math.abs(tr.delta)
  const amount =
    metric === 'weight' || metric === 'volume' ? `${num(a)} kg` : metric === 'reps' ? t('unit.reps', { n: a }) : `${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`
  return `${sign}${amount} ${spanText(tr.days)}`
}

interface ExerciseProgressRow {
  exerciseId: string
  metric: Metric
  series: Point[]
  trend: Trend | null
  /** Epoch seconds of the latest session with the exercise. */
  lastT: number
}

/** Every exercise with a logged set, most recently done first. */
export function progressRows(logs: SessionLog[], exercises: Pick<Exercise, 'id' | 'tracking' | 'equipment'>[]): ExerciseProgressRow[] {
  const rows: ExerciseProgressRow[] = []
  for (const ex of exercises) {
    const lastT = Math.max(...logs.filter((l) => setsOf(l, ex.id).length).map((l) => l.startedAt))
    // the first metric the latest session has (done without weight now: its reps, not the last weight lifted)
    const options = chartable(logs, ex).map((metric) => ({ metric, series: exerciseSeries(logs, ex.id, metric) }))
    const { metric, series } = options.find((o) => o.series.at(-1)?.t === lastT) ?? options[0]!
    if (!series.length) continue
    rows.push({ exerciseId: ex.id, metric, series, trend: trendOf(series), lastT })
  }
  return rows.sort((a, b) => b.lastT - a.lastT)
}

/** This week (Monday first): which days have a session. */
export function daysThisWeek(logs: SessionLog[], now = new Date()): boolean[] {
  const start = mondayOf(now).getTime()
  const days = Array<boolean>(7).fill(false)
  for (const l of logs) {
    const d = mondayOf(new Date(l.startedAt * 1000))
    if (d.getTime() !== start) continue
    const at = new Date(l.startedAt * 1000)
    days[(at.getDay() + 6) % 7] = true
  }
  return days
}

/** Local midnight of the Monday starting `d`'s week. */
export function mondayOf(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  return x
}

export interface WeekVolume {
  /** The week's Monday, local midnight. */
  start: Date
  /** Sum of reps × kg over the week's sets. */
  volumeKg: number
  sets: number
  sessions: number
}

/** The last `weeks` weeks (Monday first), oldest first, this week last, empty weeks included. */
export function weeklyVolume(logs: SessionLog[], weeks = 8, now = new Date()): WeekVolume[] {
  const out: WeekVolume[] = []
  const first = mondayOf(now)
  first.setDate(first.getDate() - 7 * (weeks - 1))
  for (let i = 0; i < weeks; i++) {
    const start = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 7 * i)
    out.push({ start, volumeKg: 0, sets: 0, sessions: 0 })
  }
  const index = new Map(out.map((w, i) => [w.start.getTime(), i]))
  for (const l of logs) {
    const i = index.get(mondayOf(new Date(l.startedAt * 1000)).getTime())
    if (i === undefined) continue
    const w = out[i]!
    w.sessions++
    for (const s of l.entries.flatMap((e) => e.sets)) {
      if (s.skipped) continue
      w.sets++
      w.volumeKg += (s.reps ?? 0) * (s.weightKg ?? 0)
    }
  }
  for (const w of out) w.volumeKg = Math.round(w.volumeKg)
  return out
}
