/**
 * The seated family, on a chair (`anchor: 'pelvis'` with a `chair`): the glutes rest on the seat, the
 * pelvis stays put, the floor is the seat's height below it.
 *
 * Like the floor family, contacts are solved rather than hand-tuned: the seat height under the pelvis
 * comes from the body's own underside (`seatReach`), and the legs reach the floor by two-bone IK onto a
 * fixed spot for the feet, flat on the floor a little ahead of the knees.
 */
import { BONES, CHAIR, seatReach, solve3, type AnimationSpec, type Chair, type Limbs, type Pose } from '@/lib/rig'
import { reach2 } from './floor'

/**
 * Sitting tall, well back on the seat: the glutes just reach the backrest (its front 13 behind the pelvis),
 * the upper back a few cm off it.
 */
export const SEAT: Chair = { at: { z: CHAIR.deep - 13 - 2 * CHAIR.leg - 0.4 } }

/** The feet's spot from the pelvis, forwards: the shins lean a touch forward, knees just behind the toes. */
const FEET_Z = 45
const LEG_OUT = { thigh: 11, shin: 3, foot: 14 }

/**
 * Seated legs for an upper body: knees a little wider than the hips, feet flat on the floor at `FEET_Z`.
 * The seat height depends a little on the thighs (their tops rest on the seat too), so it is solved again
 * until it settles.
 */
export function seatedLegs(upper: Omit<Pose, 'near'> & { near: Partial<Limbs> }, chair: Chair = SEAT): Pose {
  const rad = (d: number) => (d * Math.PI) / 180
  let legs = { thigh: 88, shin: 0 }
  const pose = (): Pose => ({
    ...upper,
    near: { upperArm: 0, forearm: 0, ...upper.near, ...legs, foot: 90, legOut: LEG_OUT.thigh, shinOut: LEG_OUT.shin, footOut: LEG_OUT.foot },
  })
  for (let i = 0; i < 4; i++) {
    const b = solve3(pose())
    const floor = seatReach(b) + (chair.height ?? CHAIR.height)
    // a flat foot's sole is `ankleHeight` under the ankle
    const ankle = { y: floor - BONES.ankleHeight, z: FEET_Z }
    const { upper: thigh, fore: shin } = reach2({ y: b.left.hip.y, z: b.left.hip.z }, ankle, BONES.thigh * Math.cos(rad(LEG_OUT.thigh)), BONES.shin * Math.cos(rad(LEG_OUT.shin)), 'front')
    legs = { thigh, shin }
  }
  return pose()
}

/**
 * The dumbbell press's arms, shared with the standing press: locked out overhead, then the bells down
 * beside the shoulders, elbows out and a little forward, forearms upright under the bells.
 */
export const PRESS_ARMS: { top: Partial<Limbs>; bottom: Partial<Limbs> } = {
  top: { upperArm: 178, forearm: 180, armOut: 14, forearmOut: 6 },
  bottom: { upperArm: 150, forearm: 178, armOut: 78, forearmOut: 4 },
}

const seatedOverheadPress: AnimationSpec = {
  anchor: 'pelvis',
  chair: SEAT,
  dumbbell: { grip: 'pair' },
  keyframes: [
    // sitting tall, ribs down: the torso stays upright through the press
    seatedLegs({ lean: 0, neck: 0, near: PRESS_ARMS.top }),
    seatedLegs({ lean: -2, neck: 0, near: PRESS_ARMS.bottom }),
  ],
  tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
}

export const SEATED: Record<string, AnimationSpec> = {
  'seated-overhead-press': seatedOverheadPress,
}
