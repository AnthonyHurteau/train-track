/**
 * The built-in program for the demo: the server's own `api/seed/program.json` (the same catalog every
 * account gets), with the defaults the server fills in when it serves it. Demo chunk only.
 */
import program from '../../../../api/seed/program.json'
import type { Exercise, Rotations, Workout } from '../types'

type Raw = Partial<Exercise> & Pick<Exercise, 'id' | 'name' | 'muscles' | 'tracking' | 'equipment'>

let built: Exercise[] | undefined
/** Built-in exercises, sorted by name (as `GET /library`). */
export function catalog(): Exercise[] {
  built ??= (program.exercises as unknown as Raw[])
    .map((e) => ({
      id: e.id,
      name: e.name,
      description: e.description ?? '',
      cues: e.cues ?? [],
      muscles: { main: e.muscles.main, helps: e.muscles.helps ?? [] },
      tracking: e.tracking,
      perSide: e.perSide ?? false,
      equipment: e.equipment,
      animation: e.animation ?? null,
      status: e.status ?? 'active',
      createdAt: e.createdAt ?? 0,
      updatedAt: e.updatedAt ?? 0,
      builtIn: true,
      ...(e.fr ? { fr: { ...e.fr, ...(e.fr.cues ? { cues: [...e.fr.cues] } : {}) } } : {}),
    }))
    .sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1))
  return built
}

/** The seed workouts, as copied to a new account (`ensure_program`), created at `at` (epoch seconds). */
export function seedWorkouts(at: number): Workout[] {
  return (program.workouts as unknown as Partial<Workout>[])
    .map((w) => ({
      id: w.id!,
      key: w.key!,
      name: w.name!,
      focus: w.focus ?? '',
      notes: w.notes ?? '',
      blocks: (w.blocks ?? []).map((b) => ({ ...b, restSec: b.restSec ?? 0 })),
      addons: w.addons ?? [],
      status: w.status ?? 'active',
      createdAt: at,
      updatedAt: at,
    }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.name < b.name ? -1 : 1))
}

/** The seed rotation (the server's `FIRST_ROTATION`). */
export function seedRotations(): Rotations {
  return { active: 'main', rotations: [{ id: 'main', name: 'Main', order: [...program.rotation.order], pointer: program.rotation.pointer }] }
}
