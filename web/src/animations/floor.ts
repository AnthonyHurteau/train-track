/**
 * The floor family: push-up, plank, side plank, floor press, dead bug, bridges, hip thrust,
 * reverse crunch, hollow hold, bird dog, side-lying leg raise, ab wheel (`anchor: 'floor'`).
 *
 * Lying and planking poses have to touch the floor where they should (hands and toes, forearms and toes,
 * the back and the soles) and nowhere else, so rather than hand-tuned angles they are solved: the body
 * angle by bisection until two contacts sit level, the arms by two-bone IK onto a fixed spot on the floor.
 * Angles follow lib/rig.ts: world angles in the sagittal plane, `lean` past 90 tips the torso down.
 */
import { BONES, CHAIR, WHEEL, reachOf, solve3, type AnimationSpec, type Body3, type Contact, type Limbs, type Pose } from '@/lib/rig'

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
function pushUpPose(e: number, hands = pushUpHands()): Pose {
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

/** Wide enough for both hands. */
const BENCH_WIDTH = 76
/** The incline push-up's bench: its height, and how far in from its edge the wrists are. */
const INCLINE = { height: CHAIR.height, in: 9 }

/** Push-up with the hands on a bench: the same body, its hands `INCLINE.height` up, the chest coming down to the bench. */
function inclinePushUp(): AnimationSpec {
  const L = ARM.upper * Math.cos(rad(PU_OUT.upper)) + ARM.fore * Math.cos(rad(PU_OUT.fore))
  const wristY = (b: Body3) => lowest(b, 'foot') - INCLINE.height - PALM_BELOW
  const toeZ = (b: Body3) => (b.left.toe.z + b.right.toe.z) / 2
  const top = bisect((x) => wristY(at(proneBody(x))) - at(proneBody(x)).left.shoulder.y - 0.985 * L, 10, 70)
  const b0 = at(proneBody(top))
  // the hands a little ahead of the shoulders at the top, so the chest comes down to the bench between them
  const dz = b0.left.shoulder.z + 5 - toeZ(b0)
  const pose = (e: number): Pose => {
    const b = at(proneBody(e))
    const s = b.left.shoulder
    const { upper, fore } = reach2(s, { y: wristY(b), z: toeZ(b) + dz }, ARM.upper * Math.cos(rad(PU_OUT.upper)), ARM.fore * Math.cos(rad(PU_OUT.fore)), 'back')
    return proneBody(e, { upperArm: upper, forearm: fore, armOut: PU_OUT.upper, forearmOut: PU_OUT.fore })
  }
  // the front of the chest above the bench
  const chest = (e: number) => {
    const b = at(proneBody(e))
    return lowest(b, 'foot') - INCLINE.height - (b.spine.y * 0.78 * BONES.torso + b.chestN.y * 14.6)
  }
  const bottom = bisect((e) => chest(e) - 3.5, 5, top)
  return {
    anchor: 'floor',
    pin: 'feet',
    hands: 'flat',
    chair: { at: { z: dz + CHAIR.deep - INCLINE.in }, height: INCLINE.height, width: BENCH_WIDTH, back: false },
    keyframes: steps(7, top, bottom, pose),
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
function plankPose(pike = 0): Pose {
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
function sidePlankPose(lift = 0): Pose {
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

// ── On the back: floor press, dead bug, glute bridge ─────────────────────────────────────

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
function floorPressAt(s: number): Pose {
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

/** Where the bells rest in a bridge, from the pelvis: this far up the trunk and out of the front of the hips (the wrist joint). */
const HIP_REST = { up: 2, front: 10.5 }

/** Arms along the body, holding a bell on each hip: they turn with the trunk, elbows towards the floor. */
function armsOnHips(lean: number): Pick<Limbs, 'upperArm' | 'forearm' | 'armOut' | 'forearmOut'> {
  const out = { upper: 30, fore: -24 }
  // solved with the trunk upright (the shoulder joint 43 up the spine, 1.5 behind it), then turned with the lean
  const { upper, fore } = reach2(
    { y: 0, z: -1.5 }, { y: BONES.torso - 7 - HIP_REST.up, z: HIP_REST.front },
    ARM.upper * Math.cos(rad(out.upper)), ARM.fore * Math.cos(rad(out.fore)), 'back',
  )
  return { upperArm: upper - lean, forearm: fore - lean, armOut: out.upper, forearmOut: out.fore }
}

const BRIDGE_LEGS = { foot: 90, legOut: 8, shinOut: 2, footOut: 6 }

/**
 * A bridge with the trunk at `lean`: the shoulders and the back of the head stay on the floor, the feet on
 * their spot (`feet`: the ankle from the shoulder joint across the floor, and above the floor).
 */
function bridgeAt(lean: number, feet: { dz: number; up: number }): Pose {
  const pose = (neck: number, thigh = 130, shin = 10): Pose => ({ lean, neck, near: { ...BRIDGE_LEGS, ...armsOnHips(lean), thigh, shin } })
  const b = at(pose(SUPINE.neck))
  const floor = Math.max(lowest(b, 'trunk'), lowest(b, 'upperArm'))
  const neck = bisect((n) => lowest(at(pose(n)), 'head') - floor, -10, 60)
  const { upper, fore } = reach2(
    b.left.hip, { y: floor - feet.up, z: b.left.shoulder.z + feet.dz },
    BONES.thigh * Math.cos(rad(BRIDGE_LEGS.legOut)), BONES.shin * Math.cos(rad(BRIDGE_LEGS.shinOut)), 'front',
  )
  return pose(neck, upper, fore)
}

/** Glute bridge: from hips high (shoulders, hips and knees in one line) down to the back flat on the floor. */
function gluteBridge(): AnimationSpec {
  const down = at(feetFlat(138, armsOnHips(SUPINE.lean)))
  const feet = { dz: down.left.ankle.z - down.left.shoulder.z, up: lowest(down, 'foot') - down.left.ankle.y }
  const top = bisect((lean) => bridgeAt(lean, feet).near.thigh + lean, SUPINE.lean, -135)
  return {
    anchor: 'floor',
    pin: 'feet',
    dumbbell: { grip: 'pair' },
    // 3/4 from the head end: from the feet end the knees hide the hips
    views: ['side', 'rear'],
    keyframes: steps(7, top, SUPINE.lean, (lean) => bridgeAt(lean, feet)),
    tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
  }
}

/** Arms resting on the floor along the body, palms down, for a body on its back with the floor at `floor`. */
function armsDown(pose: (arms: Partial<Limbs>) => Pose, floor: number): Partial<Limbs> {
  const arms = (upperArm: number, forearm: number): Partial<Limbs> => ({ upperArm, forearm, armOut: 16, forearmOut: 8 })
  const upper = bisect((u) => lowest(at(pose(arms(u, 90))), 'upperArm') - floor, 40, 130)
  const fore = bisect((f) => at(pose(arms(upper, f))).left.wrist.y + PALM_BELOW - floor, 40, 130)
  return arms(upper, fore)
}
const backOn = (b: Body3) => lowest(b, 'trunk')
/** The neck that keeps the back of the head on the floor. */
const headDown = (pose: (neck: number) => Pose, floor: number) => bisect((n) => lowest(at(pose(n)), 'head') - floor, -10, 60)

/** Single-leg glute bridge: the bridge on the near foot, the far leg straight, its thigh level with the other. */
function singleLegGluteBridge(): AnimationSpec {
  const rest = at(feetFlat(138, armsOnHips(SUPINE.lean)))
  const feet = { dz: rest.left.ankle.z - rest.left.shoulder.z, up: lowest(rest, 'foot') - rest.left.ankle.y }
  const pose = (lean: number): Pose => {
    const two = bridgeAt(lean, feet)
    const t = two.near.thigh
    const arms = armsDown((a) => ({ ...two, near: { ...two.near, ...a } }), backOn(at(two)))
    return { ...two, near: { ...two.near, ...arms }, far: { thigh: t, shin: t - 4, foot: t + 50, legOut: 5, shinOut: 4 } }
  }
  const top = bisect((lean) => bridgeAt(lean, feet).near.thigh + lean, SUPINE.lean, -135)
  return {
    anchor: 'floor',
    pin: 'feet',
    plant: 'near',
    hands: 'flat',
    views: ['side', 'rear'],
    keyframes: steps(7, top, SUPINE.lean, pose),
    tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
  }
}

/** Where the bench's edge meets the back in a hip thrust: up the trunk, and behind it. */
const BENCH_EDGE = { up: 35, behind: 9.7 }

/** Hip thrust: the upper back on a bench's edge, turning about it, from trunk and thighs level to the hips low. */
function hipThrust(): AnimationSpec {
  const edge = (b: Body3) => ({ y: b.spine.y * BENCH_EDGE.up - b.chestN.y * BENCH_EDGE.behind, z: b.spine.z * BENCH_EDGE.up - b.chestN.z * BENCH_EDGE.behind })
  const pose = (lean: number, thigh: number, shin: number): Pose => ({ lean, neck: (-62 - lean) * 0.7, near: { ...BRIDGE_LEGS, ...armsOnHips(lean), thigh, shin } })
  // the top sets the bench's height and the feet's spot: thighs level, shins upright
  const top = at(pose(-90, 90, 0))
  const feet = { y: top.left.ankle.y - edge(top).y, z: top.left.ankle.z - edge(top).z }
  const height = lowest(top, 'foot') - edge(top).y
  const solved = (lean: number): Pose => {
    const b = at(pose(lean, 90, 0))
    const e = edge(b)
    const { upper, fore } = reach2(
      b.left.hip, { y: e.y + feet.y, z: e.z + feet.z },
      BONES.thigh * Math.cos(rad(BRIDGE_LEGS.legOut)), BONES.shin * Math.cos(rad(BRIDGE_LEGS.shinOut)), 'front',
    )
    return pose(lean, upper, fore)
  }
  return {
    anchor: 'floor',
    pin: 'feet',
    dumbbell: { grip: 'pair' },
    chair: { at: { z: edge(top).z - CHAIR.deep - (top.left.toe.z + top.right.toe.z) / 2 }, height, width: BENCH_WIDTH, back: false },
    keyframes: steps(7, -90, -56, solved),
    tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 },
  }
}

/** Reverse crunch: the knees drawn in and the hips curled up off the floor, then lowered to thighs upright. */
function reverseCrunch(): AnimationSpec {
  const pose = (t: number): Pose => {
    const lean = SUPINE.lean - 24 * t
    const legs = { thigh: 178 + 44 * t, shin: 92 + 46 * t, foot: 150 + 46 * t, legOut: 6, shinOut: 4, footOut: 6 }
    const p = (neck: number, arms: Partial<Limbs> = {}): Pose => ({ lean, neck, near: { upperArm: 90, forearm: 90, ...arms, ...legs } })
    const floor = backOn(at(p(0)))
    const neck = headDown(p, floor)
    return p(neck, armsDown((a) => p(neck, a), floor))
  }
  return {
    anchor: 'floor',
    pin: 'hands',
    hands: 'flat',
    views: ['side', 'rear'],
    keyframes: steps(5, 1, 0, pose),
    tempo: { down: 2, pauseBottom: 0, up: 1, pauseTop: 0.5 },
  }
}

/** Hollow hold: on the lower back, shoulders and long legs held off the floor, arms by the ears. */
function hollowPose(lift: number): Pose {
  const lean = -83 + lift
  return { lean, neck: 12, near: { upperArm: 256 + lift, forearm: 254 + lift, armOut: 4, forearmOut: 0, thigh: 101 + lift, shin: 99 + lift, foot: 139 + lift, legOut: 2, shinOut: 1, footOut: 3 } }
}
const hollowHold: AnimationSpec = {
  anchor: 'floor',
  views: ['side', 'rear'],
  // a hold: braced, breathing
  keyframes: steps(3, 0, 2, hollowPose),
  tempo: { down: 2, pauseBottom: 0.6, up: 2, pauseTop: 0.6 },
}

// ── Bird dog ──────────────────────────────────────────────────────────────

/** Bird dog: from the opposite arm and leg held out level, back to hands and knees. */
function birdDog(): AnimationSpec {
  // on the knees and the tips of the toes, the shins just off level
  const shin = bisect((s) => {
    const b = at({ lean: 80, neck: 0, near: { upperArm: 0, forearm: 0, thigh: 0, shin: s, foot: s + 38 } })
    return lowest(b, 'foot') - lowest(b, 'shin')
  }, -120, -80)
  const four: Partial<Limbs> = { upperArm: 0, forearm: 0, armOut: 2, forearmOut: 2, thigh: 0, shin, foot: shin + 38, legOut: 2, shinOut: 0, footOut: 0 }
  const pose = (lean: number, t: number): Pose => ({
    lean,
    neck: -8,
    near: { ...four, thigh: -92 * t, shin: shin + (-93 - shin) * t, foot: (shin + 38) * (1 - t) - 52 * t } as Limbs,
    far: { ...four, upperArm: 97 * t, forearm: 97 * t },
  })
  // the trunk's slope puts the palms on the knees' floor
  const lean = bisect((l) => {
    const b = at(pose(l, 0))
    return b.left.wrist.y + PALM_BELOW - Math.max(lowest(b, 'shin'), lowest(b, 'foot'))
  }, 60, 100)
  return {
    anchor: 'floor',
    hands: 'flat',
    keyframes: steps(4, 1, 0, (t) => pose(lean, t)),
    tempo: { down: 2, pauseBottom: 0.3, up: 2, pauseTop: 1 },
  }
}

// ── Side-lying leg raise ──────────────────────────────────────────────────

/** On the left side, legs long, the head on the lower arm, the upper hand on the floor in front; the top leg `up` degrees. */
const sideLying = (up: number): Pose => ({
  lean: 0,
  neck: 0,
  roll: 90,
  near: { upperArm: 180, forearm: 180, armOut: 4, forearmOut: 0, thigh: 0, shin: 0, foot: 84, legOut: 3, shinOut: 3, footOut: 0 },
  far: { upperArm: 42, forearm: 88, armOut: -18, forearmOut: -62, legOut: up, shinOut: up },
})
const sideLyingLegRaise: AnimationSpec = {
  anchor: 'floor',
  hands: 'flat',
  // the working glute shows from behind
  views: ['back', 'front'],
  keyframes: [sideLying(38), sideLying(-2)],
  tempo: { down: 2, pauseBottom: 0, up: 1.5, pauseTop: 0.5 },
}

// ── Ab wheel ──────────────────────────────────────────────────────────────

/** Arms on the wheel: straight, `a` from hanging, the fists close in on its handles. */
const wheelArms = (a: number): Pick<Limbs, 'upperArm' | 'forearm' | 'armOut' | 'forearmOut'> => ({ upperArm: a, forearm: a, armOut: -7, forearmOut: -7 })
/** How far the wheel's lowest point is above the floor, which the `on` contact touches. */
const wheelGap = (p: Pose, on: Contact) => {
  const b = at(p)
  return lowest(b, on) - b.left.hand.y - WHEEL.r
}
/** The trunk's lean that puts the wheel on the floor, for these legs and arms. */
function onWheel(pose: (lean: number) => Pose, on: Contact, lo: number, hi: number): Pose {
  return pose(bisect((l) => wheelGap(pose(l), on), lo, hi))
}

/** Kneeling rollout: from the shoulders over the wheel out to a long line from the knees to the hands, chest and hips off the floor. */
function abWheelRollout(): AnimationSpec {
  // on the knees and the tips of the toes, the shins just off level; they hold still, so the toes are the fixed point
  const shin = bisect((s) => {
    const b = at({ lean: 80, neck: 0, near: { upperArm: 0, forearm: 0, thigh: 0, shin: s, foot: s + 38 } })
    return lowest(b, 'foot') - lowest(b, 'shin')
  }, -120, -80)
  const pose = (t: number) =>
    onWheel((lean) => ({ lean, neck: -6 - 6 * t, near: { ...wheelArms(8 + 66 * t), thigh: 8 - 82 * t, shin, foot: shin + 38, legOut: 2, shinOut: 0, footOut: 0 } }), 'shin', 30, 120)
  return {
    anchor: 'floor',
    pin: 'feet',
    wheel: true,
    keyframes: steps(9, 0, 1, pose),
    tempo: { down: 3, pauseBottom: 0.5, up: 1.5, pauseTop: 0.5 },
  }
}

/** Standing rollout: folded over the wheel, legs long, out to a plank with the arms ahead, up on the toes. */
function standingAbWheelRollout(): AnimationSpec {
  const pose = (t: number) => {
    const leg = -4 - 74 * t
    return onWheel((lean) => ({ lean, neck: -4 - 6 * t, near: { ...wheelArms(8 + 56 * t), thigh: leg, shin: leg, foot: 90 - 30 * t, legOut: 4, shinOut: 1, footOut: 4 } }), 'foot', 60, 170)
  }
  return {
    anchor: 'floor',
    pin: 'feet',
    wheel: true,
    keyframes: steps(11, 0, 1, pose),
    tempo: { down: 3, pauseBottom: 0.5, up: 2, pauseTop: 0.5 },
  }
}

/** Plank on the wheel: arms straight down onto it, the body one line to the toes; a hold, the wheel drifting a hair. */
function abWheelPlank(): AnimationSpec {
  const pose = (a: number): Pose => {
    const body = (e: number): Pose => ({ lean: 90 - e, neck: -8, near: { ...wheelArms(a), thigh: -(90 - e), shin: -(90 - e), foot: e + 48, legOut: 3, shinOut: 1, footOut: 4 } })
    return body(bisect((e) => wheelGap(body(e), 'foot'), 2, 50))
  }
  return {
    anchor: 'floor',
    pin: 'feet',
    wheel: true,
    keyframes: steps(3, 6, 9, pose),
    tempo: { down: 2, pauseBottom: 0.6, up: 2, pauseTop: 0.6 },
  }
}

export const FLOOR: Record<string, AnimationSpec> = {
  'push-up': pushUp(),
  plank,
  'side-plank': sidePlank,
  'floor-press': floorPress(),
  'dead-bug': deadBug(),
  'glute-bridge': gluteBridge(),
  'single-leg-glute-bridge': singleLegGluteBridge(),
  'hip-thrust': hipThrust(),
  'incline-push-up': inclinePushUp(),
  'reverse-crunch': reverseCrunch(),
  'hollow-hold': hollowHold,
  'bird-dog': birdDog(),
  'side-lying-leg-raise': sideLyingLegRaise,
  'ab-wheel-rollout': abWheelRollout(),
  'standing-ab-wheel-rollout': standingAbWheelRollout(),
  'ab-wheel-plank': abWheelPlank(),
}
