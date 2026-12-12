/**
 * The stationary bike: sitting on the saddle (`anchor: 'pelvis'`, `bike`), hands on the bar, pedalling a
 * continuous loop (`loop`). Contacts are solved: the legs by two-bone IK onto the pedals at each crank
 * angle, the arms onto the bar's grips.
 */
import { BIKE, BONES, bikeFloor, pedalAt, solve3, type AnimationSpec, type Limbs, type Pose } from '@/lib/rig'
import { reach2 } from './floor'

const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/** Sitting up a little forward, looking ahead. */
const LEAN = 24
const NECK = -14
/** The ankle from the pedal: above and behind it, the ball of the foot on the pedal, toes a touch down. */
const ANKLE_FROM_PEDAL = { up: 6, back: 9 }
const FOOT = 80
const LEG_OUT = { thigh: 3, shin: 3 }

/** The bike pose at a crank angle (the near pedal's, degrees from straight up, forwards). */
export function bikePose(crank: number): Pose {
  const base: Pose = { lean: LEAN, neck: NECK, near: { upperArm: 0, forearm: 0, thigh: 80, shin: 0, foot: FOOT }, crank }
  const b = solve3(base)
  const leg = (side: 1 | -1, angle: number): Partial<Limbs> => {
    const p = pedalAt(b, angle, side)
    const hip = side === -1 ? b.left.hip : b.right.hip
    const ankle = { y: p.y - ANKLE_FROM_PEDAL.up, z: p.z - ANKLE_FROM_PEDAL.back }
    const r = reach2({ y: hip.y, z: hip.z }, ankle, BONES.thigh * Math.cos(rad(LEG_OUT.thigh)), BONES.shin * Math.cos(rad(LEG_OUT.shin)), 'front')
    return { thigh: r.upper, shin: r.fore, foot: FOOT, legOut: LEG_OUT.thigh, shinOut: LEG_OUT.shin, footOut: 4 }
  }
  // arms: the wrists just behind the grips (the fists round the bar), palms down, elbows soft
  const floor = bikeFloor(b)
  const sh = b.left.shoulder
  const grip = { x: -BIKE.bar.half + 3, y: floor - BIKE.bar.h, z: BIKE.bar.z }
  const d = Math.hypot(grip.y - sh.y, grip.z - sh.z)
  const wrist = { y: grip.y - ((grip.y - sh.y) / d) * BONES.hand, z: grip.z - ((grip.z - sh.z) / d) * BONES.hand }
  const arm = reach2({ y: sh.y, z: sh.z }, wrist, BONES.upperArm, BONES.forearm, 'back')
  const out = deg(Math.asin(Math.max(-1, Math.min(1, -(grip.x - sh.x) / (BONES.upperArm + BONES.forearm)))))
  const arms: Partial<Limbs> = { upperArm: arm.upper, forearm: arm.fore, armOut: out, forearmOut: out, twist: -90 }
  return { lean: LEAN, neck: NECK, crank, near: { ...(base.near as Limbs), ...arms, ...leg(-1, crank) } as Limbs, far: leg(1, crank + 180) }
}

/** Steps round the crank: the last the same as the first, so the loop runs on without a seam. */
const STEPS = 16

const bike: AnimationSpec = {
  anchor: 'pelvis',
  bike: true,
  loop: 1.2,
  keyframes: Array.from({ length: STEPS + 1 }, (_, i) => bikePose((360 * i) / STEPS)),
  tempo: { down: 1.2, pauseBottom: 0, up: 0, pauseTop: 0 },
}

export const BIKE_FAMILY: Record<string, AnimationSpec> = { bike }
