import type { Muscle } from './types'

export const MUSCLE_LABEL: Record<Muscle, string> = {
  chest: 'Chest',
  frontDelts: 'Front shoulders',
  sideDelts: 'Side shoulders',
  rearDelts: 'Rear shoulders',
  triceps: 'Triceps',
  biceps: 'Biceps',
  forearmFlexors: 'Front forearm',
  forearmExtensors: 'Back forearm',
  grip: 'Grip',
  traps: 'Traps',
  lats: 'Lats',
  upperBack: 'Upper back',
  lowerBack: 'Lower back',
  abs: 'Abs',
  obliques: 'Obliques',
  hipFlexors: 'Hip flexors',
  quads: 'Quads',
  glutes: 'Glutes',
  hamstrings: 'Hamstrings',
  calves: 'Calves',
  cardio: 'Heart & lungs',
}

/** Groups for filters and the muscle picker. */
export const MUSCLE_GROUPS: { label: string; muscles: Muscle[] }[] = [
  { label: 'Push', muscles: ['chest', 'frontDelts', 'sideDelts', 'triceps'] },
  { label: 'Pull', muscles: ['lats', 'upperBack', 'rearDelts', 'traps', 'biceps'] },
  { label: 'Legs', muscles: ['quads', 'glutes', 'hamstrings', 'calves'] },
  { label: 'Core', muscles: ['abs', 'obliques', 'lowerBack', 'hipFlexors'] },
  { label: 'Forearms', muscles: ['forearmFlexors', 'forearmExtensors', 'grip'] },
  { label: 'Cardio', muscles: ['cardio'] },
]
