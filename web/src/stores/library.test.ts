import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useLibrary } from './library'
import { mockFetch } from '@/__tests__/helpers'
import { isStale } from '@/lib/api'
import { block, exercise, rotations, workout } from '@/__tests__/fixtures'

const LIB = {
  exercises: [exercise('a', { name: 'Alpha' }), exercise('c', { name: 'Charlie' })],
  workouts: [workout([block(['a'])], { id: 'w1', key: 'A' }), workout([block(['c'])], { id: 'w2', key: 'B' })],
  rotations: rotations(['w1', 'w2', 'w1'], 1),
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

  it('a load that started before a save made here keeps the save (asked again)', async () => {
    const { lib } = await loaded()
    const renamed = { ...LIB.exercises[0]!, name: 'Alpha 2', updatedAt: 99 }
    let answer!: (r: Response) => void
    let loads = 0
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.endsWith('/exercises/a')) return Promise.resolve(new Response(JSON.stringify(renamed), { status: 200 }))
      // the first reload is slow and answers with the library from before; the next one is the server's now
      if (++loads === 1) return new Promise<Response>((r) => (answer = r))
      return Promise.resolve(new Response(JSON.stringify({ ...LIB, exercises: [renamed, LIB.exercises[1]] }), { status: 200 }))
    }))
    const loading = lib.load(true)
    await lib.updateExercise('a', { ...renamed })
    answer(new Response(JSON.stringify(LIB), { status: 200 }))
    await loading
    expect([lib.exerciseById.get('a')?.name, loads]).toEqual(['Alpha 2', 2])
  })

  it('rotations set from another answer (a saved session) count as a change here', async () => {
    const { lib } = await loaded()
    let answer!: (r: Response) => void
    let loads = 0
    vi.stubGlobal('fetch', vi.fn(() => (++loads === 1 ? new Promise<Response>((r) => (answer = r)) : Promise.resolve(new Response(JSON.stringify({ ...LIB, rotations: rotations(['w1', 'w2', 'w1'], 2) }), { status: 200 })))))
    const loading = lib.load(true)
    lib.setRotations(rotations(['w1', 'w2', 'w1'], 2))
    answer(new Response(JSON.stringify(LIB), { status: 200 }))
    await loading
    expect([lib.rotation.pointer, loads]).toEqual([2, 2])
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
      { status: 200, body: rotations(['w2']) },
    )
    await lib.createWorkout(workout([block(['a'])]))
    expect(lib.workouts.map((w) => w.key)).toEqual(['A', 'AA', 'B'])
    await lib.updateWorkout('w1', workout([block(['a'])]))
    expect(lib.workouts.map((w) => w.key)).toEqual(['AA', 'B', 'C'])
    await lib.deleteWorkout('w3')
    await lib.saveRotation({ id: 'main', name: 'Main', order: ['w2'], pointer: 0 })
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'POST /api/workouts', 'PUT /api/workouts/w1', 'DELETE /api/workouts/w3', 'PUT /api/rotations/main',
    ])
    expect(JSON.parse(calls[3]!.init.body as string)).toEqual({ name: 'Main', order: ['w2'], pointer: 0 })
    expect(lib.rotation).toEqual({ id: 'main', name: 'Main', order: ['w2'], pointer: 0 })
    expect(lib.nextWorkout?.id).toBe('w2')
  })

  it('the active rotation drives what is next; switching is immediate, undone if the save fails', async () => {
    const { lib } = await loaded()
    const two = {
      active: 'main',
      rotations: [...LIB.rotations.rotations, { id: 'light', name: 'Light', order: ['w2', 'w1'], pointer: 1 }],
    }
    lib.rotations = structuredClone(two)
    expect(lib.nextWorkout?.id).toBe('w2')

    const calls = mockFetch({ status: 200, body: { ...two, active: 'light' } })
    const switching = lib.setActiveRotation('light')
    expect([lib.rotation.id, lib.nextWorkout?.id]).toEqual(['light', 'w1']) // before the response
    await switching
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(['POST /api/rotations/light/activate'])

    mockFetch({ status: 500 })
    await expect(lib.setActiveRotation('main')).rejects.toMatchObject({ status: 500 })
    expect(lib.rotation.id).toBe('light')

    const none = mockFetch()
    await lib.setActiveRotation('light') // already active
    await lib.setActiveRotation('ghost')
    expect(none).toHaveLength(0)
  })

  it('only the latest rotation answer is kept', async () => {
    const { lib } = await loaded()
    const two = { active: 'main', rotations: [...LIB.rotations.rotations, { id: 'light', name: 'Light', order: ['w2'], pointer: 0 }] }
    lib.rotations = structuredClone(two)
    let answerFirst!: (v: Response) => void
    const first = new Promise<Response>((r) => (answerFirst = r))
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(first).mockResolvedValueOnce(json({ ...two, active: 'main' })))
    const a = lib.setActiveRotation('light')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    const b = lib.setActiveRotation('main')
    await b
    answerFirst(json({ ...two, active: 'light' })) // the older answer, late
    await a
    expect(lib.rotation.id).toBe('main')
    vi.unstubAllGlobals()
  })

  it('deleting a rotation keeps what the server answers', async () => {
    const { lib } = await loaded()
    const calls = mockFetch({ status: 200, body: rotations(['w1']) })
    await lib.deleteRotation('light')
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(['DELETE /api/rotations/light'])
    expect(lib.rotations).toEqual(rotations(['w1']))
  })

  it('no rotations: an empty active rotation and nothing next', async () => {
    mockFetch({ status: 200, body: { ...structuredClone(LIB), rotations: { active: '', rotations: [] } } })
    const lib = useLibrary()
    await lib.load()
    expect([lib.rotation.order, lib.nextWorkout]).toEqual([[], undefined])
  })

  it('failed mutations leave state untouched', async () => {
    const { lib } = await loaded()
    mockFetch({ status: 409, body: { error: 'in_use', message: 'used in Push' } })
    await expect(lib.deleteExercise('a')).rejects.toThrow('used in Push')
    expect(lib.exercises).toHaveLength(2)
  })

  it('a save from an older version: sent with it; refused as stale, the library reloads', async () => {
    const { lib } = await loaded()
    const newer = { ...LIB, exercises: [exercise('a', { name: 'Alpha (other device)', updatedAt: 9 }), LIB.exercises[1]!] }
    const calls = mockFetch({ status: 409, body: { error: 'stale', message: 'changed' } }, { status: 200, body: newer })
    const { id: _i, createdAt: _c, updatedAt: _u, builtIn: _b, edited: _e, ...input } = LIB.exercises[0]!
    const err = await lib.updateExercise('a', { ...input, name: 'Mine' }, 5).catch((e: unknown) => e)
    expect(isStale(err)).toBe(true)
    expect(JSON.parse(String(calls[0]!.init.body)).updatedAt).toBe(5)
    expect(calls[1]!.url).toBe('/api/library')
    expect(lib.exerciseById.get('a')?.name).toBe('Alpha (other device)')
  })
})
