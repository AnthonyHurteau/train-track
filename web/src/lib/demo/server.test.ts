import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '../api'
import { DEMO_KEY, DEMO_STATE_KEY } from '../demo'
import type { Exercise, Library, Rotations, SessionLog, Workout } from '../types'
import { catalog } from './catalog'
import { freshState, handle, resetDemoServer } from './server'
import { FRENCH } from './seed-fr'

const call = <T = unknown>(method: string, path: string, body?: unknown) => handle<T>(method, path, body)
/** `reason` + `vars`: as the API's `Msg` (what the web words in the app's language). */
async function fails(p: Promise<unknown>, status: number, code?: string, reason?: string, vars?: Record<string, unknown>) {
  const e = await p.then(() => null, (e: unknown) => e)
  expect(e).toBeInstanceOf(ApiError)
  expect((e as ApiError).status).toBe(status)
  if (code) expect((e as ApiError).code).toBe(code)
  if (reason) expect((e as ApiError).reason).toBe(reason)
  if (vars) expect((e as ApiError).vars).toEqual(vars)
}

beforeEach(() => {
  sessionStorage.clear()
  sessionStorage.setItem(DEMO_KEY, '1')
  resetDemoServer()
})

describe('demo backend', () => {
  it('signs in as the demo account, with the built-in program and history', async () => {
    expect(await call('GET', '/auth/me')).toEqual({ username: 'Demo', mustChangePassword: false })
    const lib = await call<Library>('GET', '/library')
    expect(lib.exercises).toHaveLength(catalog().length)
    expect(lib.exercises.every((e) => e.builtIn && !e.edited)).toBe(true)
    expect(lib.workouts.map((w) => w.key)).toEqual(['A', 'B', 'C', 'D', 'F'])
    expect(lib.rotations.active).toBe('main')
    const logs = await call<SessionLog[]>('GET', '/logs?limit=200')
    expect(logs.length).toBeGreaterThan(20)
    expect(logs.map((l) => l.startedAt)).toEqual([...logs.map((l) => l.startedAt)].sort((a, b) => b - a))
    expect((await call<SessionLog[]>('GET', '/logs?limit=3')).length).toBe(3)
    expect((await call<SessionLog[]>('GET', '/logs?limit=0')).length).toBe(1) // as the server: at least 1
  })

  it('keeps its data in sessionStorage: a reload carries on where it was', async () => {
    await call('PUT', '/equipment', { handleKg: 2, collarsKg: 0, dumbbells: 1, plates: [{ kg: 1, count: 2 }, { kg: 5, count: 2 }] })
    resetDemoServer() // a page reload: the in-memory copy is gone
    expect(await call('GET', '/equipment')).toMatchObject({ dumbbells: 1, plates: [{ kg: 5, count: 2 }, { kg: 1, count: 2 }] })
  })

  it('answers with copies: holding on to a response never changes the demo', async () => {
    const lib = await call<Library>('GET', '/library')
    lib.workouts[0]!.name = 'Changed in the page'
    expect((await call<Library>('GET', '/library')).workouts[0]!.name).not.toBe('Changed in the page')
  })

  it("serves a built-in's French, except for the fields the user changed (as the API)", async () => {
    const base = (await call<Exercise>('GET', '/exercises/goblet-squat'))!
    expect(base.fr).toMatchObject({ name: 'Squat gobelet' })
    expect(base.fr!.description).toBeTruthy()
    expect(base.fr!.cues).toHaveLength(base.cues.length)
    const { id, createdAt, updatedAt, builtIn, edited, fr, ...input } = base
    void [id, createdAt, updatedAt, builtIn, edited, fr]
    const e = await call<Exercise>('PUT', '/exercises/goblet-squat', { ...input, name: 'Mon squat' })
    expect(e.fr).toEqual({ description: base.fr!.description, cues: base.fr!.cues })
    expect((await call<Library>('GET', '/library')).exercises.find((x) => x.id === 'goblet-squat')!.fr).toEqual(e.fr)
    const all = await call<Exercise>('PUT', '/exercises/goblet-squat', { ...input, name: 'Mon squat', description: 'À moi.', cues: ['À moi'] })
    expect(all.fr).toBeUndefined()
    expect((await call<Exercise>('DELETE', '/exercises/goblet-squat/edits')).fr).toEqual(base.fr)
    // own exercises: none, even when one is sent
    const own = await call<Exercise>('POST', '/exercises', { ...input, name: 'Mine', fr: { name: 'À moi' } })
    expect(own.fr).toBeUndefined()
  })

  it('a built-in keeps only the changed fields; reset brings the catalog back', async () => {
    const base = (await call<Exercise>('GET', '/exercises/goblet-squat'))!
    const { id, createdAt, updatedAt, builtIn, edited, ...input } = base
    void [id, createdAt, updatedAt, builtIn, edited]
    const e = await call<Exercise>('PUT', '/exercises/goblet-squat', { ...input, name: 'My squat' })
    expect(e).toMatchObject({ id: 'goblet-squat', name: 'My squat', builtIn: true, edited: true })
    expect(JSON.parse(sessionStorage.getItem(DEMO_STATE_KEY)!).edits['goblet-squat'].fields).toEqual({ name: 'My squat' })
    // saving the catalog's own values back: no edits left
    expect(await call<Exercise>('PUT', '/exercises/goblet-squat', input)).toMatchObject({ name: base.name })
    expect((await call<Exercise>('GET', '/exercises/goblet-squat')).edited).toBeUndefined()
    await call('PUT', '/exercises/goblet-squat', { ...input, name: 'Again' })
    expect((await call<Exercise>('DELETE', '/exercises/goblet-squat/edits')).name).toBe(base.name)
    // a tracking that no longer fits the workouts' targets is refused
    await fails(call('PUT', '/exercises/goblet-squat', { ...input, tracking: 'time' }), 400)
    await fails(call('DELETE', '/exercises/goblet-squat'), 409, 'in_use')
  })

  it('own exercises and workouts: created, guarded while in use, deleted', async () => {
    const ex = await call<Exercise>('POST', '/exercises', {
      name: 'Wall sit', description: '', cues: [], muscles: { main: ['quads'], helps: [] }, tracking: 'time', perSide: false, equipment: 'bodyweight', animation: null, status: 'active',
    })
    expect(ex.id).toMatch(/^[0-9a-f]{12}$/)
    expect(ex.createdAt).toBeGreaterThan(0)
    const body = { key: 'E', name: 'Extra', focus: '', notes: '', addons: [], status: 'active', blocks: [{ kind: 'main', rounds: 2, restSec: 60, items: [{ exerciseId: ex.id, durationSec: 45 }] }] }
    await fails(call('POST', '/workouts', { ...body, blocks: [{ kind: 'main', rounds: 2, restSec: 60, items: [{ exerciseId: ex.id, repMin: 8 }] }] }), 400)
    for (const item of [{ toFailure: true, repMax: 10 }, { repMin: 12, repMax: 8 }, { repMax: 8 }])
      await fails(call('POST', '/workouts', { ...body, blocks: [{ kind: 'main', rounds: 2, restSec: 60, items: [{ exerciseId: 'push-up', ...item }] }] }), 400)
    const w = await call<Workout>('POST', '/workouts', body)
    await fails(call('DELETE', `/exercises/${ex.id}`), 409, 'in_use', 'used_in', { workouts: ['Extra'] })
    // in a rotation: the workout can't go
    await call('PUT', '/rotations/extra', { name: 'Extra', order: [w.id] })
    await fails(call('DELETE', `/workouts/${w.id}`), 409, 'in_use', 'in_rotation', { rotation: 'Extra' })
    await call('DELETE', '/rotations/extra')
    await call('DELETE', `/workouts/${w.id}`)
    await call('DELETE', `/exercises/${ex.id}`)
    await fails(call('GET', `/workouts/${w.id}`), 404)
    // a session that ran while it was deleted (another device) still saves, as the API
    const at = Math.floor(Date.now() / 1000) - 600
    const log = await call<{ log: SessionLog }>('POST', '/logs', { workoutId: 'a', startedAt: at, endedAt: at + 300, entries: [{ exerciseId: ex.id, block: 1, sets: [{ round: 1, durationSec: 45 }] }] })
    expect(log.log.entries[0]!.exerciseId).toBe(ex.id)
    // an addon in use stays
    await fails(call('DELETE', '/workouts/forearm'), 409, 'in_use')
  })

  it('as the API: what a GET returns can be PUT back, with the defaults it leaves out and nulls', async () => {
    const own = await call<Exercise>('POST', '/exercises', {
      name: 'Wall sit', description: '', cues: [], muscles: { main: ['quads'], helps: [] }, tracking: 'time', perSide: false, equipment: 'bodyweight', animation: null, status: 'active',
    })
    for (const path of [`/exercises/${own.id}`, '/exercises/push-up', '/workouts/a']) {
      for (const extra of [{}, { builtIn: false, edited: false, fr: null }, { builtIn: false, edited: false, fr: null, updatedAt: null }]) {
        const read = await call<Record<string, unknown>>('GET', path)
        await call('PUT', path, { ...read, ...extra })
      }
    }
    // a body the API holds to its own fields: server-set ones only as null
    await call('PUT', '/equipment', { ...(await call<object>('GET', '/equipment')), updatedAt: null, id: null })
    await fails(call('PUT', '/equipment', { ...(await call<object>('GET', '/equipment')), builtIn: false }), 400)
    await call('PUT', '/preferences', { theme: 'dark', accent: 'ocean', id: null })
    await fails(call('PUT', '/preferences', { theme: 'dark', accent: 'ocean', id: 'x' }), 400)
    const pushUp = await call<Exercise>('GET', '/exercises/push-up')
    expect(pushUp.builtIn).toBe(true)
    expect(pushUp.edited).toBeFalsy()
    expect(pushUp.fr?.name).toBeTruthy()
    expect((await call<Exercise>('GET', `/exercises/${own.id}`)).builtIn).toBeFalsy()
    await fails(call('PUT', '/equipment', { ...(await call<object>('GET', '/equipment')), mood: 'great' }), 400)
  })

  it('rotations: put, activate, the last one stays', async () => {
    let set = await call<Rotations>('PUT', '/rotations/short', { name: 'Short', order: ['a', 'c'], active: true })
    expect(set.active).toBe('short')
    set = await call<Rotations>('POST', '/rotations/main/activate')
    expect(set.active).toBe('main')
    set = await call<Rotations>('DELETE', '/rotations/main')
    expect(set).toMatchObject({ active: 'short', rotations: [{ id: 'short' }] })
    await fails(call('DELETE', '/rotations/short'), 409, 'in_use')
    await fails(call('PUT', '/rotations/bad', { name: 'Bad', order: ['nope'] }), 400)
    await fails(call('PUT', '/rotations/bad', { name: 'Bad', order: ['a'], pointer: 1 }), 400)
  })

  it('a finished session is saved, moves the rotation on if it was due, and a retry gets 409', async () => {
    const before = await call<Library>('GET', '/library')
    const r = before.rotations.rotations[0]!
    const due = r.order[r.pointer]!
    const startedAt = Math.floor(Date.now() / 1000) - 600
    const body = { workoutId: due, startedAt, endedAt: startedAt + 500, entries: [{ exerciseId: 'bike', block: 0, sets: [{ round: 1, durationSec: 300 }] }] }
    const res = await call<{ log: SessionLog; rotations: Rotations }>('POST', '/logs?advance=true', body)
    expect(res.log).toMatchObject({ id: String(startedAt).padStart(12, '0'), workoutKey: before.workouts.find((w) => w.id === due)!.key })
    expect(res.rotations.rotations[0]!.pointer).toBe((r.pointer + 1) % r.order.length)
    expect((await call<SessionLog[]>('GET', '/logs'))[0]!.id).toBe(res.log.id)
    await fails(call('POST', '/logs?advance=true', body), 409, 'conflict')
    // another session started the same second: not a retry of this one
    await fails(call('POST', '/logs?advance=true', { ...body, workoutId: r.order.find((w) => w !== due)! }), 409, 'log_exists')
    await call('DELETE', `/logs/${res.log.id}`)
    await fails(call('DELETE', `/logs/${res.log.id}`), 404)
    // not the one due: saved, the rotation stays
    const other = r.order.find((w) => w !== r.order[(r.pointer + 1) % r.order.length])!
    const res2 = await call<{ rotations: Rotations }>('POST', '/logs?advance=true', { ...body, workoutId: other === due ? 'd' : other, startedAt: startedAt + 1 })
    expect(res2.rotations.rotations[0]!.pointer).toBe((r.pointer + 1) % r.order.length)
  })

  it('accounts, passwords and alerts are off; leaving wipes the demo', async () => {
    await fails(call('POST', '/auth/password', { currentPassword: 'a', newPassword: 'b' }), 403)
    await fails(call('GET', '/admin/users'), 403)
    expect(await call('GET', '/push')).toEqual({ publicKey: null })
    await call('PUT', '/preferences', { theme: 'dark', accent: 'ocean' })
    expect(await call('GET', '/preferences')).toEqual({ theme: 'dark', accent: 'ocean' })
    // the goal on its own keeps the look (and the look the goal), as the API
    expect(await call('PUT', '/preferences', { weeklyGoal: 4 })).toEqual({ theme: 'dark', accent: 'ocean', weeklyGoal: 4 })
    await call('PUT', '/preferences', { theme: 'light', accent: 'jade' })
    expect(await call('GET', '/preferences')).toEqual({ theme: 'light', accent: 'jade', weeklyGoal: 4 })
    expect(await call('PUT', '/preferences', { language: 'fr' })).toEqual({ theme: 'light', accent: 'jade', weeklyGoal: 4, language: 'fr' })
    await fails(call('PUT', '/preferences', { language: 'de' }), 400)
    for (const bad of [{ weeklyGoal: 0 }, { weeklyGoal: 8 }, { weeklyGoal: 2.5 }, {}, { accent: 'jade', weeklyGoal: 2 }]) await fails(call('PUT', '/preferences', bad), 400)
    await fails(call('GET', '/nope'), 404)
    await call('POST', '/auth/logout')
    expect(sessionStorage.getItem(DEMO_KEY)).toBeNull()
    expect(sessionStorage.getItem(DEMO_STATE_KEY)).toBeNull()
  })

  it('a fresh demo is the same program every time, its rotation moved on by the history', () => {
    const a = freshState(new Date(2026, 11, 15, 12).getTime())
    const b = freshState(new Date(2026, 11, 15, 12).getTime())
    expect(a.logs).toEqual(b.logs)
    const ran = a.logs.filter((l) => a.rotations.rotations[0]!.order.includes(l.workoutId)).length
    expect(a.rotations.rotations[0]!.pointer).toBe(ran % a.rotations.rotations[0]!.order.length)
  })

  it("a French visitor's demo starts with the program in French (every workout and note has its French)", () => {
    const at = new Date(2026, 11, 15, 12).getTime()
    const en = freshState(at, false, 'en')
    const fr = freshState(at, false, 'fr')
    expect(en.workouts.map((w) => w.id).sort()).toEqual(Object.keys(FRENCH.workouts).sort())
    const notes = new Set(en.workouts.flatMap((w) => w.blocks.flatMap((b) => b.items.map((i) => i.note).filter(Boolean))))
    expect([...notes].filter((n) => !FRENCH.notes[n!])).toEqual([])
    expect(fr.workouts.find((w) => w.id === 'a')).toMatchObject({ key: 'A', name: 'Haut du corps · Poussée' })
    expect(fr.workouts.flatMap((w) => w.blocks.flatMap((b) => b.items.map((i) => i.note)))).not.toContain('Easy')
    expect(fr.rotations.rotations[0]!.name).toBe('Principale')
    // the same history, under the French names
    expect(fr.logs.map((l) => l.startedAt)).toEqual(en.logs.map((l) => l.startedAt))
    expect(fr.logs.find((l) => l.workoutId === 'a')?.workoutName).toBe('Haut du corps · Poussée')
  })

  it('the empty demo is the same program with no history, as a new account', async () => {
    sessionStorage.setItem(DEMO_KEY, 'empty')
    resetDemoServer()
    expect(await call('GET', '/auth/me')).toEqual({ username: 'Demo', mustChangePassword: false })
    expect(await call<SessionLog[]>('GET', '/logs?limit=200')).toEqual([])
    const lib = await call<Library>('GET', '/library')
    expect(lib.workouts.map((w) => w.key)).toEqual(['A', 'B', 'C', 'D', 'F'])
    expect(lib.rotations.rotations[0]!.pointer).toBe(0)
  })

  it('as the API: a save from an older version is refused as stale (workouts, exercises, equipment)', async () => {
    const opened = (await call<Workout>('GET', '/workouts/a'))!
    const saved = await call<Workout>('PUT', '/workouts/a', { ...opened, name: 'First' })
    expect(saved.updatedAt).toBeGreaterThan(opened.updatedAt)
    await fails(call('PUT', '/workouts/a', { ...opened, name: 'Second' }), 409, 'stale')
    expect((await call<Workout>('GET', '/workouts/a')).name).toBe('First')
    await call('PUT', '/workouts/a', { ...opened, name: 'Second', updatedAt: saved.updatedAt })
    const { updatedAt: _u, ...noVersion } = opened
    await call('PUT', '/workouts/a', { ...noVersion, name: 'Last' }) // no version: no check

    const ex = (await call<Exercise>('GET', '/exercises/goblet-squat'))!
    await call('PUT', '/exercises/goblet-squat', { ...ex, name: 'Mine' })
    await fails(call('PUT', '/exercises/goblet-squat', { ...ex, name: 'Theirs' }), 409, 'stale')

    const inv = await call<{ updatedAt?: number; dumbbells: number }>('GET', '/equipment')
    const first = await call<{ updatedAt?: number }>('PUT', '/equipment', { ...inv, dumbbells: 3 })
    expect(first.updatedAt).toBeGreaterThan(0)
    await call('PUT', '/equipment', { ...first, dumbbells: 4 })
    await fails(call('PUT', '/equipment', { ...first, dumbbells: 1 }), 409, 'stale')
  })

  it('as the API: the library is capped (own exercises, workouts, its size)', async () => {
    const input = { name: 'Mine', description: '', cues: [], muscles: { main: ['biceps'], helps: [] }, tracking: 'reps', perSide: false, equipment: 'dumbbell', status: 'active' }
    const pose = { lean: 0, neck: 0, near: { upperArm: 0, forearm: 0, thigh: 0, shin: 0, foot: 0 } }
    const big = { ...input, animation: { anchor: 'feet', keyframes: [pose], note: 'x'.repeat(60 * 1024) } }
    await fails(call('POST', '/exercises', { ...input, animation: { blob: 'not a spec' } }), 400) // as the API
    let made = 0
    for (;;) {
      const r = await call('POST', '/exercises', big).then(() => null, (e: unknown) => e)
      if (r) {
        expect((r as ApiError).message).toContain('library is full')
        break
      }
      expect(++made).toBeLessThan(200)
    }
    expect(made).toBeGreaterThan(40)
  })

  it('as the API: refuses what it refuses (preferences, logs, rotations, equipment, the logs query)', async () => {
    const bad = (p: Promise<unknown>) => fails(p, 400, 'bad_request')
    // preferences: the enums, unknown fields
    await bad(call('PUT', '/preferences', { theme: 'neon', accent: 'ember' }))
    await bad(call('PUT', '/preferences', { theme: 'dark', accent: 'teal' }))
    await bad(call('PUT', '/preferences', { weeklyGoal: 3, font: 'big' }))
    expect(await call('PUT', '/preferences', { theme: 'dark', accent: 'jade' })).toMatchObject({ theme: 'dark', accent: 'jade' })
    // a log: times, entries, sets, ids, unknown fields
    const lib = await call<Library>('GET', '/library')
    const w = lib.workouts[0]!.id
    const at = Math.floor(Date.now() / 1000) - 600
    const log = (over: Record<string, unknown> = {}, set: Record<string, unknown> = { round: 1, reps: 10 }) =>
      ({ workoutId: w, startedAt: at, endedAt: at + 500, entries: [{ exerciseId: 'bike', block: 0, sets: [set] }], ...over })
    await bad(call('POST', '/logs', log({ startedAt: 1000, endedAt: 1500 })))
    await bad(call('POST', '/logs', log({ endedAt: at - 1 })))
    await bad(call('POST', '/logs', log({ endedAt: at + 7 * 3600 })))
    await bad(call('POST', '/logs', log({ entries: [] })))
    await bad(call('POST', '/logs', log({ notes: 'hi' })))
    await bad(call('POST', '/logs', log({ workoutId: 'Bad Id' })))
    for (const set of [{ round: 0, reps: 1 }, { round: 1, reps: 501 }, { round: 1, durationSec: 7201 }, { round: 1, reps: 1, weightKg: -1 },
      { round: 1, reps: 1, platesPerSide: [0] }, { round: 1, reps: 1, fixed: true }, { round: 1, reps: 1, difficulty: 6 }, { round: 1 },
      { round: 1, reps: 1, side: 'up' }, { round: 1, reps: 1, tempo: 3 }])
      await bad(call('POST', '/logs', log({}, set)))
    await call('POST', '/logs', log({}, { round: 1, skipped: true }))
    // a rotation: the name, the order's length, unknown workouts and fields
    await bad(call('PUT', '/rotations/r2', { name: ' Spaced ', order: [w] }))
    await bad(call('PUT', '/rotations/r2', { name: 'x'.repeat(41), order: [w] }))
    await bad(call('PUT', '/rotations/r2', { name: 'Long', order: Array(15).fill(w) }))
    await bad(call('PUT', '/rotations/r2', { name: 'Ghost', order: ['nope'] }))
    await bad(call('PUT', '/rotations/r2', { name: 'Extra', order: [w], colour: 'red' }))
    await fails(call('PUT', '/rotations/Bad%20Id', { name: 'Ok', order: [w] }), 404)
    // the equipment: sizes, counts, each size once
    const inv = { handleKg: 1.6, collarsKg: 0.4, dumbbells: 2, plates: [{ kg: 2, count: 4 }], fixed: [] }
    await bad(call('PUT', '/equipment', { ...inv, handleKg: 31 }))
    await bad(call('PUT', '/equipment', { ...inv, plates: [{ kg: 0, count: 1 }] }))
    await bad(call('PUT', '/equipment', { ...inv, plates: [{ kg: 2, count: 101 }] }))
    await bad(call('PUT', '/equipment', { ...inv, plates: [{ kg: 2, count: 1 }, { kg: 2, count: 2 }] }))
    await bad(call('PUT', '/equipment', { ...inv, fixed: [{ kg: 12, count: 11 }] }))
    await bad(call('PUT', '/equipment', { ...inv, colour: 'red' }))
    await call('PUT', '/equipment', inv)
    // the logs query: not a number is refused, not read as 1
    await bad(call('GET', '/logs?limit=abc'))
    expect(await call<SessionLog[]>('GET', '/logs?limit=0')).toHaveLength(1)
  })
})
