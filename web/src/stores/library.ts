import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api, isStale } from '@/lib/api'
import type { Exercise, ExerciseInput, Library, Rotation, Rotations, Workout, WorkoutInput } from '@/lib/types'

export const useLibrary = defineStore('library', () => {
  const exercises = ref<Exercise[]>([])
  const workouts = ref<Workout[]>([])
  const rotations = ref<Rotations>({ active: '', rotations: [] })
  const NO_ROTATION: Rotation = { id: '', name: '', order: [], pointer: 0 }
  /** The active rotation (empty when there is none). */
  const rotation = computed(() => rotations.value.rotations.find((r) => r.id === rotations.value.active) ?? NO_ROTATION)
  const loaded = ref(false)
  let inflight: Promise<void> | null = null

  const exerciseById = computed(() => new Map(exercises.value.map((e) => [e.id, e])))
  const workoutById = computed(() => new Map(workouts.value.map((w) => [w.id, w])))

  const nextWorkout = computed(() => workoutById.value.get(rotation.value.order[rotation.value.pointer] ?? ''))

  /** Workouts that use an exercise (for "Used in" and delete guards). */
  function usedIn(exerciseId: string): Workout[] {
    return workouts.value.filter((w) => w.blocks.some((b) => b.items.some((i) => i.exerciseId === exerciseId)))
  }

  /** Counts changes made here: a load that started before one would undo it. */
  let edits = 0
  /** Loads once; later calls reuse the result unless `force`. */
  function load(force = false): Promise<void> {
    if (loaded.value && !force) return Promise.resolve()
    inflight ??= (async () => {
      try {
        for (;;) {
          const before = edits
          const lib = await api.get<Library>('/library')
          // a save here answered meanwhile: this answer may predate it, so ask again (the server has it now)
          if (edits !== before) continue
          exercises.value = lib.exercises
          workouts.value = lib.workouts
          rotations.value = lib.rotations
          loaded.value = true
          return
        }
      } finally {
        inflight = null
      }
    })()
    return inflight
  }

  function upsert<T extends { id: string }>(list: T[], item: T, sort: (a: T, b: T) => number): T[] {
    return [...list.filter((x) => x.id !== item.id), item].sort(sort)
  }
  const byName = (a: Exercise, b: Exercise) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  const byKey = (a: Workout, b: Workout) => a.key.localeCompare(b.key) || a.name.localeCompare(b.name)

  async function createExercise(input: ExerciseInput) {
    const e = await api.post<Exercise>('/exercises', input)
    edits++
    exercises.value = upsert(exercises.value, e, byName)
    return e
  }
  /**
   * `base`: the version the edit started from (its `updatedAt`). Another device saved since: refused, and the
   * library reloads (the stored version is then `base` for a save that keeps this one).
   */
  async function updateExercise(id: string, input: ExerciseInput, base?: number) {
    const e = await reloadIfStale(api.put<Exercise>(`/exercises/${id}`, base === undefined ? input : { ...input, updatedAt: base }))
    edits++
    exercises.value = upsert(exercises.value, e, byName)
    return e
  }
  async function reloadIfStale<T>(save: Promise<T>): Promise<T> {
    try {
      return await save
    } catch (e) {
      if (isStale(e)) await load(true).catch(() => {})
      throw e
    }
  }
  async function deleteExercise(id: string) {
    await api.del(`/exercises/${id}`)
    edits++
    exercises.value = exercises.value.filter((e) => e.id !== id)
  }
  /** Undo this user's edits to a built-in exercise. */
  async function resetExercise(id: string) {
    const e = await api.del<Exercise>(`/exercises/${id}/edits`)
    edits++
    exercises.value = upsert(exercises.value, e, byName)
    return e
  }

  async function createWorkout(input: WorkoutInput) {
    const w = await api.post<Workout>('/workouts', input)
    edits++
    workouts.value = upsert(workouts.value, w, byKey)
    return w
  }
  /** `base`: as for `updateExercise`. */
  async function updateWorkout(id: string, input: WorkoutInput, base?: number) {
    const w = await reloadIfStale(api.put<Workout>(`/workouts/${id}`, base === undefined ? input : { ...input, updatedAt: base }))
    edits++
    workouts.value = upsert(workouts.value, w, byKey)
    return w
  }
  async function deleteWorkout(id: string) {
    await api.del(`/workouts/${id}`)
    edits++
    workouts.value = workouts.value.filter((w) => w.id !== id)
  }

  /*
   * Rotations: each call changes one thing on the server (the others are kept as stored there) and
   * answers with the whole set. Only the latest call's answer is kept, so quick taps can't land out of order.
   */
  let rotationSeq = 0
  async function rotationCall(req: () => Promise<Rotations>): Promise<void> {
    const seq = ++rotationSeq
    const set = await req()
    edits++
    if (seq === rotationSeq) rotations.value = set
  }
  /** Creates or replaces one rotation (`active`: make it the active one). */
  /** `pointer` left out: the server keeps the stored one (if the order is the same). */
  function saveRotation(r: Omit<Rotation, 'pointer'> & { pointer?: number }, active = false) {
    const { id, ...body } = r
    return rotationCall(() => api.put<Rotations>(`/rotations/${id}`, active ? { ...body, active } : body))
  }
  function deleteRotation(id: string) {
    return rotationCall(() => api.del<Rotations>(`/rotations/${id}`))
  }
  /** The rotations as the server answered another call (a saved session moves the pointer on). */
  function setRotations(r: Rotations) {
    edits++
    rotations.value = r
  }
  /** Switches the active rotation at once; back if the save fails (rethrown). */
  async function setActiveRotation(id: string) {
    const before = rotations.value
    if (before.active === id || !before.rotations.some((r) => r.id === id)) return
    rotations.value = { ...before, active: id }
    try {
      await rotationCall(() => api.post<Rotations>(`/rotations/${id}/activate`))
    } catch (e) {
      if (rotations.value.active === id) rotations.value = { ...rotations.value, active: before.active }
      throw e
    }
  }

  return {
    exercises, workouts, rotations, rotation, loaded, exerciseById, workoutById, nextWorkout, usedIn, load,
    createExercise, updateExercise, deleteExercise,
    resetExercise, createWorkout, updateWorkout, deleteWorkout, saveRotation, deleteRotation, setActiveRotation, setRotations,
  }
})
