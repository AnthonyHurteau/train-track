/** Mirrors api/src/model.rs. */
export const MUSCLES = [
  'chest', 'frontDelts', 'sideDelts', 'rearDelts', 'triceps', 'biceps', 'forearmFlexors', 'forearmExtensors',
  'grip', 'traps', 'lats', 'upperBack', 'lowerBack', 'abs', 'obliques', 'hipFlexors', 'quads', 'glutes',
  'hamstrings', 'calves', 'cardio',
] as const
export type Muscle = (typeof MUSCLES)[number]
export type Tracking = 'reps' | 'time'
export type Equipment = 'dumbbell' | 'bodyweight' | 'bike' | 'gripper'
export type Status = 'active' | 'draft'
export type BlockKind = 'warmup' | 'main' | 'finisher'

export interface Exercise {
  id: string
  name: string
  description: string
  cues: string[]
  muscles: { main: Muscle[]; helps: Muscle[] }
  tracking: Tracking
  perSide: boolean
  equipment: Equipment
  animation: Record<string, unknown> | null
  status: Status
  createdAt: number
  updatedAt: number
}

export interface Tempo {
  down: number
  pauseBottom: number
  up: number
  pauseTop: number
}

export interface BlockItem {
  exerciseId: string
  repMin?: number
  repMax?: number
  toFailure?: boolean
  durationSec?: number
  tempo?: Tempo
  restSec?: number
  note?: string
}

export interface Block {
  kind: BlockKind
  rounds: number
  restSec: number
  items: BlockItem[]
}

export interface Workout {
  id: string
  key: string
  name: string
  focus: string
  notes: string
  blocks: Block[]
  addons: string[]
  status: Status
  createdAt: number
  updatedAt: number
}

export interface Rotation {
  order: string[]
  pointer: number
}

export interface Library {
  exercises: Exercise[]
  workouts: Workout[]
  rotation: Rotation
}

/** Body for create/update: server-owned fields are ignored, so they may be omitted. */
export type ExerciseInput = Omit<Exercise, 'id' | 'createdAt' | 'updatedAt'>
export type WorkoutInput = Omit<Workout, 'id' | 'createdAt' | 'updatedAt'>
