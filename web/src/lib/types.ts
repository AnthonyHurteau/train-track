/** Mirrors api/src/model.rs. */
export const MUSCLES = [
  'chest', 'frontDelts', 'sideDelts', 'rearDelts', 'triceps', 'biceps', 'forearmFlexors', 'forearmExtensors',
  'grip', 'traps', 'lats', 'upperBack', 'lowerBack', 'abs', 'obliques', 'hipFlexors', 'quads', 'glutes',
  'hamstrings', 'calves', 'cardio',
] as const
export type Muscle = (typeof MUSCLES)[number]
export type Tracking = 'reps' | 'time'
export type Equipment = 'dumbbell' | 'bodyweight' | 'bike' | 'gripper'
type Status = 'active' | 'draft'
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
  /** From the built-in catalog, the same for everyone (can't be deleted). Server-set. */
  builtIn?: boolean
  /** A built-in this user has changed: "Reset" brings back the catalog's version. Server-set. */
  edited?: boolean
  /**
   * A built-in's words in French (the catalog's), for the fields the user hasn't changed: a changed one reads
   * as typed in every language. Shown through `lib/exercise-text`. Server-set.
   */
  fr?: ExerciseWords
}

export interface ExerciseWords {
  name?: string
  description?: string
  cues?: string[]
}

export interface Tempo {
  down: number
  pauseBottom: number
  up: number
  pauseTop: number
}

/** What the coach suggests for an exercise in a workout (written with `pnpm coach`). */
export interface CoachHint {
  text: string
  /** One dumbbell. The hint is over once a set was logged at it in a session started after `since`. */
  weightKg?: number
  /** When it was given, epoch seconds. */
  since: number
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
  hint?: CoachHint
}

export interface Block {
  kind: BlockKind
  rounds: number
  restSec: number
  /** Rest before the next block; absent = `defaultRestAfter` (session-plan). */
  restAfterSec?: number
  items: BlockItem[]
}

export interface WorkoutWords {
  name?: string
  focus?: string
  notes?: string
}

export interface Workout {
  id: string
  key: string
  name: string
  focus: string
  notes: string
  /** Its words in French, for the fields that have some. Shown through `lib/workout-text`. */
  fr?: WorkoutWords
  blocks: Block[]
  addons: string[]
  status: Status
  createdAt: number
  updatedAt: number
}

/** One named cycle of workouts. */
export interface Rotation {
  id: string
  name: string
  /** Workout ids; repeats allowed (A, B, C, B). */
  order: string[]
  /** Index of the next workout in `order`. */
  pointer: number
}

/** A user's rotations; Home follows the active one, and finishing its next workout moves it on. */
export interface Rotations {
  /** Empty when there are no rotations yet. */
  active: string
  rotations: Rotation[]
}

export interface Library {
  exercises: Exercise[]
  workouts: Workout[]
  rotations: Rotations
}

/** Body for create/update: server-owned fields are ignored, so they may be omitted. */
export type ExerciseInput = Omit<Exercise, 'id' | 'createdAt' | 'updatedAt' | 'builtIn' | 'edited' | 'fr'>
export type WorkoutInput = Omit<Workout, 'id' | 'createdAt' | 'updatedAt'>

// ── Tracking (api/src/tracking.rs) ─────────────────────────────────────────

export type Side = 'left' | 'right'

export interface LoggedSet {
  /** 1-based round of the block. */
  round: number
  reps?: number
  durationSec?: number
  /** One dumbbell. */
  weightKg?: number
  platesPerSide?: number[]
  /** A fixed (non-modular) dumbbell of `weightKg`, not built from plates. */
  fixed?: boolean
  difficulty?: number
  side?: Side
  skipped?: boolean
}

export interface LogEntry {
  exerciseId: string
  block: number
  sets: LoggedSet[]
}

export interface SessionLog {
  id: string
  workoutId: string
  workoutKey: string
  workoutName: string
  startedAt: number
  endedAt: number
  entries: LogEntry[]
}

export interface PlateInventory {
  handleKg: number
  collarsKg: number
  dumbbells: number
  plates: { kg: number; count: number }[]
  /** Fixed (non-modular) dumbbells: each weight and how many you own. */
  fixed?: { kg: number; count: number }[]
  /** The version, set by the server on each save (none before the first); sent back, it must still be the stored one. */
  updatedAt?: number
}
