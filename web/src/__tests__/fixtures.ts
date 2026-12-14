import type { Block, Exercise, Workout, Rotations } from '@/lib/types'

export function exercise(id: string, patch: Partial<Exercise> = {}): Exercise {
  return {
    id, name: id, description: '', cues: [], muscles: { main: ['chest'], helps: [] }, tracking: 'reps',
    perSide: false, equipment: 'dumbbell', animation: null, status: 'active', createdAt: 0, updatedAt: 0, ...patch,
  }
}

export function block(ids: string[], patch: Partial<Block> = {}): Block {
  return { kind: 'main', rounds: 3, restSec: 75, items: ids.map((exerciseId) => ({ exerciseId, repMin: 10, repMax: 12 })), ...patch }
}

export function workout(blocks: Block[], patch: Partial<Workout> = {}): Workout {
  return { id: 'w', key: 'A', name: 'Push', focus: '', notes: '', blocks, addons: [], status: 'active', createdAt: 1, updatedAt: 1, ...patch }
}

/** Block structure as nested exercise ids, for compact assertions. */
export const shape = (w: Workout) => w.blocks.map((b) => b.items.map((i) => i.exerciseId))

/** A set with one active rotation, "Main". */
export const rotations = (order: string[], pointer = 0): Rotations => ({
  active: 'main',
  rotations: [{ id: 'main', name: 'Main', order, pointer }],
})
