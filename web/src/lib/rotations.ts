/** Helpers for editing rotations (the server applies the changes: `PUT /rotations/:id` and co.). */
import type { Rotations } from './types'
import { t } from './i18n'

export const MAX_ROTATIONS = 10
export const MAX_ROTATION_NAME = 40
/** Workouts in one rotation. */
export const MAX_ROTATION_LENGTH = 14

/** A fresh id (the API wants `[a-z0-9-]`, unique in the set). */
export function newRotationId(set: Rotations, random: () => number = Math.random): string {
  for (;;) {
    const id = `r${Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0')}`
    if (!set.rotations.some((r) => r.id === id)) return id
  }
}

/** "Rotation 2", "Rotation 3"… (in the app's language): the first name not taken. */
export function newRotationName(set: Rotations): string {
  const taken = new Set(set.rotations.map((r) => r.name.toLowerCase()))
  for (let n = set.rotations.length + 1; ; n++) {
    const name = t('rotation.defaultName', { n })
    if (!taken.has(name.toLowerCase())) return name
  }
}

/** The name as the API takes it (trimmed), or '' when it can't be used. */
export function cleanName(name: string): string {
  const n = name.trim()
  return n && [...n].length <= MAX_ROTATION_NAME ? n : ''
}
