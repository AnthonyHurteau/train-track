/**
 * The floor family: push-up, plank, side plank, floor press, dead bug (`anchor: 'floor'`).
 *
 * Lying and planking poses have to touch the floor where they should (hands and toes, forearms and toes,
 * the back and the soles) and nowhere else, so rather than hand-tuned angles they are solved: the body
 * angle by bisection until two contacts sit level, the arms by two-bone IK onto a fixed spot on the floor.
 * Angles follow lib/rig.ts: world angles in the sagittal plane, `lean` past 90 tips the torso down.
 */
import { reachOf, solve3, type AnimationSpec, type Body3, type Contact, type Limbs, type Pose } from '@/lib/rig'

/** Bisection for the x in [lo, hi] where f crosses zero (f(lo) and f(hi) on opposite sides). */
export function bisect(f: (x: number) => number, lo: number, hi: number, iters = 40): number {
  let flo = f(lo)
  for (let i = 0; i < iters; i++) {
    const m = (lo + hi) / 2
    const fm = f(m)
    if (Math.sign(fm) === Math.sign(flo)) [lo, flo] = [m, fm]
    else hi = m
  }
  return (lo + hi) / 2
}

const deg = (r: number) => (r * 180) / Math.PI
const rad = (d: number) => (d * Math.PI) / 180

/**
 * Two-bone IK in the sagittal plane: the upper arm and forearm angles that put the wrist at `to` (y, z)
 * from the shoulder `from`. `out` angles shorten each bone's sagittal reach by cos(out). `elbow: 'back'`
 * keeps the elbow towards -z (towards the feet in a push-up).
 */
export function reach2(
  from: { y: number; z: number },
  to: { y: number; z: number },
  l1: number,
  l2: number,
  elbow: 'back' | 'front',
): { upper: number; fore: number } {
  const dy = to.y - from.y
  const dz = to.z - from.z
  const d = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, Math.hypot(dy, dz)))
  const phi = Math.atan2(dz, dy)
  const a = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))
  const pick = [phi + a, phi - a].map((u) => {
    const ey = from.y + l1 * Math.cos(u)
    const ez = from.z + l1 * Math.sin(u)
    return { u, ez, fore: Math.atan2(to.z - ez, to.y - ey) }
  })
  const best = elbow === 'back' ? (pick[0]!.ez < pick[1]!.ez ? pick[0]! : pick[1]!) : pick[0]!.ez > pick[1]!.ez ? pick[0]! : pick[1]!
  return { upper: deg(best.u), fore: deg(best.fore) }
}

/** `n` solved poses from a to b: interpolation between keyframes is linear in the angles, so contacts drift between sparse ones. */
const steps = (n: number, a: number, b: number, pose: (x: number) => Pose): Pose[] => Array.from({ length: n }, (_, i) => pose(a + ((b - a) * i) / (n - 1)))

const ARM = { upper: 29, fore: 26 }
/** The flat hand's palm sits this far below the wrist joint. */
const PALM_BELOW = 3.5
const at = (p: Pose): Body3 => solve3(p)
const lowest = (b: Body3, on: Contact, side?: 'l' | 'r') => reachOf(b, on, 'flat', side)

// ── Push-up ────────────────────────────────────────────────────────────────

/** Body line `e` degrees above the floor, toes down, arms set later. */
function proneBody(e: number, arms: Partial<Limbs> = {}): Pose {
  return {
    lean: 90 - e,
    neck: -6,
    near: { upperArm: 180, forearm: 180, armOut: 20, forearmOut: 6, ...arms, thigh: -(90 - e), shin: -(90 - e), foot: e + 48, legOut: 3, shinOut: 1, footOut: 4 },
  }
}

const PU_OUT = { upper: 20, fore: 6 }
/** The wrist's spot, from the toes, fixed for the whole rep: under the shoulder when the arms are long. */
function pushUpHands(): { dz: number } {
  // top: arms all but straight (soft elbows) straight down onto the floor
  const L = ARM.upper * Math.cos(rad(PU_OUT.upper)) + ARM.fore * Math.cos(rad(PU_OUT.fore))
  const e = bisect((x) => {
    const b = at(proneBody(x))
    const wristY = lowest(b, 'foot') - PALM_BELOW
    return wristY - b.left.shoulder.y - 0.985 * L
  }, 2, 45)
  const b = at(proneBody(e))
  const toe = (b.left.toe.z + b.right.toe.z) / 2
  return { dz: b.left.shoulder.z + 1.5 - toe }
}

/** A push-up position with the body `e` degrees up, the hands on their spot. */
export function pushUpPose(e: number, hands = pushUpHands()): Pose {
  const base = at(proneBody(e))
  const floor = lowest(base, 'foot')
  const toe = (base.left.toe.z + base.right.toe.z) / 2
  const wrist = { y: floor - PALM_BELOW, z: toe + hands.dz }
  const s = base.left.shoulder
  const { upper, fore } = reach2({ y: s.y, z: s.z }, wrist, ARM.upper * Math.cos(rad(PU_OUT.upper)), ARM.fore * Math.cos(rad(PU_OUT.fore)), 'back')
  return proneBody(e, { upperArm: upper, forearm: fore, armOut: PU_OUT.upper, forearmOut: PU_OUT.fore })
}

function pushUp(): AnimationSpec {
  const hands = pushUpHands()
  const top = bisect((x) => {
    const b = at(proneBody(x))
    const L = ARM.upper * Math.cos(rad(PU_OUT.upper)) + ARM.fore * Math.cos(rad(PU_OUT.fore))
    return lowest(b, 'foot') - PALM_BELOW - b.left.shoulder.y - 0.985 * L
  }, 2, 45)
  // bottom: the chest a few cm off the floor
  const bottom = bisect((x) => lowest(at(pushUpPose(x, hands)), 'foot') - lowest(at(pushUpPose(x, hands)), 'trunk') - 3.5, 1, top)
  return {
    anchor: 'floor',
    pin: 'feet',
    hands: 'flat',
    keyframes: steps(7, top, bottom, (e) => pushUpPose(e, hands)),
    tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 0.5 },
  }
}

// ── Plank ─────────────────────────────────────────────────────────────────

/** Forearm plank: upper arms straight down, forearms along the floor, the body line tipped `e` up; `pike` lifts the hips a touch. */
function plankBody(e: number, pike = 0): Pose {
  return {
    lean: 90 - e - pike * 0.4,
    neck: -8,
    near: { upperArm: 2, forearm: 90, armOut: 8, forearmOut: -4, thigh: -(90 - e) + pike, shin: -(90 - e) + pike, foot: e + 22, legOut: 3, shinOut: 1, footOut: 4 },
  }
}
/** The body angle where forearms and toes both touch. */
export function plankPose(pike = 0): Pose {
  const e = bisect((x) => {
    const b = at(plankBody(x, pike))
    return lowest(b, 'forearm') - lowest(b, 'foot')
  }, 0, 40)
  return plankBody(e, pike)
}

const plank: AnimationSpec = {
  anchor: 'floor',
  pin: 'feet',
  hands: 'flat',
  // a hold: braced, breathing, the hips lifting a hair (squeeze, don't sag)
  keyframes: steps(3, 0, 2.5, plankPose),
  tempo: { down: 2, pauseBottom: 0.6, up: 2, pauseTop: 0.6 },
}

// ── Side plank ─────────────────────────────────────────────────────────────

/** On the left forearm, tipped `roll` onto the left side, feet stacked. `lift` raises the hips. */
function sideBody(roll: number, lift = 0): Pose {
  return {
    lean: 0,
    neck: 0,
    roll,
    // supporting arm straight down to the floor in the world, forearm out in front along it
    near: { upperArm: 0, forearm: 90, armOut: roll, forearmOut: 0, thigh: 0, shin: 0, foot: 90, legOut: -4 - lift, shinOut: -4 - lift, footOut: 4 },
    // top arm reaching straight up to the ceiling
    far: { upperArm: 0, forearm: 0, armOut: 180 - roll, forearmOut: 180 - roll },
  }
}
export function sidePlankPose(lift = 0): Pose {
  const r = bisect((x) => {
    const b = at(sideBody(x, lift))
    return lowest(b, 'forearm', 'l') - lowest(b, 'foot')
  }, 50, 89)
  return sideBody(r, lift)
}

const sidePlank: AnimationSpec = {
  anchor: 'floor',
  pin: 'feet',
  hands: 'flat',
  // seen from the front, where it reads: the body one line along the floor
  views: ['front', 'quarter'],
  keyframes: steps(3, 0, 2.5, sidePlankPose),
  tempo: { down: 2, pauseBottom: 0.6, up: 2, pauseTop: 0.6 },
}

// ── On the back: floor press, dead bug ─────────────────────────────────────

/** Lying on the back, head towards -z, chin a little tucked. The spine dips a touch towards the head so the upper back meets the floor too. */
const SUPINE = { lean: -94, neck: 10 }

/** Knees bent, feet flat: the shin angle that puts the soles on the same floor as the back. */
function feetFlat(thigh: number, arms: Partial<Limbs>): Pose {
  const pose = (shin: number): Pose => ({ ...SUPINE, near: { upperArm: 180, forearm: 180, ...arms, thigh, shin, foot: 90, legOut: 8, shinOut: 2, footOut: 6 } })
  const shin = bisect((s) => {
    const b = at(pose(s))
    // the back: trunk and shoulder blades
    return lowest(b, 'foot') - Math.max(lowest(b, 'trunk'), lowest(b, 'upperArm'))
  }, 0, 80)
  return pose(shin)
}

const PRESS_TOP: Partial<Limbs> = { upperArm: 178, forearm: 180, armOut: 9, forearmOut: 5 }
const PRESS_LEGS = feetFlat(132, PRESS_TOP).near

/**
 * The press from lockout (s = 0) to the floor (s = 1): elbows flaring out as they come down, forearms
 * upright, and the elbow never below the floor (it lands on it at the end). The legs stay put.
 */
export function floorPressAt(s: number): Pose {
  const pose = (u: number): Pose => ({
    ...SUPINE,
    near: { ...PRESS_LEGS, upperArm: u, forearm: 180, armOut: 9 + 43 * s, forearmOut: 5 * (1 - s) },
  })
  const top = at(pose(178))
  const back = Math.max(lowest(top, 'trunk'), lowest(top, 'upperArm'))
  // upright forearm: its lowest point is the back of the elbow
  const elbowAbove = (u: number) => back - lowest(at(pose(u)), 'forearm')
  const floorAt = bisect(elbowAbove, 20, 178)
  const u = s >= 1 ? floorAt : Math.max(floorAt, 178 + (floorAt - 178) * s)
  return pose(u)
}

function floorPress(): AnimationSpec {
  return {
    anchor: 'floor',
    dumbbell: { grip: 'pair' },
    // 3/4 from the head end: from the feet end the raised knees hide the far arm
    views: ['side', 'rear'],
    keyframes: steps(6, 0, 1, floorPressAt),
    tempo: { down: 3, pauseBottom: 0, up: 1, pauseTop: 0 },
  }
}

/** Dead bug: arms up, knees over hips; then the near arm reaches overhead and the far leg straightens out, both just off the floor. */
function deadBug(): AnimationSpec {
  const table: Limbs = { upperArm: 178, forearm: 180, armOut: 6, forearmOut: 4, thigh: 178, shin: 92, foot: 150, legOut: 6, shinOut: 4, footOut: 6 }
  const top: Pose = { ...SUPINE, near: table }
  // overhead arm and long leg hover about 3 above the floor
  const reachArm = bisect((x) => {
    const b = at({ ...SUPINE, near: { ...table, upperArm: x, forearm: x - 4 }, far: table })
    return lowest(b, 'trunk') - lowest(b, 'hand', 'l') - 3
  }, 230, 300)
  const reachLeg = bisect((x) => {
    const b = at({ ...SUPINE, near: table, far: { ...table, thigh: x, shin: x - 2, foot: x + 40 } })
    return lowest(b, 'trunk') - lowest(b, 'foot', 'r') - 3
  }, 150, 70)
  const bottom: Pose = { ...SUPINE, near: { ...table, upperArm: reachArm, forearm: reachArm - 4 }, far: { ...table, thigh: reachLeg, shin: reachLeg - 2, foot: reachLeg + 40 } }
  return {
    anchor: 'floor',
    // 3/4 from the head end: the reaching arm comes at the camera and the long leg goes away from it
    // (from the feet end the arm reaches away behind the head and reads as the far one)
    views: ['side', 'rear'],
    keyframes: [top, bottom],
    tempo: { down: 2, pauseBottom: 1, up: 1.5, pauseTop: 0.5 },
  }
}

export const FLOOR: Record<string, AnimationSpec> = {
  'push-up': pushUp(),
  plank,
  'side-plank': sidePlank,
  'floor-press': floorPress(),
  'dead-bug': deadBug(),
}
