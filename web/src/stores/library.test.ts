import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useLibrary } from './library'
import { mockFetch } from '@/__tests__/helpers'
import { block, exercise, workout } from '@/__tests__/fixtures'

const LIB = {
  exercises: [exercise('a', { name: 'Alpha' }), exercise('c', { name: 'Charlie' })],
  workouts: [workout([block(['a'])], { id: 'w1', key: 'A' }), workout([block(['c'])], { id: 'w2', key: 'B' })],
  rotation: { order: ['w1', 'w2', 'w1'], pointer: 1 },
}

describe('library store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  async function loaded() {
    const calls = mockFetch({ status: 200, body: structuredClone(LIB) })
    const lib = useLibrary()
    await lib.load()
    return { lib, calls }
  }

  it('loads once and derives lookups', async () => {
    const { lib, calls } = await loaded()
    await lib.load()
    expect(calls).toHaveLength(1)
    expect(lib.loaded).toBe(true)
    expect(lib.exerciseById.get('c')?.name).toBe('Charlie')
    expect(lib.nextWorkout?.id).toBe('w2')
    expect(lib.usedIn('a').map((w) => w.id)).toEqual(['w1'])
    expect(lib.usedIn('zzz')).toEqual([])
  })

  it('concurrent loads share one request', async () => {
    const calls = mockFetch({ status: 200, body: LIB })
    const lib = useLibrary()
    await Promise.all([lib.load(), lib.load()])
    expect(calls).toHaveLength(1)
  })

  it('a failed load can be retried', async () => {
    mockFetch({ status: 500 }, { status: 200, body: LIB })
    const lib = useLibrary()
    await expect(lib.load()).rejects.toMatchObject({ status: 500 })
    expect(lib.loaded).toBe(false)
    await lib.load()
    expect(lib.loaded).toBe(true)
  })

  it('create/update keep lists sorted; delete removes', async () => {
    const { lib } = await loaded()
    mockFetch(
      { status: 201, body: exercise('b', { name: 'bravo' }) },
      { status: 200, body: exercise('a', { name: 'Zulu' }) },
      { status: 204 },
    )
    await lib.createExercise({ ...exercise('ignored'), name: 'bravo' })
    expect(lib.exercises.map((e) => e.name)).toEqual(['Alpha', 'bravo', 'Charlie'])
    await lib.updateExercise('a', { ...exercise('a'), name: 'Zulu' })
    expect(lib.exercises.map((e) => e.name)).toEqual(['bravo', 'Charlie', 'Zulu'])
    await lib.deleteExercise('c')
    expect(lib.exercises.map((e) => e.id)).toEqual(['b', 'a'])
  })

  it('workout mutations hit the right endpoints', async () => {
    const { lib } = await loaded()
    const calls = mockFetch(
      { status: 201, body: workout([block(['a'])], { id: 'w3', key: 'AA' }) },
      { status: 200, body: workout([block(['a'])], { id: 'w1', key: 'C', name: 'Renamed' }) },
      { status: 204 },
      { status: 200, body: { order: ['w2'], pointer: 0 } },
    )
    await lib.createWorkout(workout([block(['a'])]))
    expect(lib.workouts.map((w) => w.key)).toEqual(['A', 'AA', 'B'])
    await lib.updateWorkout('w1', workout([block(['a'])]))
    expect(lib.workouts.map((w) => w.key)).toEqual(['AA', 'B', 'C'])
    await lib.deleteWorkout('w3')
    await lib.saveRotation({ order: ['w2'], pointer: 0 })
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'POST /api/workouts', 'PUT /api/workouts/w1', 'DELETE /api/workouts/w3', 'PUT /api/rotation',
    ])
    expect(lib.rotation).toEqual({ order: ['w2'], pointer: 0 })
    expect(lib.nextWorkout?.id).toBe('w2')
  })

  it('failed mutations leave state untouched', async () => {
    const { lib } = await loaded()
    mockFetch({ status: 409, body: { error: 'in_use', message: 'used in Push' } })
    await expect(lib.deleteExercise('a')).rejects.toThrow('used in Push')
    expect(lib.exercises).toHaveLength(2)
  })
})
