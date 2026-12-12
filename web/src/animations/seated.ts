/**
 * The seated family, on a chair (`anchor: 'pelvis'` with a `chair`): the glutes rest on the seat, the
 * pelvis stays put, the floor is the seat's height below it.
 *
 * Like the floor family, contacts are solved rather than hand-tuned: the seat height under the pelvis
 * comes from the body's own underside (`seatReach`), and the legs reach the floor by two-bone IK onto a
 * fixed spot for the feet, flat on the floor a little ahead of the knees.
 */
import { BONES, CHAIR, PROFILES, sampleProfile, seatReach, solve3, type AnimationSpec, type Chair, type Limbs, type Pose } from '@/lib/rig'
import { bisect, reach2 } from './floor'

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
export function seatedLegs(upper: Omit<Pose, 'near'> & { near: Partial<Limbs> }, chair: Chair = SEAT, out: typeof LEG_OUT = LEG_OUT): Pose {
  const rad = (d: number) => (d * Math.PI) / 180
  let legs = { thigh: 88, shin: 0 }
  const pose = (): Pose => ({
    ...upper,
    near: { upperArm: 0, forearm: 0, ...upper.near, ...legs, foot: 90, legOut: out.thigh, shinOut: out.shin, footOut: out.foot },
  })
  for (let i = 0; i < 4; i++) {
    const b = solve3(pose())
    const floor = seatReach(b) + (chair.height ?? CHAIR.height)
    // a flat foot's sole is `ankleHeight` under the ankle
    const ankle = { y: floor - BONES.ankleHeight, z: FEET_Z }
    const { upper: thigh, fore: shin } = reach2({ y: b.left.hip.y, z: b.left.hip.z }, ankle, BONES.thigh * Math.cos(rad(out.thigh)), BONES.shin * Math.cos(rad(out.shin)), 'front')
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

const deg = (r: number) => (r * 180) / Math.PI
/** Knees well apart for wrist work, so the two bells held past them clear each other. */
const WIDE_KNEES = { thigh: 19, shin: 6, foot: 18 }

/**
 * Forearms resting along the tops of the thighs, wrists `past` beyond the knees (wrist work): the
 * torso leans forwards until the upper arms just reach the elbows' spot on the thighs. `hand` sets the
 * forearm's twist and the wrist.
 */
export function forearmsOnThighs(hand: Pick<Limbs, 'twist' | 'wrist' | 'wristDev'>, past = 5, neck = -22): Pose {
  const legsFor = (lean: number, near: Partial<Limbs> = {}) => seatedLegs({ lean, neck, near }, SEAT, WIDE_KNEES)
  const arms = (lean: number) => {
    const b = solve3(legsFor(lean))
    const s = b.left
    const along = { x: s.knee.x - s.hip.x, y: s.knee.y - s.hip.y, z: s.knee.z - s.hip.z }
    const L = Math.hypot(along.x, along.y, along.z)
    const u = { x: along.x / L, y: along.y / L, z: along.z / L }
    // the thigh's top, then the forearm's own radius above it
    const top = (t: number) => {
      const { r, s: off } = sampleProfile(PROFILES.thigh, t)
      const lift = r + off + sampleProfile(PROFILES.forearm, 0.5).r
      return { x: s.hip.x + along.x * t, y: s.hip.y + along.y * t - lift, z: s.hip.z + along.z * t }
    }
    const tw = 1 + past / L
    const w = top(Math.min(1, tw))
    const wrist = { x: w.x + u.x * Math.max(0, past), y: w.y, z: w.z + u.z * Math.max(0, past) }
    const elbow = { x: wrist.x - u.x * BONES.forearm, y: wrist.y - u.y * BONES.forearm + 1.5, z: wrist.z - u.z * BONES.forearm }
    return { b, wrist, elbow }
  }
  // the lean where the upper arm (shoulder → elbow) is exactly its length
  const gap = (lean: number) => {
    const { b, elbow } = arms(lean)
    const sh = b.left.shoulder
    return Math.hypot(elbow.x - sh.x, elbow.y - sh.y, elbow.z - sh.z) - BONES.upperArm
  }
  const lean = bisect(gap, 0, 60)
  const { b, wrist, elbow } = arms(lean)
  const sh = b.left.shoulder
  const dir = (a: typeof sh, c: typeof sh, l: number) => ({ deg: deg(Math.atan2(c.z - a.z, c.y - a.y)), out: deg(Math.asin(-(c.x - a.x) / l)) })
  const ua = dir(sh, elbow, BONES.upperArm)
  const fa = dir(elbow, wrist, BONES.forearm)
  return legsFor(lean, { upperArm: ua.deg, armOut: ua.out, forearm: fa.deg, forearmOut: fa.out, ...hand })
}

/** Wrist curl: palms up, the bells curled up, then lowered as far as the wrists bend back. */
const wristCurl: AnimationSpec = {
  anchor: 'pelvis',
  frame: 'hands',
  views: ['side', 'front'],
  chair: SEAT,
  dumbbell: { grip: 'pair', handle: 'neutral' },
  keyframes: [forearmsOnThighs({ twist: 88, wrist: 48 }), forearmsOnThighs({ twist: 88, wrist: -58 })],
  tempo: { down: 2, pauseBottom: 0.5, up: 1, pauseTop: 0.5 },
}

/** Reverse wrist curl: palms down, the backs of the hands lifted, then the bells lowered. */
const reverseWristCurl: AnimationSpec = {
  anchor: 'pelvis',
  frame: 'hands',
  views: ['side', 'front'],
  chair: SEAT,
  dumbbell: { grip: 'pair', handle: 'neutral' },
  keyframes: [forearmsOnThighs({ twist: -88, wrist: -46 }), forearmsOnThighs({ twist: -88, wrist: 50 })],
  tempo: { down: 2, pauseBottom: 0.5, up: 1, pauseTop: 0.5 },
}

/**
 * Both hands on one bell overhead: the forearm's swing out (`forearmOut`) that brings the near hand to
 * `x` from the body's middle (the far hand mirrors it), for the given upper arm and forearm angles.
 */
export function handsTogether(arm: Pick<Limbs, 'upperArm' | 'armOut' | 'forearm'>, x = 3.4): Partial<Limbs> {
  const at = (out: number) => solve3({ lean: 0, neck: 0, near: { thigh: 0, shin: 0, foot: 90, ...arm, forearmOut: out } }).left.hand.x + x
  return { ...arm, forearmOut: bisect(at, -80, 40) }
}

/**
 * Overhead triceps extension: one bell upright in both hands (the hands cup the top head), elbows pointing
 * up beside the head; only the forearms move, from locked out overhead to the bell behind the neck.
 */
const overheadTricepsExtension: AnimationSpec = {
  anchor: 'pelvis',
  chair: SEAT,
  dumbbell: { grip: 'goblet' },
  keyframes: [
    seatedLegs({ lean: 0, neck: 0, near: handsTogether({ upperArm: 177, armOut: -10, forearm: 184 }) }),
    seatedLegs({ lean: 0, neck: 0, near: handsTogether({ upperArm: 168, armOut: -4, forearm: 238 }) }),
    seatedLegs({ lean: 0, neck: 2, near: handsTogether({ upperArm: 166, armOut: 2, forearm: 298 }) }),
  ],
  tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
}

/**
 * Gripper: sitting, the near forearm forwards with the elbow by the side, thumb up, a hand gripper in the
 * fist: squeezed shut, held, then let open under control. The free hand rests on its thigh.
 */
const GRIP_ARM: Partial<Limbs> = { upperArm: 8, armOut: 10, forearm: 78, forearmOut: 4, twist: 0 }
const RESTING: Partial<Limbs> = { upperArm: 12, armOut: 8, forearm: 62, forearmOut: 6 }
const gripper: AnimationSpec = {
  anchor: 'pelvis',
  frame: 'hands',
  chair: SEAT,
  gripper: true,
  keyframes: [
    seatedLegs({ lean: 4, neck: -10, near: { ...GRIP_ARM, fingers: 0 }, far: RESTING }),
    seatedLegs({ lean: 4, neck: -10, near: { ...GRIP_ARM, fingers: 1 }, far: RESTING }),
  ],
  tempo: { down: 1.5, pauseBottom: 0.3, up: 0.8, pauseTop: 0.8 },
}

export const SEATED: Record<string, AnimationSpec> = {
  gripper,
  'seated-overhead-press': seatedOverheadPress,
  'overhead-triceps-extension': overheadTricepsExtension,
  'wrist-curl': wristCurl,
  'reverse-wrist-curl': reverseWristCurl,
}
