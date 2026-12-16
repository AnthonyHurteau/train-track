import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { ACTIVE_KEY, useTraining } from './training'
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
