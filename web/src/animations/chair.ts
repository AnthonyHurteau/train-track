/**
 * Standing work that uses the chair: the Bulgarian split squat (rear foot on the seat) and the one-arm
 * row (free hand on the seat). The chair is placed from the planted foot (`anchor: 'feet'`), so it stays
 * put on screen while the body moves.
 *
 * As in the floor family, the contacts are solved: the rear leg reaches the seat by two-bone IK from
 * wherever the hip is, at several keyframes so the foot doesn't drift between them.
 */
import { BONES, CHAIR, soleY, solve3, type AnimationSpec, type Chair, type Limbs, type Pose } from '@/lib/rig'
import { reach2 } from './floor'

const rad = (d: number) => (d * Math.PI) / 180

/** Front foot to the rear ankle, forwards: a long split stance. */
const STANCE = 76
/** The rear ankle sits this far above the seat (the top of the foot rests on it) and in from its front edge. */
const ANKLE_ON_SEAT = { up: 6.5, inFromEdge: 4 }
const REAR_OUT = { thigh: 4, shin: 2 }

/**
 * The rear ankle from the front (planted) ankle: behind it, at its own hip's width, on the seat. The front
 * leg is the far one, so the rear leg on the chair stays in view from the 3/4 camera (it hid behind the
 * front leg and trunk the other way round).
 */
const rearFromFront = (frontAnkleX: number) => ({ x: -(BONES.hipHalf + 2) - frontAnkleX, y: -(CHAIR.height + ANKLE_ON_SEAT.up - BONES.ankleHeight), z: -STANCE })

/** The chair behind, facing the same way, its seat's front edge just in front of the rear ankle. */
function splitChair(): Chair {
  const b = solve3(splitPose(0, 20, 4))
  const off = rearFromFront(b.right.ankle.x)
  return { at: { x: off.x, z: off.z - CHAIR.deep + ANKLE_ON_SEAT.inFromEdge }, facing: 0 }
}

const HANG: Partial<Limbs> = { upperArm: 0, forearm: 0, armOut: 8, forearmOut: 7 }

/**
 * A split squat pose: the torso's lean and the front leg's angles; the rear leg is solved so its ankle
 * sits on the seat, the knee below the hip-to-foot line (it drops straight down), the foot pointing back
 * with its top on the seat.
 */
export function splitPose(lean: number, thigh: number, shin: number): Pose {
  const front: Partial<Limbs> = { thigh, shin, foot: 90, legOut: 5, shinOut: 3, footOut: 8 }
  const b = solve3({ lean, neck: -lean * 0.3, near: { ...HANG, upperArm: 0, forearm: 0, ...front } as Limbs })
  const off = rearFromFront(b.right.ankle.x)
  const to = { y: b.right.ankle.y + off.y, z: b.right.ankle.z + off.z }
  const hip = { y: b.left.hip.y, z: b.left.hip.z }
  const l1 = BONES.thigh * Math.cos(rad(REAR_OUT.thigh))
  const l2 = BONES.shin * Math.cos(rad(REAR_OUT.shin))
  // of the two knee solutions, the lower one
  const a = reach2(hip, to, l1, l2, 'front')
  const c = reach2(hip, to, l1, l2, 'back')
  const kneeY = (s: { upper: number }) => hip.y + l1 * Math.cos(rad(s.upper))
  const rear = kneeY(a) >= kneeY(c) ? a : c
  // the rear foot rests back along the seat, toes a touch down; when the rear leg is long (top of the rep)
  // that would point it past what an ankle can, so it stays 40° off the shin, toes on the seat
  const foot = Math.max(-80, rear.fore + 40)
  return {
    lean,
    neck: -lean * 0.3,
    near: { ...HANG, upperArm: 0, forearm: 0, thigh: rear.upper, shin: rear.fore, foot, legOut: REAR_OUT.thigh, shinOut: REAR_OUT.shin, footOut: 0 } as Limbs,
    far: front,
  }
}

const steps = (n: number, pose: (t: number) => Pose): Pose[] => Array.from({ length: n }, (_, i) => pose(i / (n - 1)))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const bulgarianSplitSquat: AnimationSpec = {
  anchor: 'feet',
  plant: 'far',
  chair: splitChair(),
  dumbbell: { grip: 'pair', handle: 'neutral' },
  // tall with the front knee soft, down until the front thigh is about level, the torso leaning a little.
  // The hip drops nearly straight down (the front knee travels forwards as the thigh lowers), so the rear
  // knee bends to about 100° at the bottom, hovering above the floor
  keyframes: steps(5, (t) => splitPose(lerp(6, 20, t), lerp(26, 78, t), lerp(0, -24, t))),
  tempo: { down: 2, pauseBottom: 0.5, up: 1, pauseTop: 0.5 },
}

/** The flat palm's underside sits this far below the wrist (as in the floor family). */
const PALM_BELOW = 3.5
/** One-arm row: the torso nearly level, back flat; the rear (near) leg soft, the front foot a step ahead. */
const ROW = { lean: 78, neck: -10, step: 24 }
const ROW_LEGS: Partial<Limbs> = { thigh: 10, shin: -20, foot: 90, legOut: 5, shinOut: 3, footOut: 10 }

/**
 * The one-arm row's still parts: legs in a staggered stance (the front foot solved level with the rear
 * one), and the free (far) arm straight down to its flat hand on the chair seat. Returns the pose for a
 * rowing (near) arm, and where the chair goes: facing the figure, its seat centred under the free hand.
 */
function rowSetup() {
  const base = (near: Partial<Limbs>, far: Partial<Limbs>): Pose => ({ lean: ROW.lean, neck: ROW.neck, near: { upperArm: 0, forearm: 0, ...ROW_LEGS, ...near } as Limbs, far })
  const b0 = solve3(base({}, {}))
  // front (far) leg: the ankle a step ahead at the rear ankle's height, knee forwards
  const hip = { y: b0.right.hip.y, z: b0.right.hip.z }
  const ankle = { y: b0.left.ankle.y, z: b0.left.ankle.z + ROW.step }
  const leg = reach2(hip, ankle, BONES.thigh * Math.cos(rad(4)), BONES.shin * Math.cos(rad(2)), 'front')
  const farLeg: Partial<Limbs> = { thigh: leg.upper, shin: leg.fore, foot: 90, legOut: 4, shinOut: 2, footOut: 8 }
  // free arm: wrist at the seat (palm on it), the arm nearly straight, elbow soft and back
  const b1 = solve3(base({}, farLeg))
  const floor = Math.max(soleY(b1.left), soleY(b1.right))
  const wristY = floor - CHAIR.height - PALM_BELOW
  const sh = b1.right.shoulder
  const reachLen = BONES.upperArm + BONES.forearm - 1.5
  const dy = wristY - sh.y
  const wrist = { y: wristY, z: sh.z + Math.sqrt(Math.max(0, reachLen * reachLen - dy * dy)) }
  const arm = reach2({ y: sh.y, z: sh.z }, wrist, BONES.upperArm, BONES.forearm, 'back')
  const farArm: Partial<Limbs> = { upperArm: arm.upper, forearm: arm.fore, armOut: 0, forearmOut: 0 }
  const pose = (near: Partial<Limbs>) => base(near, { ...farLeg, ...farArm })
  // the chair: anchored between the ankles (`plant: 'both'`), seat middle under the free wrist
  const b = solve3(pose({}))
  const mid = { x: (b.left.ankle.x + b.right.ankle.x) / 2, z: (b.left.ankle.z + b.right.ankle.z) / 2 }
  const chair: Chair = { at: { x: b.right.wrist.x - mid.x, z: b.right.wrist.z + 8 - mid.z }, facing: 180 }
  return { pose, chair }
}

const row = rowSetup()

/** One-arm row: the elbow pulled up past the torso towards the hip, then the arm hanging straight down. */
const oneArmRow: AnimationSpec = {
  anchor: 'feet',
  hands: 'flat',
  chair: row.chair,
  dumbbell: { grip: 'near', handle: 'neutral' },
  keyframes: [
    row.pose({ upperArm: -76, forearm: 2, armOut: 12, forearmOut: 4 }),
    row.pose({ upperArm: 1, forearm: 1, armOut: 6, forearmOut: 6 }),
  ],
  tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
}

export const CHAIR_FAMILY: Record<string, AnimationSpec> = {
  'bulgarian-split-squat': bulgarianSplitSquat,
  'one-arm-row': oneArmRow,
}
