import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { ACTIVE_KEY, sessionEnd, useTraining } from './training'
import { useLibrary } from './library'
import { useAuth } from './auth'
import { mockFetch } from '@/__tests__/helpers'
import { block, exercise, workout, rotations } from '@/__tests__/fixtures'

function setup(user = 'coach') {
  setActivePinia(createPinia())
  useAuth().me = { username: user, mustChangePassword: false }
  const lib = useLibrary()
  lib.exercises = [exercise('a'), exercise('b')]
  lib.workouts = [workout([block(['a', 'b'], { rounds: 2, restSec: 60 })], { id: 'w1' })]
  lib.rotations = rotations(['w1'])
  lib.loaded = true
  return { lib, t: useTraining() }
}

describe('training store', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useRealTimers()
  })

  it("a session in progress belongs to who started it: another account on the device doesn't get it", async () => {
    setup('coach').t.start('w1')
    await nextTick()
    expect(JSON.parse(localStorage.getItem(ACTIVE_KEY)!).user).toBe('coach')
    expect(setup('coach').t.active?.workoutId).toBe('w1')
    expect(setup('sam').t.active).toBeNull()
  })

  it('a saved session that is not one (a bad done or plan) is dropped, not resumed', () => {
    const base = { workoutId: 'w1', startedAt: 1, index: 0, done: {}, restUntil: null, restTotal: 0, user: 'coach' }
    for (const bad of [{ done: null }, { done: [] }, { done: 'x' }, { plan: {} }, { plan: 'x' }, { done: undefined }]) {
      localStorage.setItem(ACTIVE_KEY, JSON.stringify({ ...base, ...bad }))
      expect(setup().t.active, JSON.stringify(bad)).toBeNull()
    }
    localStorage.setItem(ACTIVE_KEY, JSON.stringify({ ...base, plan: [] }))
    expect(setup().t.active?.workoutId).toBe('w1')
  })

  it('follows the session as another tab (the installed app, the browser) moves it on', async () => {
    const { t } = setup()
    t.start('w1')
    await nextTick()
    const there = { ...JSON.parse(localStorage.getItem(ACTIVE_KEY)!), index: 1, done: { 0: { round: 1, reps: 9 } } }
    const fromThere = (v: unknown) => {
      const newValue = v === null ? null : JSON.stringify(v)
      if (newValue === null) localStorage.removeItem(ACTIVE_KEY)
      else localStorage.setItem(ACTIVE_KEY, newValue)
      window.dispatchEvent(new StorageEvent('storage', { key: ACTIVE_KEY, newValue }))
    }
    fromThere(there)
    expect([t.active?.index, t.active?.done[0]?.reps]).toEqual([1, 9])
    window.dispatchEvent(new StorageEvent('storage', { key: 'tt-theme', newValue: 'dark' }))
    expect(t.active?.index).toBe(1)
    fromThere(null) // finished there
    expect(t.active).toBeNull()
  })

  it('a history load that started before a change made here keeps the change (deleted log stays gone)', async () => {
    const { t } = setup('coach')
    const log = { id: 'a', workoutId: 'w1', workoutKey: 'A', workoutName: 'W', startedAt: 1, endedAt: 2, entries: [] }
    mockFetch({ status: 200, body: [log] })
    await t.loadLogs()
    let answer!: (r: Response) => void
    let loads = 0
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (!url.includes('/logs?')) return Promise.resolve(new Response(null, { status: 204 }))
      // the first load is slow (it answers with the log); the one after the delete is the server's list now
      return ++loads === 1 ? new Promise<Response>((r) => (answer = r)) : Promise.resolve(new Response('[]', { status: 200 }))
    }))
    const loading = t.loadLogs(true)
    await t.deleteLog('a')
    answer(new Response(JSON.stringify([log]), { status: 200 }))
    await loading
    // the stale answer is dropped and asked again: the history stays whole and loaded
    expect([t.logs, loads, t.logsLoaded]).toEqual([[], 2, true])
  })

  it('loads the newest logs, then the older ones page by page; a log deleted meanwhile stays gone', async () => {
    const { t } = setup('coach')
    const mk = (n: number) => ({ id: String(n).padStart(12, '0'), workoutId: 'w1', workoutKey: 'A', workoutName: 'W', startedAt: n, endedAt: n + 1, entries: [] })
    const all = Array.from({ length: 750 }, (_, i) => mk(1000 - i)) // newest first
    const urls: string[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      if (!url.includes('/logs?')) return new Response(null, { status: 204 })
      const q = new URL(url, 'http://x').searchParams
      const before = q.get('before')
      if (before) await gate // the older pages wait: the first is shown at once
      const page = all.filter((l) => !before || l.id < before).slice(0, Number(q.get('limit')))
      return new Response(JSON.stringify(page), { status: 200 })
    }))
    await t.loadLogs()
    expect([t.logs.length, t.logsLoaded, t.logsAll]).toEqual([200, true, false])
    await t.deleteLog(all[300]!.id) // in a page still to come
    release()
    await vi.waitFor(() => expect(t.logsAll).toBe(true))
    expect(t.logs.length).toBe(749)
    expect(t.logs.some((l) => l.id === all[300]!.id)).toBe(false)
    expect(t.logs.map((l) => l.startedAt)).toEqual([...t.logs.map((l) => l.startedAt)].sort((a, b) => b - a))
    expect(urls.filter((u) => u.includes('before='))).toEqual([`/api/logs?limit=500&before=${all[199]!.id}`, `/api/logs?limit=500&before=${all[699]!.id}`])
  })

  it('a page cut short by size (x-more) is not the end of the history', async () => {
    const { t } = setup('coach')
    const mk = (n: number) => ({ id: String(n).padStart(12, '0'), workoutId: 'w1', workoutKey: 'A', workoutName: 'W', startedAt: n, endedAt: n + 1, entries: [] })
    const all = Array.from({ length: 100 }, (_, i) => mk(1000 - i))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (!url.includes('/logs?')) return new Response(null, { status: 204 })
      const before = new URL(url, 'http://x').searchParams.get('before')
      const rest = all.filter((l) => !before || l.id < before)
      // big logs: 30 fit a page
      return new Response(JSON.stringify(rest.slice(0, 30)), { status: 200, headers: { 'x-more': String(rest.length > 30) } })
    }))
    await t.loadLogs()
    await vi.waitFor(() => expect(t.logsAll).toBe(true))
    expect(t.logs.map((l) => l.id)).toEqual(all.map((l) => l.id))
  })

  it('an older page that failed is asked for again by the next screen wanting the history', async () => {
    const { t } = setup('coach')
    const mk = (n: number) => ({ id: String(n).padStart(12, '0'), workoutId: 'w1', workoutKey: 'A', workoutName: 'W', startedAt: n, endedAt: n + 1, entries: [] })
    const all = Array.from({ length: 300 }, (_, i) => mk(1000 - i))
    let offline = true
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const q = new URL(url, 'http://x').searchParams
      const before = q.get('before')
      if (before && offline) throw new TypeError('Failed to fetch')
      return new Response(JSON.stringify(all.filter((l) => !before || l.id < before).slice(0, Number(q.get('limit')))), { status: 200 })
    }))
    await t.loadLogs()
    await flushPromises()
    expect([t.logs.length, t.logsAll]).toEqual([200, false])
    offline = false
    await t.loadLogs() // already loaded: only the rest is asked for
    await vi.waitFor(() => expect(t.logsAll).toBe(true))
    expect(t.logs.length).toBe(300)
  })

  it('a short history is whole at once (no older page asked for)', async () => {
    const { t } = setup('coach')
    mockFetch({ status: 200, body: [] })
    await t.loadLogs()
    expect([t.logsLoaded, t.logsAll]).toEqual([true, true])
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
  })

  it('a session saved before sessions had an owner still resumes', () => {
    localStorage.setItem(ACTIVE_KEY, JSON.stringify({ workoutId: 'w1', startedAt: 1, index: 0, done: {}, restUntil: null, restTotal: 0 }))
    expect(setup('coach').t.active?.workoutId).toBe('w1')
  })

  it('walks the steps, rests between rounds and persists progress', async () => {
    const { t } = setup()
    t.start('w1')
    expect(t.step?.exerciseId).toBe('a')
    t.logSet({ round: 0, reps: 10, weightKg: 8 })
    expect(t.active?.restUntil).toBeNull()
    t.logSet({ round: 0, reps: 12 })
    expect(t.active!.restUntil! - Date.now()).toBeGreaterThan(59_000)
    t.addRest(15)
    expect(t.active!.restTotal).toBe(75)
    t.endRest()
    t.skip()
    expect(t.step?.exerciseId).toBe('b')
    t.back()
    expect(t.step?.exerciseId).toBe('a')
    await nextTick()
    const saved = JSON.parse(localStorage.getItem(ACTIVE_KEY)!)
    expect(saved.index).toBe(2)
    expect(saved.done[1]).toEqual({ round: 1, reps: 12 })

    // A reload picks the session back up.
    const { t: again } = setup()
    expect(again.active?.index).toBe(2)
  })

  it('finish saves the log, advances the rotation and clears the session', async () => {
    const { t, lib } = setup()
    t.start('w1')
    t.logSet({ round: 0, reps: 10 })
    t.skip()
    const log = { id: '1', workoutId: 'w1', workoutKey: 'A', workoutName: 'Push', startedAt: 1, endedAt: 2, entries: [] }
    const calls = mockFetch({ status: 201, body: { log, rotations: rotations(['w1']) } })
    expect(await t.finish()).toEqual(log)
    expect(calls[0]!.url).toBe('/api/logs?advance=true')
    const body = JSON.parse(calls[0]!.init.body as string)
    expect(body.entries).toEqual([
      { exerciseId: 'a', block: 0, sets: [{ round: 1, reps: 10 }] },
      { exerciseId: 'b', block: 0, sets: [{ round: 1, skipped: true }] },
    ])
    expect(t.active).toBeNull()
    expect(t.logs[0]).toEqual(log)
    expect(lib.rotation.pointer).toBe(0)
  })

  it('a session left open too long ends at its last logged set', async () => {
    const { t } = setup()
    t.start('w1')
    const startedAt = t.active!.startedAt
    vi.spyOn(Date, 'now').mockReturnValue((startedAt + 1200) * 1000)
    t.logSet({ round: 0, reps: 10 })
    t.skip() // not a set done: the end stays at the last logged one
    expect(t.active!.lastSetAt).toBe(startedAt + 1200)
    vi.spyOn(Date, 'now').mockReturnValue((startedAt + 14 * 3600) * 1000) // the next morning
    const calls = mockFetch({ status: 201, body: { log: {}, rotations: rotations(['w1']) } })
    await t.finish()
    expect(JSON.parse(calls[0]!.init.body as string).endedAt).toBe(startedAt + 1200)
  })

  it('sessionEnd: now within the longest session, else the last set, never past the longest or before the start', () => {
    const h = 3600
    expect(sessionEnd({ startedAt: 1000, lastSetAt: 1500 }, 1000 + 2 * h)).toBe(1000 + 2 * h)
    expect(sessionEnd({ startedAt: 1000, lastSetAt: 1000 + 5 * h }, 1000 + 6 * h)).toBe(1000 + 6 * h)
    expect(sessionEnd({ startedAt: 1000, lastSetAt: 1500 }, 1000 + 6 * h + 1)).toBe(1500)
    expect(sessionEnd({ startedAt: 1000, lastSetAt: 1000 + 9 * h }, 1000 + 10 * h)).toBe(1000 + 6 * h)
    expect(sessionEnd({ startedAt: 1000 }, 1000 + 10 * h)).toBe(1000 + 6 * h)
    expect(sessionEnd({ startedAt: 1000 }, 900)).toBe(1000)
  })

  it('a session with nothing logged is dropped without a request', async () => {
    const { t } = setup()
    t.start('w1')
    t.skip()
    const calls = mockFetch()
    expect(await t.finish()).toBeNull()
    expect(calls).toHaveLength(0)
    expect(t.active).toBeNull()
  })

  it('a lost response (409 on retry) recovers from the server', async () => {
    const { t } = setup()
    t.start('w1')
    const startedAt = t.active!.startedAt
    t.logSet({ round: 0, reps: 10 })
    const log = { id: 'x', workoutId: 'w1', workoutKey: 'A', workoutName: 'Push', startedAt, endedAt: startedAt, entries: [] }
    mockFetch(
      { status: 409, body: { error: 'conflict' } },
      { status: 200, body: [log] },
      { status: 200, body: { exercises: [], workouts: [], rotations: { active: '', rotations: [] } } },
    )
    expect(await t.finish()).toEqual(log)
    expect(t.active).toBeNull()
  })

  it('another session saved with the same start (another device) is not this one: saved a second later', async () => {
    const { t } = setup()
    t.start('w1')
    const startedAt = t.active!.startedAt
    t.logSet({ round: 0, reps: 10 })
    const log = { id: 'y', workoutId: 'w1', workoutKey: 'A', workoutName: 'Push', startedAt: startedAt + 1, endedAt: startedAt + 1, entries: [] }
    const calls = mockFetch(
      { status: 409, body: { error: 'log_exists' } },
      { status: 201, body: { log, rotations: rotations(['w1']) } },
    )
    expect(await t.finish()).toEqual(log)
    expect(calls.map((c) => JSON.parse(c.init.body as string).startedAt)).toEqual([startedAt, startedAt + 1])
    expect(t.active).toBeNull()
  })

  it('the second it moved to is kept: a retry of it is "already saved"', async () => {
    const { t } = setup()
    t.start('w1')
    const startedAt = t.active!.startedAt
    t.logSet({ round: 0, reps: 10 })
    mockFetch({ status: 409, body: { error: 'log_exists' } }, { status: 500, body: { error: 'internal' } })
    await expect(t.finish()).rejects.toThrow()
    expect(t.active!.startedAt).toBe(startedAt + 1)
    await nextTick()
    expect(JSON.parse(localStorage.getItem(ACTIVE_KEY)!).startedAt).toBe(startedAt + 1)
  })

  it('keeps the session when saving fails', async () => {
    const { t } = setup()
    t.start('w1')
    t.logSet({ round: 0, reps: 10 })
    mockFetch({ status: 500, body: { error: 'internal' } })
    await expect(t.finish()).rejects.toThrow()
    expect(t.active).not.toBeNull()
  })

  it('edits on the go change this session only, survive a reload, and are logged as done', async () => {
    const { t, lib } = setup()
    lib.exercises.push(exercise('c'))
    t.start('w1')
    t.logSet({ round: 0, reps: 10 }) // a1
    t.skip() // b1 (rest starts)
    const restUntil = t.active!.restUntil
    const saved = JSON.parse(JSON.stringify(lib.workouts[0]))
    const e = t.editor!
    const b = t.plan[0]!.items[1]!.uid
    expect(t.applyEdit(e.swap(0, b, lib.exerciseById.get('c')!))).toBe(true)
    expect(t.steps.map((s) => `${s.exerciseId}${s.round}`)).toEqual(['a1', 'b1', 'a2', 'c2'])
    expect([t.edited, t.active!.index, t.active!.restUntil]).toEqual([true, 2, restUntil])
    expect(lib.workouts[0]).toEqual(saved) // the saved workout is untouched
    expect(t.applyEdit(null)).toBe(false)

    await nextTick()
    const { t: again } = setup() // a reload
    expect(again.steps.map((s) => `${s.exerciseId}${s.round}`)).toEqual(['a1', 'b1', 'a2', 'c2'])
    again.logSet({ round: 0, reps: 8 })
    again.logSet({ round: 0, reps: 9 })
    const log = { id: '1', workoutId: 'w1', workoutKey: 'A', workoutName: 'Push', startedAt: 1, endedAt: 2, entries: [] }
    const calls = mockFetch({ status: 201, body: { log, rotations: rotations(['w1']) } })
    await again.finish()
    expect(JSON.parse(calls[0]!.init.body as string).entries).toEqual([
      { exerciseId: 'a', block: 0, sets: [{ round: 1, reps: 10 }, { round: 2, reps: 8 }] },
      { exerciseId: 'b', block: 0, sets: [{ round: 1, skipped: true }] },
      { exerciseId: 'c', block: 0, sets: [{ round: 2, reps: 9 }] },
    ])
  })

  it('a session keeps the plan it started with: the workout edited meanwhile moves no logged set', () => {
    const { t, lib } = setup()
    t.start('w1')
    const before = t.steps.length
    lib.workouts[0]!.blocks[0]!.rounds = 1
    expect([t.edited, t.steps.length]).toEqual([false, before])
  })

  it('a workout deleted during its session (on another device): the session goes on and is saved under its name', async () => {
    const { t, lib } = setup()
    const { key, name } = lib.workouts[0]!
    t.start('w1')
    t.logSet({ round: 0, reps: 10 })
    lib.workouts = []
    expect(t.workout).toEqual({ id: 'w1', key, name })
    expect(t.steps.length).toBe(4)
    const log = { id: '1', workoutId: 'w1', workoutKey: key, workoutName: name, startedAt: 1, endedAt: 2, entries: [] }
    const calls = mockFetch({ status: 201, body: { log, rotations: rotations([]) } })
    expect(await t.finish()).toEqual(log)
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ workoutId: 'w1', workoutKey: key, workoutName: name })
  })

  it('an older session (no name kept) whose workout is gone has none to go on with', () => {
    const { t, lib } = setup()
    t.start('w1')
    delete t.active!.workoutKey
    delete t.active!.workoutName
    lib.workouts = []
    expect(t.workout).toBeUndefined()
  })

  it('a session saved before plans were frozen still follows the saved workout', () => {
    const { t, lib } = setup()
    t.start('w1')
    delete t.active!.plan
    delete t.active!.edited
    lib.workouts[0]!.blocks[0]!.rounds = 1
    expect([t.edited, t.steps.length]).toEqual([false, 2])
  })
})
