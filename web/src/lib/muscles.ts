import type { Muscle } from './types'
import { t } from './i18n'

/** Every muscle, in the order the pickers list them. */
export const MUSCLES: Muscle[] = [
  'chest', 'frontDelts', 'sideDelts', 'rearDelts', 'triceps', 'biceps', 'forearmFlexors', 'forearmExtensors', 'grip', 'traps',
  'lats', 'upperBack', 'lowerBack', 'abs', 'obliques', 'hipFlexors', 'quads', 'glutes', 'hamstrings', 'calves', 'cardio',
]

/** A muscle's name in the current language. */
export const muscleLabel = (m: Muscle) => t(`muscle.${m}`)

/** Groups for filters and the muscle picker. */
export type MuscleGroup = 'push' | 'pull' | 'legs' | 'core' | 'forearms' | 'cardio'
export const MUSCLE_GROUPS: { id: MuscleGroup; muscles: Muscle[] }[] = [
  { id: 'push', muscles: ['chest', 'frontDelts', 'sideDelts', 'triceps'] },
  { id: 'pull', muscles: ['lats', 'upperBack', 'rearDelts', 'traps', 'biceps'] },
  { id: 'legs', muscles: ['quads', 'glutes', 'hamstrings', 'calves'] },
  { id: 'core', muscles: ['abs', 'obliques', 'lowerBack', 'hipFlexors'] },
  { id: 'forearms', muscles: ['forearmFlexors', 'forearmExtensors', 'grip'] },
  { id: 'cardio', muscles: ['cardio'] },
]

/** A group's name in the current language. */
export const groupLabel = (g: MuscleGroup) => t(`group.${g}`)
