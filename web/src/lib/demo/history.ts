/**
 * The demo's history: about eight weeks of plausible training, so Today, History, records and progress
 * charts have something to show. Four days a week (Mon, Tue, Thu, Sat, now and then one missed), following
 * the rotation, the forearm finisher after some upper-body days, and the full-body circuit now and then.
 *
 * Sets progress the way a lifter's do ("double progression"): reps climb through the target range, and
 * once every round reaches the top the weight goes up one step and reps start over. Later rounds are now
 * and then a rep short. Weights are ones the demo's dumbbells can actually make (`lib/plates`). Seeded: the same history
 * every time, dated back from `now`. Demo chunk only.
 */
import { buildEntries, buildSteps } from '../session'
import { dumbbellsUsed, loadOptions, nearestLoad, type Load } from '../plates'
import type { Exercise, LoggedSet, PlateInventory, Rotation, SessionLog, Workout } from '../types'

/** The demo's equipment: two modular dumbbells with plates for 1 kg steps (pairs up to 18 kg, one up to 34). */
export const DEMO_INVENTORY: PlateInventory = {
  handleKg: 1.6,
  collarsKg: 0.4,
  dumbbells: 2,
  plates: [{ kg: 2.5, count: 8 }, { kg: 1.25, count: 8 }, { kg: 0.5, count: 4 }],
  fixed: [],
}

export const HISTORY_WEEKS = 8
/** Training days, as days after Monday. */
const DAYS = [0, 1, 3, 5]

/** Where each lift starts, kg per dumbbell (snapped to what the plates make). */
const START_KG: Record<string, number> = {
  'goblet-squat': 14, 'bulgarian-split-squat': 7, 'romanian-deadlift': 10, 'single-leg-calf-raise': 8,
  'floor-press': 8, 'seated-overhead-press': 6, 'standing-overhead-press': 6, 'lateral-raise': 3,
  'overhead-triceps-extension': 9, 'one-arm-row': 12, 'bent-over-row': 8, 'rear-delt-fly': 3, 'biceps-curl': 6,
  'hammer-curl': 6, 'reverse-lunge': 6, 'wrist-curl': 6, 'reverse-wrist-curl': 3, 'wrist-rotation': 3,
  'hammer-tilt': 3, 'farmer-hold': 14,
}
const DEFAULT_KG = 6

/** mulberry32: a small seeded generator, so the demo is the same every time. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Lift {
  load: number
  /** Reps to aim for next time (round 1). */
  reps: number
  /** Last time, every round reached the top of the range. */
  topped: boolean
}

export interface HistoryInput {
  workouts: Workout[]
  exercises: Exercise[]
  rotation: Rotation
  inventory: PlateInventory
  /** Epoch ms. */
  now: number
  seed?: number
}

/** The logs (newest first) and where the rotation stands after them. */
export function generateHistory({ workouts, exercises, rotation, inventory, now, seed = 7 }: HistoryInput): { logs: SessionLog[]; pointer: number } {
  const rand = rng(seed)
  const pick = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const workout = new Map(workouts.map((w) => [w.id, w]))
  const options = new Map<string, Load[]>()
  const loadsFor = (ex: Exercise) => {
    let o = options.get(ex.id)
    if (!o) options.set(ex.id, (o = loadOptions(inventory, dumbbellsUsed(ex))))
    return o
  }
  const lifts = new Map<string, Lift>()
  const toFailure = new Map<string, number>()

  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const monday = new Date(today)
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) - 7 * HISTORY_WEEKS)

  const logs: SessionLog[] = []
  let pointer = rotation.pointer

  /** One session of `w` starting at `startedAt` (epoch s): its log, and the lifts moved on. */
  function session(w: Workout, startedAt: number): SessionLog {
    const steps = buildSteps(w)
    const done: Record<number, LoggedSet> = {}
    let clock = 0
    /** Per exercise in this session: every round reached the top. */
    const toppedNow = new Map<string, boolean>()
    steps.forEach((step, i) => {
      const ex = byId.get(step.exerciseId)
      if (!ex) return
      const t = step.target
      const r = step.round
      if (rand() < 0.02 && ex.equipment !== 'bike') {
        done[i] = { round: r, skipped: true }
        return
      }
      const set: LoggedSet = { round: r, difficulty: Math.min(5, pick(2, 3) + (r >= 3 ? 1 : 0)) }
      if (ex.tracking === 'time' || t.durationSec !== undefined) {
        const target = t.durationSec ?? 30
        // holds creep past the target as weeks go by; set times (bike, circuits) are what they are
        set.durationSec = ex.tracking === 'time' && ex.equipment === 'bodyweight' ? target + 5 * Math.floor(logs.length / 8) + pick(-5, 5) : target
      } else if (t.toFailure) {
        const base = toFailure.get(ex.id) ?? (ex.equipment === 'gripper' ? 10 : 12)
        set.reps = Math.max(3, Math.round(base) - 2 * (r - 1) + pick(-1, 1))
        if (r === 1) toFailure.set(ex.id, base + 0.35)
      } else {
        const lo = t.repMin ?? 10
        const hi = t.repMax ?? lo + 5
        const lift = lifts.get(ex.id) ?? { load: -1, reps: lo, topped: false }
        // later rounds now and then a rep short
        const tired = r > 1 && rand() < 0.35 ? 1 : 0
        set.reps = Math.max(1, Math.min(hi, lift.reps - tired))
        // the top of the range: the first round there, the others within a rep
        toppedNow.set(ex.id, (toppedNow.get(ex.id) ?? true) && set.reps >= (r === 1 ? hi : hi - 1))
        if (lift.topped) set.difficulty = Math.min(5, (set.difficulty ?? 3) + 1)
        lifts.set(ex.id, lift)
      }
      if (ex.equipment === 'dumbbell') {
        const opts = loadsFor(ex)
        const lift = lifts.get(ex.id) ?? { load: -1, reps: t.repMin ?? 10, topped: false }
        if (lift.load < 0) lift.load = Math.max(0, opts.indexOf(nearestLoad(opts, START_KG[ex.id] ?? DEFAULT_KG)!))
        lifts.set(ex.id, lift)
        const l = opts[Math.min(lift.load, opts.length - 1)]
        if (l) {
          set.weightKg = l.kg
          if (l.platesPerSide.length) set.platesPerSide = [...l.platesPerSide]
          if (l.fixed) set.fixed = true
        }
      }
      done[i] = set
      clock += (set.durationSec ?? (set.reps ?? 10) * 4) + step.restAfter + 15
    })
    // next time: the weight goes up once every round topped the range, else one more rep (most days)
    for (const [id, topped] of toppedNow) {
      const lift = lifts.get(id)!
      const item = w.blocks.flatMap((b) => b.items).find((i) => i.exerciseId === id)!
      const lo = item.repMin ?? 10
      const hi = item.repMax ?? lo + 5
      const opts = byId.get(id)?.equipment === 'dumbbell' ? loadsFor(byId.get(id)!) : []
      if (topped && lift.load + 1 < opts.length) Object.assign(lift, { load: nextLoad(opts, lift.load), reps: lo, topped: true })
      else Object.assign(lift, { reps: Math.min(hi, lift.reps + (rand() < 0.8 ? 1 : 0)), topped: false })
    }
    return {
      id: String(startedAt).padStart(12, '0'),
      workoutId: w.id,
      workoutKey: w.key,
      workoutName: w.name,
      startedAt,
      endedAt: startedAt + clock + pick(0, 120),
      entries: buildEntries(steps, done),
    }
  }

  const circuit = workouts.find((w) => w.id === 'd' && !rotation.order.includes(w.id))
  const finisher = workout.get('forearm')
  for (let week = 0; week <= HISTORY_WEEKS; week++) {
    for (const d of DAYS) {
      const day = new Date(monday)
      day.setDate(monday.getDate() + week * 7 + d)
      if (day >= today) continue
      if (rand() < 0.1) continue // a missed day
      day.setHours(17, 30 + pick(-45, 90), pick(0, 59))
      const startedAt = Math.floor(day.getTime() / 1000)
      // now and then a Saturday circuit, outside the rotation
      if (circuit && d === 5 && week % 3 === 1) {
        logs.push(session(circuit, startedAt))
        continue
      }
      const w = workout.get(rotation.order[pointer]!)
      if (!w) continue
      const log = session(w, startedAt)
      logs.push(log)
      pointer = (pointer + 1) % rotation.order.length
      if (finisher && w.addons.includes(finisher.id) && rand() < 0.5) logs.push(session(finisher, log.endedAt + 120))
    }
  }
  return { logs: logs.sort((a, b) => b.startedAt - a.startedAt), pointer }
}

/** The next weight up: at least 1 kg heavier when the plates allow (a 0.5 kg step is lost in the noise). */
function nextLoad(opts: Load[], i: number): number {
  const from = opts[i]!.kg
  const j = opts.findIndex((o) => o.kg >= from + 1 - 1e-9)
  return j < 0 ? Math.min(i + 1, opts.length - 1) : j
}
