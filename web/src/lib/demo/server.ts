/**
 * The demo's fake backend: answers `lib/api` calls in the browser, as the real API would (api/src/routes),
 * from data kept in sessionStorage. Loaded only in demo mode (a chunk of its own, see `lib/demo`).
 *
 * It mirrors the server's behaviour the app relies on (ids and timestamps, built-in exercises with the
 * user's edits on top, in-use guards, the rotation moving on, a repeated session → 409), not every input
 * check: the app's forms check those first. Accounts, passwords and rest alerts are off in the demo.
 */
import { isAnimationSpec } from '@/animations/validate'
import { ApiError } from '../api'
import { DEMO_STATE_KEY, DEMO_USER, endDemo, isEmptyDemo } from '../demo'
import type { BlockItem, Exercise, PlateInventory, Rotation, Rotations, SessionLog, Tracking, Workout } from '../types'
import { catalog, seedRotations, seedWorkouts } from './catalog'
import { DEMO_INVENTORY, generateHistory } from './history'

export interface DemoState {
  v: 1
  workouts: Workout[]
  rotations: Rotations
  /** Built-in exercises the visitor changed: the changed fields (as the server's `EXO#` items). */
  edits: Record<string, { fields: Partial<Exercise>; updatedAt: number }>
  /** The visitor's own exercises. */
  own: Exercise[]
  /** Newest first. */
  logs: SessionLog[]
  inventory: PlateInventory
  prefs: { theme?: string; accent?: string; weeklyGoal?: number }
}

const MAX_ROTATIONS = 10
const EDITABLE = ['name', 'description', 'cues', 'muscles', 'tracking', 'perSide', 'equipment', 'animation', 'status'] as const

const now = () => Math.floor(Date.now() / 1000)
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))

/** JSON equality, key order aside. */
function same(a: unknown, b: unknown): boolean {
  const canon = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, canon(x)])) : v
  return JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null))
}

function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(6))
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
}

/**
 * A fresh demo: the built-in program, about eight weeks of generated history, the rotation moved on to match.
 * `empty`: no history, as a new account starts.
 */
export function freshState(at = Date.now(), empty = false): DemoState {
  const workouts = seedWorkouts(Math.floor(at / 1000) - 60 * 86400)
  const rotations = seedRotations()
  if (empty) return { v: 1, workouts, rotations, edits: {}, own: [], logs: [], inventory: clone(DEMO_INVENTORY), prefs: {} }
  const { logs, pointer } = generateHistory({ workouts, exercises: catalog(), rotation: rotations.rotations[0]!, inventory: DEMO_INVENTORY, now: at })
  rotations.rotations[0]!.pointer = pointer
  return { v: 1, workouts, rotations, edits: {}, own: [], logs, inventory: clone(DEMO_INVENTORY), prefs: {} }
}

let state: DemoState | null = null

function load(): DemoState {
  if (state) return state
  try {
    const saved = JSON.parse(sessionStorage.getItem(DEMO_STATE_KEY) ?? 'null')
    if (saved?.v === 1) return (state = saved as DemoState)
  } catch {
    // unreadable: start over
  }
  state = freshState(Date.now(), isEmptyDemo())
  save()
  return state
}

function save() {
  try {
    sessionStorage.setItem(DEMO_STATE_KEY, JSON.stringify(state))
  } catch {
    // storage full or off: the demo still runs, it just won't survive a reload
  }
}

/** For tests: forget the in-memory copy (the next call reads sessionStorage again). */
export function resetDemoServer() {
  state = null
}

const notFound = () => new ApiError(404, 'not_found', 'not found')
const badRequest = (m: string) => new ApiError(400, 'bad_request', m)
const inUse = (m: string) => new ApiError(409, 'in_use', m)
const forbidden = () => new ApiError(403, 'forbidden', 'not in the demo')
const stale = () => new ApiError(409, 'stale', 'changed on another device since you opened it')
/** As the API: a save that says its version (`updatedAt`) must be from the stored one. */
function checkBase(b: { updatedAt?: unknown } | undefined, read: number) {
  const base = b?.updatedAt
  if (base === undefined || base === null) return
  if (!Number.isInteger(base)) throw badRequest('updatedAt must be a whole number')
  if (base !== read) throw stale()
}
/** As the API (`model.rs`): the library's caps, so it always fits one response. */
const MAX_OWN_EXERCISES = 200
const MAX_WORKOUTS = 60
const LIBRARY_BUDGET = 4 * 1024 * 1024
const MAX_LOG_SETS = 600
const MAX_LOG_BYTES = 256 * 1024
const utf8 = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length
/** As the API: the JSON, its quotes and backslashes once more (the Lambda response escapes them again). */
const bytes = (v: unknown) => {
  const json = JSON.stringify(v)
  return utf8(v) + (json.match(/["\\]/g)?.length ?? 0)
}
function withinBudget(s: DemoState, saving: { exercise?: Exercise; workout?: Workout; replacing?: string }) {
  const ex = exercises(s)
  if (!saving.replacing && saving.exercise && ex.filter((e) => !e.builtIn).length >= MAX_OWN_EXERCISES) {
    throw badRequest(`at most ${MAX_OWN_EXERCISES} exercises of your own`)
  }
  if (!saving.replacing && saving.workout && s.workouts.length >= MAX_WORKOUTS) throw badRequest(`at most ${MAX_WORKOUTS} workouts`)
  const skip = (kind: 'exercise' | 'workout', id: string) => saving[kind] !== undefined && saving.replacing === id
  const others =
    ex.filter((e) => !skip('exercise', e.id)).reduce((n, e) => n + bytes(e), 0) +
    s.workouts.filter((w) => !skip('workout', w.id)).reduce((n, w) => n + bytes(w), 0)
  const replaced = [...ex.filter((e) => skip('exercise', e.id)), ...s.workouts.filter((w) => skip('workout', w.id))].reduce((n, x) => n + bytes(x), 0)
  const add = bytes(saving.exercise ?? saving.workout)
  // over it (two tabs at once): a save that doesn't grow it still goes
  if (others + add > LIBRARY_BUDGET && (!replaced || add > replaced)) throw badRequest("your library is full: remove an exercise's custom animation, or an exercise or workout")
}
/** The version after `read`: now, but always past it. */
const nextVersion = (read: number) => Math.max(now(), read + 1)
function must<T>(v: T | undefined): T {
  if (v === undefined) throw notFound()
  return v
}

// ── Library ───────────────────────────────────────────────────────────────

function withEdits(base: Exercise, s: DemoState): Exercise {
  const e = s.edits[base.id]
  if (!e) return clone(base)
  return { ...clone(base), ...clone(e.fields), builtIn: true, edited: true, updatedAt: e.updatedAt }
}

function exercises(s: DemoState): Exercise[] {
  const builtIns = new Set(catalog().map((e) => e.id))
  return [...catalog().map((b) => withEdits(b, s)), ...s.own.filter((e) => !builtIns.has(e.id)).map(clone)].sort((a, b) =>
    a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0,
  )
}

const builtIn = (id: string) => catalog().find((e) => e.id === id)
const exerciseOf = (s: DemoState, id: string) => {
  const b = builtIn(id)
  return b ? withEdits(b, s) : s.own.find((e) => e.id === id)
}
const usesExercise = (w: Workout, id: string) => w.blocks.some((b) => b.items.some((i) => i.exerciseId === id))
const sortWorkouts = (ws: Workout[]) => ws.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

/** The server's `BlockItem::validate`, for the part that depends on the exercise's tracking. */
function fits(i: BlockItem, tracking: Tracking): boolean {
  const reps = i.repMin !== undefined || i.repMax !== undefined || !!i.toFailure
  if (tracking === 'time') return !reps && i.durationSec !== undefined
  if (i.durationSec !== undefined) return !reps
  return i.toFailure ? i.repMin === undefined && i.repMax === undefined : i.repMin !== undefined && (i.repMax === undefined || i.repMax >= i.repMin)
}

function checkTargets(s: DemoState, id: string, tracking: Tracking) {
  for (const w of s.workouts)
    for (const i of w.blocks.flatMap((b) => b.items))
      if (i.exerciseId === id && !fits(i, tracking)) throw badRequest(`used in “${w.name}” with an incompatible target`)
}

/** What the server keeps of an exercise body (server-owned fields dropped, defaults filled in). */
function exerciseBody(input: Partial<Exercise>): Exercise {
  if (!input.name?.trim() || !input.muscles?.main?.length || !input.tracking || !input.equipment) throw badRequest('missing fields')
  if (input.animation != null && (new TextEncoder().encode(JSON.stringify(input.animation)).length > 64 * 1024 || !isAnimationSpec(input.animation))) {
    throw badRequest("animation isn't a spec the app can draw (see AnimationSpec in web/src/lib/rig.ts)")
  }
  return {
    id: '',
    name: input.name,
    description: input.description ?? '',
    cues: input.cues ?? [],
    muscles: { main: input.muscles.main, helps: input.muscles.helps ?? [] },
    tracking: input.tracking,
    perSide: !!input.perSide,
    equipment: input.equipment,
    animation: input.animation ?? null,
    status: input.status ?? 'active',
    createdAt: 0,
    updatedAt: 0,
  }
}

function workoutBody(s: DemoState, input: Partial<Workout>): Omit<Workout, 'id' | 'createdAt' | 'updatedAt'> {
  if (!input.name?.trim() || !input.key?.trim() || !Array.isArray(input.blocks) || !input.blocks.length) throw badRequest('missing fields')
  const tracking = new Map(exercises(s).map((e) => [e.id, e.tracking]))
  for (const i of input.blocks.flatMap((b) => b.items)) {
    const t = tracking.get(i.exerciseId)
    if (!t) throw badRequest(`unknown exercise '${i.exerciseId}'`)
    if (!fits(i, t)) throw badRequest('a target does not fit its exercise')
  }
  for (const a of input.addons ?? []) if (!s.workouts.some((w) => w.id === a)) throw badRequest(`unknown addon workout '${a}'`)
  return { key: input.key, name: input.name, focus: input.focus ?? '', notes: input.notes ?? '', blocks: input.blocks, addons: input.addons ?? [], status: input.status ?? 'active' }
}

function putRotation(s: DemoState, id: string, input: Partial<Rotation> & { active?: boolean }): Rotations {
  const order = input.order ?? []
  if (!input.name?.trim() || !order.length || !order.every((w) => s.workouts.some((x) => x.id === w))) throw badRequest('a rotation needs a name and known workouts')
  const pointer = input.pointer ?? 0
  if (pointer < 0 || pointer >= order.length) throw badRequest('pointer is out of range')
  const set = s.rotations
  const existing = set.rotations.findIndex((r) => r.id === id)
  if (existing < 0 && set.rotations.length >= MAX_ROTATIONS) throw badRequest(`at most ${MAX_ROTATIONS} rotations`)
  const r: Rotation = { id, name: input.name, order, pointer }
  if (input.active || !set.rotations.some((x) => x.id === set.active)) set.active = id
  if (existing >= 0) set.rotations[existing] = r
  else set.rotations.push(r)
  return set
}

// ── Router ────────────────────────────────────────────────────────────────

type Handler = (s: DemoState, m: RegExpMatchArray, body: any, query: URLSearchParams) => unknown // eslint-disable-line @typescript-eslint/no-explicit-any
const routes: [string, RegExp, Handler][] = []
const on = (method: string, path: string, h: Handler) => routes.push([method, new RegExp(`^${path.replace(/:(\w+)/g, '([^/]+)')}$`), h])
/** Changes the demo's data: saved after. */
const mutating = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

on('GET', '/auth/me', () => ({ username: DEMO_USER, mustChangePassword: false }))
on('POST', '/auth/login', () => ({ username: DEMO_USER, mustChangePassword: false }))
// leaving the demo is its sign-out (`stores/auth` ends it too)
on('POST', '/auth/logout', () => {
  endDemo()
  state = null
  return undefined
})
on('POST', '/auth/password', () => {
  throw forbidden()
})
on('GET', '/preferences', (s) => s.prefs)
// like the API: the look (both together), the goal (1–7), or both; what's left out is kept
on('PUT', '/preferences', (s, _, b) => {
  const goal = b?.weeklyGoal
  if (!!b?.theme !== !!b?.accent || (!b?.theme && goal === undefined)) throw badRequest('nothing to save')
  if (goal !== undefined && !(Number.isInteger(goal) && goal >= 1 && goal <= 7)) throw badRequest('weeklyGoal must be 1 to 7')
  s.prefs = { ...s.prefs, ...(b.theme ? { theme: b.theme, accent: b.accent } : {}), ...(goal !== undefined ? { weeklyGoal: goal } : {}) }
  return s.prefs
})

// rest alerts are off in the demo: no key, nothing stored
on('GET', '/push', () => ({ publicKey: null }))
on('PUT', '/push/subscription', () => undefined)
on('POST', '/push/unsubscribe', () => undefined)
on('PUT', '/push/alarm', () => undefined)
on('DELETE', '/push/alarm', () => undefined)

on('GET', '/library', (s) => {
  const active = s.rotations.rotations.find((r) => r.id === s.rotations.active)
  return { exercises: exercises(s), workouts: s.workouts, rotations: s.rotations, rotation: { order: active?.order ?? [], pointer: active?.pointer ?? 0 } }
})
on('GET', '/exercises', (s) => exercises(s))
on('GET', '/exercises/:id', (s, [, id]) => must(exerciseOf(s, id!)))
on('POST', '/exercises', (s, _, b) => {
  const e = exerciseBody(b)
  const t = now()
  Object.assign(e, { id: newId(), createdAt: t, updatedAt: t })
  withinBudget(s, { exercise: e })
  s.own.push(e)
  return e
})
on('PUT', '/exercises/:id', (s, [, id], b) => {
  const old = exerciseOf(s, id!)
  if (!old) throw notFound()
  checkBase(b, old.updatedAt)
  const e = { ...exerciseBody(b), id: id! }
  if (old.tracking !== e.tracking) checkTargets(s, id!, e.tracking)
  withinBudget(s, { exercise: e, replacing: id! })
  const base = builtIn(id!)
  if (base) {
    const fields = Object.fromEntries(EDITABLE.filter((k) => !same(base[k], e[k])).map((k) => [k, e[k]])) as Partial<Exercise>
    if (!Object.keys(fields).length) {
      delete s.edits[id!]
      return clone(base)
    }
    s.edits[id!] = { fields, updatedAt: nextVersion(Math.max(s.edits[id!]?.updatedAt ?? 0, base.updatedAt)) }
    return withEdits(base, s)
  }
  Object.assign(e, { createdAt: old.createdAt, updatedAt: nextVersion(old.updatedAt) })
  s.own = s.own.map((x) => (x.id === id ? e : x))
  return e
})
on('DELETE', '/exercises/:id', (s, [, id]) => {
  if (builtIn(id!)) throw inUse("built-in exercises can't be deleted")
  if (!s.own.some((e) => e.id === id)) throw notFound()
  const users = s.workouts.filter((w) => usesExercise(w, id!)).map((w) => w.name)
  if (users.length) throw inUse(`used in ${users.join(', ')}`)
  s.own = s.own.filter((e) => e.id !== id)
  return undefined
})
on('DELETE', '/exercises/:id/edits', (s, [, id]) => {
  const base = builtIn(id!)
  if (!base) throw notFound()
  checkTargets(s, id!, base.tracking)
  delete s.edits[id!]
  return clone(base)
})

on('GET', '/workouts', (s) => s.workouts)
on('GET', '/workouts/:id', (s, [, id]) => must(s.workouts.find((w) => w.id === id)))
on('POST', '/workouts', (s, _, b) => {
  const t = now()
  const w: Workout = { id: newId(), ...workoutBody(s, b), createdAt: t, updatedAt: t }
  withinBudget(s, { workout: w })
  s.workouts = sortWorkouts([...s.workouts, w])
  return w
})
on('PUT', '/workouts/:id', (s, [, id], b) => {
  const old = s.workouts.find((w) => w.id === id)
  if (!old) throw notFound()
  checkBase(b, old.updatedAt)
  const w: Workout = { id: id!, ...workoutBody(s, b), createdAt: old.createdAt, updatedAt: nextVersion(old.updatedAt) }
  withinBudget(s, { workout: w, replacing: id! })
  s.workouts = sortWorkouts(s.workouts.map((x) => (x.id === id ? w : x)))
  return w
})
on('DELETE', '/workouts/:id', (s, [, id]) => {
  if (!s.workouts.some((w) => w.id === id)) throw notFound()
  const r = s.rotations.rotations.find((r) => r.order.includes(id!))
  if (r) throw inUse(`remove it from the rotation "${r.name}" first`)
  const parents = s.workouts.filter((w) => w.addons.includes(id!)).map((w) => w.name)
  if (parents.length) throw inUse(`added after ${parents.join(', ')}`)
  s.workouts = s.workouts.filter((w) => w.id !== id)
  return undefined
})

on('GET', '/rotations', (s) => s.rotations)
on('PUT', '/rotations/:id', (s, [, id], b) => putRotation(s, id!, b))
on('DELETE', '/rotations/:id', (s, [, id]) => {
  const set = s.rotations
  if (!set.rotations.some((r) => r.id === id)) throw notFound()
  if (set.rotations.length < 2) throw inUse("the last rotation can't be deleted")
  set.rotations = set.rotations.filter((r) => r.id !== id)
  if (set.active === id) set.active = set.rotations[0]!.id
  return set
})
on('POST', '/rotations/:id/activate', (s, [, id]) => {
  if (!s.rotations.rotations.some((r) => r.id === id)) throw notFound()
  s.rotations.active = id!
  return s.rotations
})

on('GET', '/logs', (s, _, __, q) => s.logs.slice(0, Math.min(Math.max(q.has('limit') ? Number(q.get('limit')) || 1 : 100, 1), 500)))
on('POST', '/logs', (s, _, b: SessionLog, q) => {
  // a workout deleted during the session: the log keeps the name it was started under
  const named = (k: unknown, n: unknown) => typeof k === 'string' && typeof n === 'string' && k.trim().length >= 1 && k.length <= 3 && n.trim().length >= 1 && n.length <= 80
  const w = s.workouts.find((x) => x.id === b.workoutId) ?? (named(b.workoutKey, b.workoutName) ? { id: b.workoutId, key: b.workoutKey, name: b.workoutName } : null)
  if (!w) throw badRequest('unknown workout')
  if (!Array.isArray(b.entries) || !b.entries.length) throw badRequest('a log has 1 to 64 entries')
  for (const e of b.entries) if (!exerciseOf(s, e.exerciseId)) throw badRequest(`unknown exercise '${e.exerciseId}'`)
  if (b.entries.reduce((n, e) => n + (Array.isArray(e.sets) ? e.sets.length : 0), 0) > MAX_LOG_SETS) throw badRequest(`a log has at most ${MAX_LOG_SETS} sets`)
  if (utf8(b) > MAX_LOG_BYTES) throw badRequest('this log is too large')
  const id = String(b.startedAt).padStart(12, '0')
  // (the server moves the rotation on at a retry if the first attempt didn't: here both are one step)
  if (s.logs.some((l) => l.id === id)) throw new ApiError(409, 'conflict', 'already exists')
  const log: SessionLog = { id, workoutId: w.id, workoutKey: w.key, workoutName: w.name, startedAt: b.startedAt, endedAt: b.endedAt, entries: b.entries }
  s.logs = [...s.logs, log].sort((x, y) => y.startedAt - x.startedAt)
  const r = s.rotations.rotations.find((x) => x.id === s.rotations.active)
  if (q.get('advance') === 'true' && r && r.order[r.pointer] === w.id) r.pointer = (r.pointer + 1) % r.order.length
  return { log, rotations: s.rotations, rotation: r ? { order: r.order, pointer: r.pointer } : null }
})
on('DELETE', '/logs/:id', (s, [, id]) => {
  if (!s.logs.some((l) => l.id === id)) throw notFound()
  s.logs = s.logs.filter((l) => l.id !== id)
  return undefined
})
on('GET', '/equipment', (s) => ({ ...s.inventory, updatedAt: s.inventory.updatedAt ?? 0 })) // never saved: version 0
on('PUT', '/equipment', (s, _, b: PlateInventory) => {
  if (!(b.dumbbells >= 1 && b.dumbbells <= 4)) throw badRequest('1 to 4 dumbbells')
  const read = s.inventory.updatedAt ?? 0
  checkBase(b, read)
  s.inventory = { ...b, plates: [...b.plates].sort((x, y) => y.kg - x.kg), fixed: b.fixed ?? [], updatedAt: nextVersion(read) }
  return s.inventory
})

// accounts: not in the demo
for (const m of ['GET', 'POST', 'PATCH', 'DELETE'])
  on(m, '/admin/.*', () => {
    throw forbidden()
  })

/** Answers one API call (`path` under /api, with its query) as the server would, or throws its ApiError. */
export async function handle<T>(method: string, path: string, body?: unknown): Promise<T> {
  const [p = '', qs = ''] = path.split('?')
  const s = load()
  for (const [m, re, h] of routes) {
    const match = m === method ? p.match(re) : null
    if (!match) continue
    // a copy, as over the wire: the app can't change the demo's data by holding on to what it got
    const out = h(s, match.map((x) => (x === undefined ? x : decodeURIComponent(x))) as RegExpMatchArray, clone(body), new URLSearchParams(qs))
    if (mutating.has(method) && state) save()
    return clone(out) as T
  }
  throw notFound()
}
