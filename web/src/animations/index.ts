/**
 * Built-in animations, used when an exercise has none of its own.
 * Phase 4 starts with one, for approval; the rest follow the same format (see lib/rig.ts).
 */
import type { AnimationSpec } from '@/lib/rig'

const gobletSquat: AnimationSpec = {
  views: ['side', 'front'],
  anchor: 'feet',
  dumbbell: { grip: 'goblet' },
  keyframes: [
    {
      lean: 4, neck: -4,
      near: { upperArm: 22, forearm: 158, thigh: 2, shin: -1, foot: 90, armOut: -10, forearmOut: -15, legOut: 6, shinOut: 6, footOut: 18 },
    },
    {
      lean: 18, neck: -14,
      near: { upperArm: 18, forearm: 156, thigh: 50, shin: -22, foot: 90, armOut: -10, forearmOut: -15, legOut: 12, shinOut: 0, footOut: 18 },
    },
    {
      lean: 33, neck: -26,
      near: { upperArm: 12, forearm: 150, thigh: 84, shin: -36, foot: 90, armOut: -8, forearmOut: -17, legOut: 18, shinOut: -6, footOut: 18 },
    },
  ],
  tempo: { down: 3, pauseBottom: 1, up: 1, pauseTop: 0 },
}

export const BUILT_IN: Record<string, AnimationSpec> = { 'goblet-squat': gobletSquat }

/** The exercise's own animation if it looks like a spec, else the built-in one. */
export function animationFor(ex: { id: string; animation: Record<string, unknown> | null }): AnimationSpec | undefined {
  const own = ex.animation as Partial<AnimationSpec> | null
  if (own && (own.anchor === 'feet' || own.anchor === 'pelvis') && Array.isArray(own.keyframes) && own.keyframes.length > 0) return own as AnimationSpec
  return BUILT_IN[ex.id]
}
