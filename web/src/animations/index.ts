/**
 * Built-in animations, used when an exercise has none of its own (format: lib/rig.ts).
 *
 * Keyframes run from where the lowering (eccentric) phase starts to the stretched position: a curl
 * starts curled, a press starts locked out, a squat starts standing. Tempo `down` plays first→last,
 * `up` plays it back. Angles are in the world, not relative to the torso: an arm at 0 hangs straight
 * down whatever the lean.
 */
import type { AnimationSpec, Limbs } from '@/lib/rig'
import { BIKE_FAMILY } from './bike'
import { CHAIR_FAMILY } from './chair'
import { FLOOR } from './floor'
import { PRESS_ARMS, SEATED } from './seated'

/** Standing legs, feet hip-width, toes slightly out. */
const STAND: Pick<Limbs, 'thigh' | 'shin' | 'foot' | 'legOut' | 'shinOut' | 'footOut'> = { thigh: 0, shin: 0, foot: 90, legOut: 4, shinOut: 1, footOut: 10 }
/** Soft-kneed hip hinge (Romanian deadlift bottom, bent-over rows). */
const HINGE_LEGS: Pick<Limbs, 'thigh' | 'shin' | 'foot' | 'legOut' | 'shinOut' | 'footOut'> = { thigh: 18, shin: -4, foot: 90, legOut: 5, shinOut: 2, footOut: 8 }

const gobletSquat: AnimationSpec = {
  anchor: 'feet',
  dumbbell: { grip: 'goblet' },
  keyframes: [
    {
      lean: 4, neck: -4,
      near: { upperArm: 22, forearm: 158, thigh: 2, shin: -1, foot: 90, armOut: -10, forearmOut: -11, legOut: 6, shinOut: 6, footOut: 18 },
    },
    {
      lean: 18, neck: -14,
      near: { upperArm: 18, forearm: 156, thigh: 50, shin: -22, foot: 90, armOut: -10, forearmOut: -11, legOut: 12, shinOut: 0, footOut: 18 },
    },
    {
      lean: 33, neck: -26,
      near: { upperArm: 12, forearm: 150, thigh: 84, shin: -36, foot: 90, armOut: -8, forearmOut: -13, legOut: 18, shinOut: -6, footOut: 18 },
    },
  ],
  tempo: { down: 3, pauseBottom: 1, up: 1, pauseTop: 0 },
}

const bicepsCurl: AnimationSpec = {
  anchor: 'feet',
  dumbbell: { grip: 'pair' },
  keyframes: [
    { lean: 0, neck: 0, near: { ...STAND, upperArm: 8, forearm: 145, armOut: 7, forearmOut: 4 } },
    { lean: 0, neck: 0, near: { ...STAND, upperArm: 2, forearm: 6, armOut: 7, forearmOut: 6 } },
  ],
  tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
}

const hammerCurl: AnimationSpec = { ...bicepsCurl, dumbbell: { grip: 'pair', handle: 'neutral' } }

const lateralRaise: AnimationSpec = {
  anchor: 'feet',
  dumbbell: { grip: 'pair', handle: 'neutral' },
  keyframes: [
    { lean: 3, neck: 0, near: { ...STAND, upperArm: 10, forearm: 20, armOut: 84, forearmOut: 80 } },
    { lean: 3, neck: 0, near: { ...STAND, upperArm: 6, forearm: 12, armOut: 10, forearmOut: 8 } },
  ],
  tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
}

const standingOverheadPress: AnimationSpec = {
  anchor: 'feet',
  dumbbell: { grip: 'pair' },
  keyframes: [
    // locked out overhead, then the bells down beside the shoulders (same arms as the seated press)
    { lean: 0, neck: 0, near: { ...STAND, upperArm: 0, forearm: 0, ...PRESS_ARMS.top } },
    { lean: -2, neck: 0, near: { ...STAND, upperArm: 0, forearm: 0, ...PRESS_ARMS.bottom } },
  ],
  tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
}

const farmerHold: AnimationSpec = {
  anchor: 'feet',
  dumbbell: { grip: 'pair', handle: 'neutral' },
  // a hold: just the brace and breath, so it still reads as alive
  keyframes: [
    { lean: 0, neck: 0, near: { ...STAND, upperArm: 0, forearm: 0, armOut: 9, forearmOut: 9 } },
    { lean: 1.5, neck: -1, near: { ...STAND, upperArm: 0, forearm: 0, armOut: 8, forearmOut: 8 } },
  ],
  tempo: { down: 2, pauseBottom: 0.5, up: 2, pauseTop: 0.5 },
}

const singleLegCalfRaise: AnimationSpec = {
  anchor: 'feet',
  plant: 'near',
  dumbbell: { grip: 'near', handle: 'neutral' },
  keyframes: [
    { lean: 1, neck: 0, near: { ...STAND, upperArm: 0, forearm: 0, armOut: 6, forearmOut: 6, foot: 52 }, far: { thigh: 6, shin: -52, foot: 44, legOut: 3, shinOut: 3, upperArm: 30, forearm: 70, armOut: 20 } },
    { lean: 1, neck: 0, near: { ...STAND, upperArm: 0, forearm: 0, armOut: 6, forearmOut: 6, foot: 90 }, far: { thigh: 6, shin: -52, foot: 44, legOut: 3, shinOut: 3, upperArm: 30, forearm: 70, armOut: 20 } },
  ],
  tempo: { down: 2, pauseBottom: 1, up: 1, pauseTop: 1 },
}

const romanianDeadlift: AnimationSpec = {
  anchor: 'feet',
  dumbbell: { grip: 'pair' },
  keyframes: [
    { lean: 0, neck: 0, near: { ...STAND, thigh: 2, shin: -1, upperArm: 0, forearm: 0, armOut: 5, forearmOut: 5 } },
    { lean: 40, neck: -6, near: { ...STAND, thigh: 10, shin: -3, upperArm: 0, forearm: 0, armOut: 4, forearmOut: 4 } },
    { lean: 74, neck: -12, near: { ...HINGE_LEGS, upperArm: 0, forearm: 0, armOut: 3, forearmOut: 3 } },
  ],
  tempo: { down: 3, pauseBottom: 0, up: 1, pauseTop: 1 },
}

const reverseLunge: AnimationSpec = {
  anchor: 'feet',
  plant: 'near',
  dumbbell: { grip: 'pair', handle: 'neutral' },
  keyframes: [
    { lean: 0, neck: 0, near: { ...STAND, upperArm: 0, forearm: 0, armOut: 7, forearmOut: 7 } },
    {
      lean: 4, neck: 0,
      near: { ...STAND, thigh: 40, shin: 4, upperArm: 0, forearm: 0, armOut: 7, forearmOut: 7 },
      far: { thigh: -22, shin: -60, foot: 60 },
    },
    {
      lean: 8, neck: 0,
      near: { ...STAND, thigh: 86, shin: 10, upperArm: 0, forearm: 0, armOut: 7, forearmOut: 7 },
      far: { thigh: -6, shin: -98, foot: 46 },
    },
  ],
  tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
}

const bentOverRow: AnimationSpec = {
  anchor: 'feet',
  dumbbell: { grip: 'pair', handle: 'neutral' },
  keyframes: [
    // elbows driven back past the torso, then arms hanging straight down
    { lean: 62, neck: -14, near: { ...HINGE_LEGS, thigh: 24, shin: -8, upperArm: -62, forearm: 4, armOut: 12, forearmOut: 4 } },
    { lean: 62, neck: -14, near: { ...HINGE_LEGS, thigh: 24, shin: -8, upperArm: 2, forearm: 2, armOut: 6, forearmOut: 6 } },
  ],
  tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
}

const rearDeltFly: AnimationSpec = {
  anchor: 'feet',
  dumbbell: { grip: 'pair', handle: 'neutral' },
  keyframes: [
    { lean: 64, neck: -14, near: { ...HINGE_LEGS, thigh: 24, shin: -8, upperArm: 4, forearm: 14, armOut: 80, forearmOut: 74 } },
    { lean: 64, neck: -14, near: { ...HINGE_LEGS, thigh: 24, shin: -8, upperArm: 4, forearm: 12, armOut: 10, forearmOut: 8 } },
  ],
  tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
}

/** The free arm on one-arm wrist work: hanging relaxed. */
const FREE_ARM: Partial<Limbs> = { upperArm: 2, forearm: 8, armOut: 8, forearmOut: 6 }

/**
 * Hammer tilts: arm hanging, the bell held at one end and sticking out in front; only the wrist moves,
 * tilting the front end down (towards the little finger), then up (towards the thumb).
 */
const hammerTilt: AnimationSpec = {
  anchor: 'feet',
  dumbbell: { grip: 'near', handle: 'end' },
  keyframes: [
    { lean: 0, neck: -4, near: { ...STAND, upperArm: 0, forearm: 0, armOut: 8, forearmOut: 8, wristDev: 22 }, far: FREE_ARM },
    { lean: 0, neck: -4, near: { ...STAND, upperArm: 0, forearm: 0, armOut: 8, forearmOut: 8, wristDev: -32 }, far: FREE_ARM },
  ],
  tempo: { down: 2, pauseBottom: 0.5, up: 1.5, pauseTop: 0.5 },
}

/**
 * Wrist rotations: elbow tucked at the side and bent 90°, the bell held at one end standing up like a
 * hammer; the forearm turns it out flat (supination), then back up.
 */
const wristRotation: AnimationSpec = {
  anchor: 'feet',
  views: ['front', 'quarter'],
  dumbbell: { grip: 'near', handle: 'end' },
  keyframes: [
    { lean: 0, neck: -4, near: { ...STAND, upperArm: 4, forearm: 90, armOut: 6, forearmOut: 2, twist: 0 }, far: FREE_ARM },
    { lean: 0, neck: -4, near: { ...STAND, upperArm: 4, forearm: 90, armOut: 6, forearmOut: 2, twist: 45 }, far: FREE_ARM },
    { lean: 0, neck: -4, near: { ...STAND, upperArm: 4, forearm: 90, armOut: 6, forearmOut: 2, twist: 88 }, far: FREE_ARM },
  ],
  tempo: { down: 2, pauseBottom: 0.5, up: 2, pauseTop: 0.5 },
}

export const BUILT_IN: Record<string, AnimationSpec> = {
  'hammer-tilt': hammerTilt,
  'wrist-rotation': wristRotation,
  'goblet-squat': gobletSquat,
  'biceps-curl': bicepsCurl,
  'hammer-curl': hammerCurl,
  'lateral-raise': lateralRaise,
  'standing-overhead-press': standingOverheadPress,
  'farmer-hold': farmerHold,
  'single-leg-calf-raise': singleLegCalfRaise,
  'romanian-deadlift': romanianDeadlift,
  'reverse-lunge': reverseLunge,
  'bent-over-row': bentOverRow,
  'rear-delt-fly': rearDeltFly,
  ...FLOOR,
  ...SEATED,
  ...CHAIR_FAMILY,
  ...BIKE_FAMILY,
}

/** The exercise's own animation if it looks like a spec, else the built-in one. */
export function animationFor(ex: { id: string; animation: Record<string, unknown> | null }): AnimationSpec | undefined {
  const own = ex.animation as Partial<AnimationSpec> | null
  if (own && (own.anchor === 'feet' || own.anchor === 'pelvis' || own.anchor === 'floor') && Array.isArray(own.keyframes) && own.keyframes.length > 0) return own as AnimationSpec
  return BUILT_IN[ex.id]
}
