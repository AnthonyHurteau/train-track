import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { ACTIVE_KEY, useTraining } from './training'
import { useLibrary } from './library'
import { useAuth } from './auth'
import { mockFetch } from '@/__tests__/helpers'
import { block, exercise, workout } from '@/__tests__/fixtures'

function setup(user = 'anthony') {
  setActivePinia(createPinia())
  useAuth().me = { username: user, mustChangePassword: false }
  const lib = useLibrary()
  lib.exercises = [exercise('a'), exercise('b')]
  lib.workouts = [workout([block(['a', 'b'], { rounds: 2, restSec: 60 })], { id: 'w1' })]
  lib.rotation = { order: ['w1'], pointer: 0 }
  lib.loaded = true
  return { lib, t: useTraining() }
}

describe('training store', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useRealTimers()
  })

  it("a session in progress belongs to who started it: another account on the device doesn't get it", async () => {
    setup('anthony').t.start('w1')
    await nextTick()
    expect(JSON.parse(localStorage.getItem(ACTIVE_KEY)!).user).toBe('anthony')
    expect(setup('anthony').t.active?.workoutId).toBe('w1')
    expect(setup('sam').t.active).toBeNull()
  })

  it('a session saved before sessions had an owner still resumes', () => {
    localStorage.setItem(ACTIVE_KEY, JSON.stringify({ workoutId: 'w1', startedAt: 1, index: 0, done: {}, restUntil: null, restTotal: 0 }))
    expect(setup('anthony').t.active?.workoutId).toBe('w1')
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
    const calls = mockFetch({ status: 201, body: { log, rotation: { order: ['w1'], pointer: 0 } } })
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
      { status: 200, body: { exercises: [], workouts: [], rotation: { order: [], pointer: 0 } } },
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
})
