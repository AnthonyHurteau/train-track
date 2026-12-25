/**
 * 3D rigged figure for exercise animations and the muscle map.
 *
 * Space: x = the figure's right, y = down, z = forward (where the figure faces).
 * Segment angles are degrees in the sagittal plane: 0 = straight down, 90 = forward,
 * 180 = straight up, -90 = backward. `*Out` angles swing a segment out to the side
 * (abduction; negative = across the body). The torso is `lean` (0 upright, + chest forward)
 * and the head `neck` on top of it. `near` limbs are the figure's left (towards the viewer
 * in side view), `far` its right (defaults to `near`).
 *
 * Views are cameras on the same pose: side (from the figure's left), quarter (3/4: from the front-left,
 * between front and side), front, back.
 */
import type { Muscle, Tempo } from './types'

export interface Limbs {
  upperArm: number
  forearm: number
  thigh: number
  shin: number
  foot: number
  armOut?: number
  forearmOut?: number
  legOut?: number
  shinOut?: number
  /** Toe-out, degrees. */
  footOut?: number
  /**
   * Forearm rotation, degrees from the neutral (hammer) grip, where the thumb points along the forearm's
   * front and the palm faces the body's middle: + supinates (palm turns forwards, then up when the
   * forearm is level), − pronates.
   */
  twist?: number
  /** Wrist flexion, degrees: + bends the hand towards the palm, − back (extension). */
  wrist?: number
  /** Wrist deviation, degrees: + towards the thumb (radial), − towards the little finger (ulnar). */
  wristDev?: number
  /** How far the fingers open from a fist, 0..1 (a hand gripper's handles pushed apart at 1). */
  fingers?: number
}

export interface Pose {
  lean: number
  neck: number
  near: Limbs
  far?: Partial<Limbs>
  /**
   * The whole body tipped onto its left (near) side, degrees (side plank: about 75). Lying on the front or
   * back needs no roll: `lean` past 90 tips the torso down, with the limbs at their world angles.
   */
  roll?: number
  /** On the bike: the near pedal's crank angle, degrees from straight up, forwards (the far one is opposite). */
  crank?: number
}

/** `rear`: 3/4 from behind-left (from the head end for a body lying on its back). */
export type View = 'side' | 'quarter' | 'rear' | 'front' | 'back'

export interface AnimationSpec {
  /** Cameras worth showing, best first. Default: `DEFAULT_VIEWS`. */
  views?: View[]
  /**
   * What stays put: the feet (squats, standing), the pelvis (seated) or the floor (lying, planks): the
   * body's lowest point rests on the floor, and `pin` stays put across it.
   */
  anchor: 'feet' | 'pelvis' | 'floor'
  /** With `anchor: 'floor'`: what stays put across the floor (default the pelvis). `feet`: the `plant`ed one, or both. */
  pin?: 'pelvis' | 'feet' | 'hands'
  /** `flat`: open hands, palms on the floor (push-ups, planks). Default: fists. */
  hands?: 'fist' | 'flat'
  /**
   * With `anchor: 'feet'`: which foot stays put on the floor (`both` = between them). A reverse lunge
   * plants the front (`near`) foot while the other steps back. Heights always follow the lowest sole,
   * so the body rises when the heels lift (calf raise).
   */
  plant?: 'both' | 'near' | 'far'
  /**
   * `goblet`: one bell upright in both hands at the chest. `pair`: one in each hand. `near`: left hand only.
   * `handle`: `across` (palms facing back or forward, default), `neutral` (across the fist, towards the
   * thumb: palms facing in, a hammer grip, unless the pose twists the forearm) or `end`: like `neutral`
   * but held at one end, the rest of the bell sticking out past the thumb (hammer tilts, wrist rotations).
   */
  dumbbell?: Dumbbell
  /**
   * A chair. With `anchor: 'pelvis'` the body sits on it: the glutes and the tops of the thighs rest on the
   * seat, the pelvis stays put across it and the floor is the seat's height below.
   */
  chair?: Chair
  /**
   * `hands`: a close-up on the forearms, hands and bells, for wrist and grip work where the rest of the
   * body holds still. Default: the whole body.
   */
  frame?: 'body' | 'hands'
  /**
   * A hand gripper in the near hand: two handles in a V from a coil spring above the thumb, squeezed by
   * the fingers (`Limbs.fingers`: 0 closed, 1 open).
   */
  gripper?: boolean
  /**
   * A stationary bike (with `anchor: 'pelvis'`): the glutes on its saddle, `BIKE.saddle` above the floor;
   * the bike is drawn from the poses' `crank` angle.
   */
  bike?: boolean
  /**
   * An ab wheel in both hands: they hold its handles (`across`, a fist each side), the wheel between them on the
   * floor, `WHEEL.r` below its axle. It turns as it rolls (measured from the toes, which stay put).
   */
  wheel?: boolean
  /**
   * A continuous loop of this many seconds (pedalling) instead of a rep: the keyframes play forwards
   * round and round, the last one the same as the first. The tempo is then unused.
   */
  loop?: number
  /** Top (start) first, bottom last. */
  keyframes: Pose[]
  tempo?: Tempo
}

/**
 * A plain four-legged chair with a backrest. `at` is the middle of the seat (x across, z forwards) from
 * the anchor point: the pelvis when seated, the planted foot when standing, so the same chair can take a
 * rear foot on its seat (split squat) or a hand (one-arm row). `facing` turns it about the vertical,
 * degrees: 0 faces the way the figure faces (backrest behind it), 180 faces the figure, 90 faces its right.
 */
export interface Chair {
  at: { x?: number; z: number }
  facing?: number
  /** The seat's top above the floor. Default `CHAIR.height`. */
  height?: number
  /** Across the seat. Default twice `CHAIR.half`. */
  width?: number
  /** `false`: no backrest, a plain bench. */
  back?: boolean
}

export interface Dumbbell {
  grip: 'goblet' | 'pair' | 'near'
  handle?: 'across' | 'neutral' | 'end'
}

export interface Vec3 {
  x: number
  y: number
  z: number
}
export interface Vec {
  x: number
  y: number
}

/** Chair sizes, rig units (about a cm): a dining chair. Half sizes across (`half`) and front to back (`deep`). */
export const CHAIR = { height: 42, half: 21, deep: 20, seat: 4.6, leg: 1.8, back: 40, rail: 2.2, panel: [17, 37] as const }

export const BONES = {
  torso: 50, neck: 5, headR: 10.5, upperArm: 29, forearm: 26, hand: 5.5, thigh: 43, shin: 42, foot: 19, heel: 5,
  ankleHeight: 6, shoulderHalf: 16.5, hipHalf: 8.5,
}

// ── Vector helpers ─────────────────────────────────────────────────────────

const rad = (d: number) => (d * Math.PI) / 180
const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
const add = (a: Vec3, b: Vec3): Vec3 => v3(a.x + b.x, a.y + b.y, a.z + b.z)
const sub = (a: Vec3, b: Vec3): Vec3 => v3(a.x - b.x, a.y - b.y, a.z - b.z)
const mul = (a: Vec3, k: number): Vec3 => v3(a.x * k, a.y * k, a.z * k)
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: Vec3, b: Vec3): Vec3 => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z)
const norm = (a: Vec3): Vec3 => mul(a, 1 / (len(a) || 1))
const X = v3(1, 0, 0)

/** Limb direction: sagittal angle `deg`, swung out by `out` towards `side` (+1 right, -1 left). */
function limbDir(deg: number, out: number, side: 1 | -1): Vec3 {
  const c = Math.cos(rad(out))
  return v3(side * Math.sin(rad(out)), c * Math.cos(rad(deg)), c * Math.sin(rad(deg)))
}
/** Foot direction: pitch `deg` (90 = flat), turned out by `out`. */
function footDir(deg: number, out: number, side: 1 | -1): Vec3 {
  const s = Math.sin(rad(deg))
  return v3(side * Math.sin(rad(out)) * s, Math.cos(rad(deg)), Math.cos(rad(out)) * s)
}

// ── Poses ──────────────────────────────────────────────────────────────────

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const LIMB_KEYS = ['upperArm', 'forearm', 'thigh', 'shin', 'foot', 'armOut', 'forearmOut', 'legOut', 'shinOut', 'footOut', 'twist', 'wrist', 'wristDev', 'fingers'] as const

function limbsOf(p: Pose, side: 'near' | 'far'): Limbs {
  return side === 'near' ? p.near : { ...p.near, ...p.far }
}

function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const l = (x: Limbs, y: Limbs) => {
    const out = {} as Limbs
    for (const k of LIMB_KEYS) (out as unknown as Record<string, number>)[k] = lerp(x[k] ?? 0, y[k] ?? 0, t)
    return out
  }
  const pose: Pose = { lean: lerp(a.lean, b.lean, t), neck: lerp(a.neck, b.neck, t), near: l(a.near, b.near), far: l(limbsOf(a, 'far'), limbsOf(b, 'far')) }
  if (a.roll !== undefined || b.roll !== undefined) pose.roll = lerp(a.roll ?? 0, b.roll ?? 0, t)
  if (a.crank !== undefined || b.crank !== undefined) pose.crank = lerp(a.crank ?? 0, b.crank ?? 0, t)
  return pose
}

/** Pose at `u` in 0..1 along the keyframes. */
export function poseAlong(frames: Pose[], u: number): Pose {
  if (frames.length === 1) return frames[0]!
  const x = Math.min(1, Math.max(0, u)) * (frames.length - 1)
  const i = Math.min(frames.length - 2, Math.floor(x))
  return lerpPose(frames[i]!, frames[i + 1]!, x - i)
}

// ── Skeleton ───────────────────────────────────────────────────────────────

interface Side3 {
  shoulder: Vec3
  elbow: Vec3
  wrist: Vec3
  hand: Vec3
  /** The hand's own frame: along it (wrist to knuckles), towards the thumb, out of the palm. Unit vectors. */
  handU: Vec3
  thumb: Vec3
  palm: Vec3
  /** Forearm rotation from neutral, degrees (`Limbs.twist`): the forearm's muscles turn with it. */
  twist: number
  /** `Limbs.fingers`: 0 a fist, 1 open around a gripper. */
  fingers: number
  hip: Vec3
  knee: Vec3
  ankle: Vec3
  heel: Vec3
  toe: Vec3
}
export interface Body3 {
  pelvis: Vec3
  /** Unit vector up the spine. */
  spine: Vec3
  /** Unit vector out of the chest. */
  chestN: Vec3
  neckBase: Vec3
  head: Vec3
  headUp: Vec3
  headFwd: Vec3
  left: Side3
  right: Side3
  /** Pose `roll`: the body's frame is turned in the world by this much (see `worldDown`). */
  roll: number
  /** `Pose.crank`. */
  crank: number
}

function side3(p: Pose, which: 'near' | 'far', pelvis: Vec3, spine: Vec3, chestN: Vec3): Side3 {
  const l = limbsOf(p, which)
  const s: 1 | -1 = which === 'near' ? -1 : 1
  const top = add(pelvis, mul(spine, BONES.torso - 7))
  const shoulder = add(add(top, mul(X, s * BONES.shoulderHalf)), mul(chestN, -1.5))
  const elbow = add(shoulder, mul(limbDir(l.upperArm, l.armOut ?? 0, s), BONES.upperArm))
  const fdir = limbDir(l.forearm, l.forearmOut ?? l.armOut ?? 0, s)
  const wrist = add(elbow, mul(fdir, BONES.forearm))
  // the hand: neutral = thumb along the forearm's front, palm to the body's middle; then the forearm's
  // twist, the wrist's flexion (about the thumb axis) and deviation (about the palm's normal)
  const fa = limbFrame(elbow, wrist, s)
  const tw = rad(l.twist ?? 0)
  const thumb0 = add(mul(fa.f, Math.cos(tw)), mul(fa.o, Math.sin(tw)))
  const palm0 = add(mul(fa.o, -Math.cos(tw)), mul(fa.f, Math.sin(tw)))
  const fl = rad(l.wrist ?? 0)
  const u1 = add(mul(fa.u, Math.cos(fl)), mul(palm0, Math.sin(fl)))
  const palm1 = add(mul(palm0, Math.cos(fl)), mul(fa.u, -Math.sin(fl)))
  const dv = rad(l.wristDev ?? 0)
  const handU = norm(add(mul(u1, Math.cos(dv)), mul(thumb0, Math.sin(dv))))
  const thumb = norm(add(mul(thumb0, Math.cos(dv)), mul(u1, -Math.sin(dv))))
  const hand = add(wrist, mul(handU, BONES.hand))
  const hip = add(pelvis, mul(X, s * BONES.hipHalf))
  const knee = add(hip, mul(limbDir(l.thigh, l.legOut ?? 0, s), BONES.thigh))
  const ankle = add(knee, mul(limbDir(l.shin, l.shinOut ?? l.legOut ?? 0, s), BONES.shin))
  const fd = footDir(l.foot, l.footOut ?? 0, s)
  return { shoulder, elbow, wrist, hand, handU, thumb, palm: norm(palm1), twist: l.twist ?? 0, fingers: l.fingers ?? 0, hip, knee, ankle, heel: add(ankle, mul(fd, -BONES.heel)), toe: add(ankle, mul(fd, BONES.foot)) }
}

/** Forward kinematics with the pelvis at the origin. */
export function solve3(p: Pose): Body3 {
  const pelvis = v3(0, 0, 0)
  const spine = v3(0, -Math.cos(rad(p.lean)), Math.sin(rad(p.lean)))
  const chestN = v3(0, Math.sin(rad(p.lean)), Math.cos(rad(p.lean)))
  const neckBase = add(pelvis, mul(spine, BONES.torso))
  const h = rad(p.lean + p.neck)
  const headUp = v3(0, -Math.cos(h), Math.sin(h))
  const headFwd = v3(0, Math.sin(h), Math.cos(h))
  const head = add(neckBase, mul(headUp, BONES.neck + BONES.headR))
  return { pelvis, spine, chestN, neckBase, head, headUp, headFwd, left: side3(p, 'near', pelvis, spine, chestN), right: side3(p, 'far', pelvis, spine, chestN), roll: p.roll ?? 0, crank: p.crank ?? 0 }
}

/**
 * The body is built upright in its own frame; `roll` turns that frame in the world about the forward
 * axis (left side down). Points go to the world with `toWorld`; `worldDown` is the world's down in the
 * body frame, so contact and facing can be worked out without moving the body.
 */
export function toWorld(b: Pick<Body3, 'roll'>, p: Vec3): Vec3 {
  if (!b.roll) return p
  const c = Math.cos(rad(-b.roll))
  const s = Math.sin(rad(-b.roll))
  return v3(p.x * c - p.y * s, p.x * s + p.y * c, p.z)
}
/** A world direction in the body frame (the inverse of `toWorld`, which is a rotation). */
export function toBody(b: Pick<Body3, 'roll'>, d: Vec3): Vec3 {
  return b.roll ? toWorld({ roll: -b.roll }, d) : d
}
export const worldDown = (b: Pick<Body3, 'roll'>) => toBody(b, v3(0, 1, 0))

// ── Cameras ────────────────────────────────────────────────────────────────

interface P2 extends Vec {
  /** Towards the viewer = larger. */
  d: number
}
/** Side shows the movement's profile; 3/4 shows depth and both sides without foreshortening the limbs to nothing. */
export const DEFAULT_VIEWS: View[] = ['side', 'quarter']
/** The 3/4 camera's angle from the front towards the figure's left side. */
const QUARTER_DEG = 38
const QC = Math.cos(rad(QUARTER_DEG))
const QS = Math.sin(rad(QUARTER_DEG))
/** The rear 3/4 camera's angle from straight behind towards the figure's left side: nearer the side than the front 3/4, so an arm reaching back along the floor doesn't cover the head. */
const REAR_DEG = 58
const RC = Math.cos(rad(REAR_DEG))
const RS = Math.sin(rad(REAR_DEG))

/** Direction from the figure towards the viewer. */
export function viewDir(view: View): Vec3 {
  return view === 'side' ? v3(-1, 0, 0) : view === 'quarter' ? v3(-QS, 0, QC) : view === 'rear' ? v3(-RS, 0, -RC) : view === 'front' ? v3(0, 0, 1) : v3(0, 0, -1)
}
/**
 * Screen position and depth (`d` = distance towards the viewer, always along `viewDir`). Like the side
 * view, the 3/4 view is drawn mirrored so the figure faces right.
 */
export function project(p: Vec3, view: View): P2 {
  if (view === 'side') return { x: p.z, y: p.y, d: -p.x }
  if (view === 'quarter') return { x: p.x * QC + p.z * QS, y: p.y, d: -p.x * QS + p.z * QC }
  // drawn mirrored like side and 3/4, so the body keeps the same layout (front of the figure to the right)
  if (view === 'rear') return { x: -p.x * RC + p.z * RS, y: p.y, d: -p.x * RS - p.z * RC }
  if (view === 'front') return { x: -p.x, y: p.y, d: p.z }
  return { x: p.x, y: p.y, d: -p.z }
}

// ── Surfaces ───────────────────────────────────────────────────────────────

/** Torso cross-sections from the pelvis (t = 0) to the neck (t = 1): half-width, half-depth, forward offset. */
const TORSO: { t: number; w: number; d: number; f: number }[] = [
  // the base rounds off over several sections, so it never shows a corner when the torso tips forward
  { t: -0.175, w: 5, d: 4.5, f: -0.6 },
  { t: -0.15, w: 9.5, d: 7.8, f: -0.9 },
  // a male taper: the waist about 0.87 of the hips (not pinched), the hips wrapping the tops of the thighs,
  // so the side runs from the ribs down into the thigh in one easy curve
  { t: -0.11, w: 15.5, d: 10, f: -1.2 },
  { t: -0.06, w: 18.6, d: 11.2, f: -1.5 },
  { t: -0.02, w: 19.2, d: 11.5, f: -1.5 },
  { t: 0.06, w: 18.4, d: 11.3, f: -1 },
  { t: 0.16, w: 16.8, d: 10.8, f: -0.3 },
  { t: 0.34, w: 15.4, d: 9.5, f: 0.8 },
  { t: 0.58, w: 16, d: 11.5, f: 1.8 },
  { t: 0.78, w: 17, d: 12, f: 2.6 },
  { t: 0.9, w: 18, d: 10.5, f: 1.5 },
  { t: 0.98, w: 13, d: 8, f: 0 },
  { t: 1.04, w: 6.5, d: 6, f: 0 },
]

/** Radius along a limb (t from the near joint), with `s` pushing the centre towards the limb's front. */
type Profile = { t: number; r: number; s?: number }[]
/**
 * Curled fingers of a fist, index (towards the thumb, +w) to little finger: how far down from the wrist
 * (`u`), across the palm (`w`), half-length along the forearm (`len`) and half-width (`r`).
 */
const FINGERS = [
  { u: 7.0, w: 2.2, len: 2.6, r: 1 },
  { u: 7.3, w: 0.75, len: 2.8, r: 1 },
  { u: 7.1, w: -0.75, len: 2.7, r: 0.98 },
  { u: 6.6, w: -2.15, len: 2.3, r: 0.9 },
]

export const PROFILES: Record<'upperArm' | 'forearm' | 'thigh' | 'shin' | 'foot' | 'neck', Profile> = {
  upperArm: [{ t: -0.08, r: 7.4 }, { t: 0.18, r: 6.8, s: 0.3 }, { t: 0.55, r: 5.6, s: 0.6 }, { t: 1, r: 4.4 }],
  forearm: [{ t: 0, r: 4.6 }, { t: 0.25, r: 5.1, s: 0.4 }, { t: 1, r: 3.3 }],
  thigh: [{ t: -0.05, r: 10.5, s: -0.5 }, { t: 0.35, r: 9.6, s: 0.8 }, { t: 0.8, r: 7.4, s: 0.6 }, { t: 1, r: 6.4 }],
  shin: [{ t: 0, r: 6 }, { t: 0.28, r: 7, s: -1.6 }, { t: 0.65, r: 5, s: -0.6 }, { t: 1, r: 3.8 }],
  foot: [{ t: 0, r: 4.4 }, { t: 0.45, r: 3.4 }, { t: 1, r: 2.4 }],
  neck: [{ t: -0.1, r: 6.8 }, { t: 0.5, r: 5.8 }, { t: 1, r: 5.4 }],
}

const sub2 = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y })

/** Front of a limb: perpendicular to it, in the sagittal sense. */
function limbFront(u: Vec3): Vec3 {
  const n = cross(X, u)
  return len(n) < 0.15 ? v3(0, 0, 1) : norm(n)
}

/**
 * A limb a→b's surface as a function of (t, phi): the point at t, angle phi around it (0 = front, 90 =
 * outer side, 180 = back). Its frame is worked out once, the profile once per height
 * (a patch samples a row of angles at each height). The same numbers as computing each point on its own.
 */
function limbSurfaceAt(a: Vec3, b: Vec3, prof: Profile, side: 1 | -1): SurfaceAt {
  const u = norm(sub(b, a))
  const f = limbFront(u)
  const o = norm(cross(u, f)) // roughly lateral
  const outer = dot(o, X) * side >= 0 ? o : mul(o, -1)
  const ab = sub(b, a)
  let lastT = NaN
  let r = 0
  let c = a
  return (t, phi) => {
    if (t !== lastT) {
      const pr = sampleProfile(prof, t)
      r = pr.r
      c = add(add(a, mul(ab, t)), mul(f, pr.s))
      lastT = t
    }
    const n = add(mul(f, Math.cos(rad(phi))), mul(outer, Math.sin(rad(phi))))
    return { p: add(c, mul(n, r)), n }
  }
}

export function sampleProfile(prof: Profile, t: number): { r: number; s: number } {
  if (t <= prof[0]!.t) return { r: prof[0]!.r, s: prof[0]!.s ?? 0 }
  for (let i = 1; i < prof.length; i++) {
    const a = prof[i - 1]!
    const b = prof[i]!
    if (t <= b.t) {
      const k = (t - a.t) / (b.t - a.t)
      return { r: lerp(a.r, b.r, k), s: lerp(a.s ?? 0, b.s ?? 0, k) }
    }
  }
  const l = prof.at(-1)!
  return { r: l.r, s: l.s ?? 0 }
}

function torsoAt(b: Body3, t: number) {
  let lo = TORSO[0]!
  let hi = TORSO.at(-1)!
  for (let i = 1; i < TORSO.length; i++)
    if (t <= TORSO[i]!.t) {
      lo = TORSO[i - 1]!
      hi = TORSO[i]!
      break
    }
  const k = hi.t === lo.t ? 0 : Math.min(1, Math.max(0, (t - lo.t) / (hi.t - lo.t)))
  const w = lerp(lo.w, hi.w, k)
  const d = lerp(lo.d, hi.d, k)
  const f = lerp(lo.f, hi.f, k)
  const c = add(add(b.pelvis, mul(b.spine, t * BONES.torso)), mul(b.chestN, f))
  return { c, w, d }
}

/** Torso surface at height t, angle phi (0 = chest/belly, 90 = figure's right side, 180 = back). */
function torsoSurface(b: Body3, t: number, phi: number) {
  return torsoPoint(torsoAt(b, t), b, phi)
}
/** `torsoSurface` as a function of (t, phi), each height's section worked out once. */
function torsoSurfaceAt(b: Body3): SurfaceAt {
  let lastT = NaN
  let sec = torsoAt(b, 0)
  return (t, phi) => {
    if (t !== lastT) ((sec = torsoAt(b, t)), (lastT = t))
    return torsoPoint(sec, b, phi)
  }
}
function torsoPoint({ c, w, d }: { c: Vec3; w: number; d: number }, b: Body3, phi: number) {
  const cs = Math.cos(rad(phi))
  const sn = Math.sin(rad(phi))
  const p = add(c, add(mul(b.chestN, d * cs), mul(X, w * sn)))
  const n = norm(add(mul(b.chestN, cs / d), mul(X, sn / w)))
  return { p, n }
}

// ── 2D outlines ────────────────────────────────────────────────────────────

/** Closed Catmull-Rom spline through points. */
export function smoothClosed(pts: Vec[]): string {
  const n = pts.length
  const P = (i: number) => pts[((i % n) + n) % n]!
  const f = (v: number) => v.toFixed(2)
  let d = `M${f(P(0).x)},${f(P(0).y)}`
  for (let i = 0; i < n; i++) {
    const p0 = P(i - 1)
    const p1 = P(i)
    const p2 = P(i + 1)
    const p3 = P(i + 2)
    d += `C${f(p1.x + (p2.x - p0.x) / 6)},${f(p1.y + (p2.y - p0.y) / 6)} ${f(p2.x - (p3.x - p1.x) / 6)},${f(p2.y - (p3.y - p1.y) / 6)} ${f(p2.x)},${f(p2.y)}`
  }
  return d + 'Z'
}

/**
 * Outline of a limb with a profile, as seen by the camera: sides from the profile, round ends.
 * `startCap` scales how far the near end bulges past its joint (0 = flat): the thigh's top flattens as
 * the thigh swings towards the camera, so it never domes up over the belly.
 */
/**
 * `slant`: the two sides start at different points along the limb (`outer` on the side facing `outward`
 * on screen, `inner` on the other), so the top runs on a diagonal: a thigh meeting the trunk along the
 * groin crease, high at the hip and low at the crotch.
 */
function limbOutline(a: Vec3, b: Vec3, prof: Profile, view: View, place: (p: Vec3) => Vec, startCap = 1, slant?: { outer: number; inner: number; outward: Vec }): string {
  const u = norm(sub(b, a))
  const f = limbFront(u)
  const A = place(a)
  const B = place(b)
  let sx = B.x - A.x
  let sy = B.y - A.y
  const L = Math.hypot(sx, sy)
  if (L < 0.5) {
    // Pointing at the camera: a disc.
    const r = Math.max(...prof.map((q) => q.r))
    return `M${A.x - r},${A.y}a${r},${r} 0 1 0 ${2 * r},0a${r},${r} 0 1 0 ${-2 * r},0Z`
  }
  sx /= L
  sy /= L
  const nx = -sy
  const ny = sx
  const left: Vec[] = []
  const right: Vec[] = []
  const T1 = prof.at(-1)!.t
  const leftOuter = slant ? nx * slant.outward.x + ny * slant.outward.y > 0 : false
  const T0L = slant ? (leftOuter ? slant.outer : slant.inner) : prof[0]!.t
  const T0R = slant ? (leftOuter ? slant.inner : slant.outer) : prof[0]!.t
  const T0 = (T0L + T0R) / 2
  const N = 7
  const at = (t: number) => {
    const { r, s } = sampleProfile(prof, t)
    return { c: place(add(add(a, mul(sub(b, a), t)), mul(f, s))), r }
  }
  for (let i = 0; i <= N; i++) {
    const l = at(T0L + ((T1 - T0L) * i) / N)
    const rr = at(T0R + ((T1 - T0R) * i) / N)
    left.push({ x: l.c.x + nx * l.r, y: l.c.y + ny * l.r })
    right.push({ x: rr.c.x - nx * rr.r, y: rr.c.y - ny * rr.r })
  }
  // Round caps: a few points around each end.
  const cap = (c: Vec, r: number, dir: 1 | -1, k0 = 1) => {
    const out: Vec[] = []
    for (const k of [0.35, 0.65]) {
      const ang = Math.PI * k
      const reach = r * Math.sin(ang) * k0
      out.push({ x: c.x + dir * sx * reach + nx * r * Math.cos(ang), y: c.y + dir * sy * reach + ny * r * Math.cos(ang) })
    }
    return out
  }
  const end = sampleProfile(prof, T1)
  const start = sampleProfile(prof, T0)
  const cEnd = place(add(add(a, mul(sub(b, a), T1)), mul(f, end.s)))
  const cStart = place(add(add(a, mul(sub(b, a), T0)), mul(f, start.s)))
  const capEnd = cap(cEnd, end.r, 1)
  const capStart = cap(cStart, start.r, -1, startCap).reverse()
  void view
  return smoothClosed([...left, ...capEnd, ...right.reverse(), ...capStart])
}

/** Torso silhouette: the extreme points of each cross-section across the projected spine. */
function torsoOutline(b: Body3, view: View, place: (p: Vec3) => Vec): string {
  const top = place(add(b.pelvis, mul(b.spine, BONES.torso)))
  const bot = place(b.pelvis)
  let sx = top.x - bot.x
  let sy = top.y - bot.y
  const L = Math.hypot(sx, sy) || 1
  sx /= L
  sy /= L
  const nx = -sy
  const ny = sx
  const left: Vec[] = []
  const right: Vec[] = []
  for (const sec of TORSO) {
    let lo: Vec | null = null
    let hi: Vec | null = null
    let loD = Infinity
    let hiD = -Infinity
    for (let k = 0; k < 24; k++) {
      const q = place(torsoSurface(b, sec.t, (k * 360) / 24).p)
      const dd = q.x * nx + q.y * ny
      if (dd < loD) [loD, lo] = [dd, q]
      if (dd > hiD) [hiD, hi] = [dd, q]
    }
    left.push(lo!)
    right.push(hi!)
  }
  void view
  return smoothClosed([...left, ...right.reverse()])
}

/**
 * Outline of an ellipsoid (centre `c`, semi-axis vectors `e`) as the camera sees it: exact, since an
 * orthographic projection of an ellipsoid is the ellipse with matrix Σ aᵢaᵢᵀ over the projected axes.
 */
export function ellipsoidPath(c: Vec3, e: [Vec3, Vec3, Vec3], place: (p: Vec3) => Vec): string {
  const o = place(c)
  let m11 = 0
  let m12 = 0
  let m22 = 0
  for (const ax of e) {
    const q = place(add(c, ax))
    const x = q.x - o.x
    const y = q.y - o.y
    m11 += x * x
    m12 += x * y
    m22 += y * y
  }
  // Eigen-decomposition of the 2×2 matrix: radii are the square roots of the eigenvalues.
  const tr = (m11 + m22) / 2
  const disc = Math.sqrt(Math.max(0, ((m11 - m22) / 2) ** 2 + m12 * m12))
  const rx = Math.sqrt(Math.max(1e-6, tr + disc))
  const ry = Math.sqrt(Math.max(1e-6, tr - disc))
  const ang = 0.5 * Math.atan2(2 * m12, m11 - m22)
  const cx = Math.cos(ang) * rx
  const cy = Math.sin(ang) * rx
  const f = (v: number) => v.toFixed(2)
  const deg = f((ang * 180) / Math.PI)
  return `M${f(o.x + cx)},${f(o.y + cy)}A${f(rx)},${f(ry)} ${deg} 1 0 ${f(o.x - cx)},${f(o.y - cy)}A${f(rx)},${f(ry)} ${deg} 1 0 ${f(o.x + cx)},${f(o.y + cy)}Z`
}

/** Unit frame along a limb: `u` down it, `f` its front, `o` its outer side. */
function limbFrame(a: Vec3, b: Vec3, side: 1 | -1) {
  const u = norm(sub(b, a))
  const f = limbFront(u)
  const o0 = norm(cross(u, f))
  return { u, f, o: dot(o0, X) * side >= 0 ? o0 : mul(o0, -1) }
}

const HEAD_SCALE = 1.07
/** Head shapes in the head's frame (x = the figure's right, up, forward), from the head centre. */
const HEAD = {
  cranium: { at: [0, 1.6, -0.9], r: [7.7, 9.2, 9.9] },
  face: { at: [0, -3.6, 2.6], r: [6, 6.6, 6.2] },
  chin: { at: [0, -7.6, 4.6], r: [3.2, 2.6, 2.8] },
  nose: { at: [0, -1.4, 8.6], r: [1.25, 2.4, 1.7] },
  ear: { at: [7.2, -0.6, -0.6], r: [1.3, 3, 2] },
}

// ── Figure ─────────────────────────────────────────────────────────────────

export interface Part {
  key: string
  /** Shapes drawn together: one outline around their union. */
  paths: string[]
  depth: number
  /** Behind the body's middle: drawn dimmer. */
  far: boolean
  /** Opacity for how far behind the body it is (default: 0.62 if `far`, else 1); arms fade smoothly. */
  dim?: number
  /**
   * Parts of a group share one silhouette outline, drawn before the first of them. Each part's own
   * outline then shows over the others at `edge` opacity (default 1), faded out inside `fade`.
   */
  group?: string
  edge?: number
  /** Screen ellipse where the part's own outline fades away; `strength` 0..1. */
  fade?: { x: number; y: number; rx: number; ry: number; strength: number }
  /** Thin form lines (collarbones, spine, folds), drawn over the fill. */
  lines?: string[]
  /**
   * A leg's thigh and shin outlines, and which is nearer the camera: the nearer one is filled again over
   * the farther one's muscles, so a shin's calf never shows through the thigh in front of it (knees up).
   * `cover` (0..1) is how much: none on a straight leg, where its outline would only cut the leg at the knee,
   * and none where the two are level, so the nearer one changes without a jump.
   */
  segments?: { thigh: string; shin: string; near: 'thigh' | 'shin'; cover: number }
}

export interface Bell {
  key: string
  center: Vec3
  /** Unit vector along the handle. */
  axis: Vec3
  plateR: number
  halfLen: number
  /** The plates on each side in kg, inside out (heaviest first). Unset: the generic three-plate bell. */
  plates?: number[]
  /** A fixed (non-modular) dumbbell of this weight: hex rubber heads on a steel grip, no plates. */
  fixedKg?: number
  /** Its pieces as they are (a gripper's handles and spring, a bike's tubes), instead of a dumbbell's. */
  pieces?: BellPiece[]
  /** Added to its depth when layered with the body. */
  bias?: number
  /**
   * `legs`: layered between the far leg and the near one (the bike's frame), whatever its own depth;
   * `leg-l`/`leg-r`: just behind that leg, on its side of the frame (a crank and its pedal: they turn on the
   * leg's own side of the bike): between the frame and the near leg, or behind the far leg and the frame.
   * `arms`: just behind the nearer arm (an ab wheel, held between the hands).
   */
  layer?: 'legs' | 'leg-l' | 'leg-r' | 'arms'
}

/**
 * A modular (spin-lock) dumbbell, one side from the middle out, for plates of radius 9: knurled grip,
 * inner collar, three plates getting smaller, spin-lock nut, threaded bar end. `k` is along the axis.
 */
const BELL_SIDE: { k0: number; k1: number; r: number; kind: BellPiece['kind'] }[] = [
  { k0: 6, k1: 7.2, r: 3.2, kind: 'collar' },
  { k0: 7.2, k1: 10.2, r: 9, kind: 'plate' },
  { k0: 10.2, k1: 12.8, r: 7.6, kind: 'plate' },
  { k0: 12.8, k1: 14.8, r: 6, kind: 'plate' },
  { k0: 14.8, k1: 17, r: 3.6, kind: 'collar' },
  { k0: 17, k1: 18.2, r: 1.6, kind: 'bar' },
]
const BELL_HALF = 18.2

export interface BellPiece {
  /** `coil`: a coil spring (steel turns; a ring with a hole end-on). */
  kind: 'grip' | 'collar' | 'plate' | 'bar' | 'hex' | 'coil' | 'frame' | 'tyre'
  /** Along the axis from the bell's centre, k0 < k1. */
  k0: number
  k1: number
  r: number
  /** A `tyre`'s turn, degrees: where its spokes are. */
  spin?: number
}
/**
 * A plate's size from its weight, in rig units (about a cm): radius and thickness grow slower than the
 * weight so small plates still read. 2 kg is about the generic bell's inner plate.
 */
export function plateSize(kg: number): { r: number; w: number } {
  const k = Math.max(0.1, kg)
  return { r: 8.9 * Math.pow(k / 2, 0.33), w: Math.max(1.2, 2.6 * Math.sqrt(k / 2)) }
}

/**
 * One hex head of a fixed dumbbell from its weight, in rig units: `r` from the centre to a corner, `w` its
 * length along the handle. A 10 kg head is about 13 cm across and 8 cm long; both grow slower than the
 * weight (the head's volume carries it).
 */
export function hexSize(kg: number): { r: number; w: number } {
  const k = Math.max(0.5, kg) / 10
  return { r: 6.6 * Math.pow(k, 0.33), w: 8 * Math.pow(k, 0.34) }
}
/** Half the grip of a fixed dumbbell: the heads start here. */
const HEX_GRIP = 6.4
/** Held at one end (`handle: 'end'`): the fist's centre is this far in from the end of the grip. */
const END_HOLD = 3.6

/** One side of a bell loaded with `plates` (kg, inside out): inner collar, the plates, spin-lock nut, bar end. */
function loadedSide(plates: number[]): { k0: number; k1: number; r: number; kind: BellPiece['kind'] }[] {
  const out: { k0: number; k1: number; r: number; kind: BellPiece['kind'] }[] = [{ k0: 6, k1: 7.2, r: 3.2, kind: 'collar' }]
  let k = 7.2
  for (const kg of plates) {
    const { r, w } = plateSize(kg)
    out.push({ k0: k, k1: k + w, r, kind: 'plate' })
    k += w
  }
  out.push({ k0: k, k1: k + 2.2, r: 3.6, kind: 'collar' }, { k0: k + 2.2, k1: k + 3.4, r: 1.6, kind: 'bar' })
  return out
}

/** The bell's coaxial cylinders, both sides: the generic bell scaled to its plate size, or its actual plates. */
export function bellPieces(b: Bell): BellPiece[] {
  if (b.pieces) return b.pieces
  if (b.fixedKg !== undefined) {
    const { r, w } = hexSize(b.fixedKg)
    return [
      { kind: 'grip', k0: -HEX_GRIP, k1: HEX_GRIP, r: 1.6 },
      { kind: 'hex', k0: HEX_GRIP, k1: HEX_GRIP + w, r },
      { kind: 'hex', k0: -HEX_GRIP - w, k1: -HEX_GRIP, r },
    ]
  }
  const s = b.plates ? 1 : b.plateR / 9
  const side = (b.plates ? loadedSide(b.plates) : BELL_SIDE).map((p) => ({ kind: p.kind, k0: p.k0 * s, k1: p.k1 * s, r: p.r * s }))
  return [
    { kind: 'grip', k0: -6 * s, k1: 6 * s, r: 1.5 * s },
    ...side,
    ...side.map((p) => ({ ...p, k0: -p.k1, k1: -p.k0 })),
  ]
}

/**
 * Where the dumbbells are for a grip. A neutral handle runs across the forearm, front to back.
 * `plates` (kg per side, inside out) draws the actual load; unset, a generic bell. `fixedKg` draws a fixed
 * hex dumbbell of that weight instead (it wins over `plates`).
 */
export function bells(b: Body3, grip: Dumbbell['grip'], handle: Dumbbell['handle'] = 'across', plates?: number[], fixedKg?: number): Bell[] {
  const sized = (plateR: number): Pick<Bell, 'plateR' | 'halfLen' | 'plates' | 'fixedKg'> => {
    if (fixedKg !== undefined) {
      const { r, w } = hexSize(fixedKg)
      return { plateR: r, halfLen: HEX_GRIP + w, fixedKg }
    }
    if (!plates) return { plateR, halfLen: BELL_HALF * (plateR / 9) }
    const side = loadedSide(plates)
    return { plateR: Math.max(3.6, ...plates.map((kg) => plateSize(kg).r)), halfLen: side.at(-1)!.k1, plates }
  }
  if (grip === 'goblet') {
    const top = mul(add(b.left.hand, b.right.hand), 0.5)
    // upright, the hands cupping the underside of the top plates (or the nut of a bare handle)
    const sz = sized(12)
    const under = fixedKg !== undefined ? HEX_GRIP + 1.4 : plates ? 7.2 + 1.4 : 11
    return [{ key: 'bell', center: add(top, v3(0, under, 1.5)), axis: v3(0, 1, 0), ...sz }]
  }
  const one = (s: Side3, k: string): Bell => {
    const sz = sized(9)
    if (handle === 'across') return { key: k, center: s.hand, axis: X, ...sz }
    // held at one end: the fist (half as wide as `END_HOLD`) against the inner collar of the far head
    const grip = fixedKg !== undefined ? HEX_GRIP : 6 * (plates ? 1 : sz.plateR / 9)
    const off = handle === 'end' ? Math.max(0, grip - END_HOLD) : 0
    return { key: k, center: add(s.hand, mul(s.thumb, off)), axis: s.thumb, ...sz }
  }
  return grip === 'near' ? [one(b.left, 'bell-l')] : [one(b.left, 'bell-l'), one(b.right, 'bell-r')]
}

/** Hand gripper sizes, rig units: handle length and radius, how far the finger handle swings out at `fingers` 1. */
export const GRIPPER = { len: 13, r: 1.5, open: 6, spring: 2, closed: 2.4 }

/** The direction the gripper's finger handle moves away from the palm handle: out along the hand and off the palm. */
function gripperSqueeze(s: Side3): Vec3 {
  return norm(add(s.handU, s.palm))
}

/**
 * A hand gripper in the near hand as coaxial pieces the bell renderer draws: the palm handle against the
 * heel of the hand, the finger handle under the curled fingers (pushed out by `fingers`), both running
 * along the thumb axis down through the fist, joined above the thumb by a steel coil spring whose axis
 * stands square to the V. Keys `bell-l:…`, so they layer with the hand like a held bell.
 */
export function gripperPieces(b: Body3): Bell[] {
  const s = b.left
  const sq = gripperSqueeze(s)
  const w = s.thumb
  const palmAt = add(add(s.wrist, mul(s.handU, 4.8)), mul(s.palm, 1.2))
  const top = 6.4 // the spring sits this far up the thumb axis from the fist
  const bottom = 9
  const spring = add(add(palmAt, mul(sq, GRIPPER.closed / 2)), mul(w, top + GRIPPER.spring))
  const gap = GRIPPER.closed + GRIPPER.open * s.fingers
  const handle = (key: string, from: Vec3, to: Vec3): Bell => {
    const d = sub(to, from)
    const L = len(d)
    const wire = 3.2
    return {
      key,
      center: mul(add(from, to), 0.5),
      axis: norm(d),
      plateR: GRIPPER.r,
      halfLen: L / 2,
      pieces: [
        { kind: 'collar', k0: -L / 2, k1: -L / 2 + wire, r: 0.7 },
        { kind: 'plate', k0: -L / 2 + wire, k1: L / 2, r: GRIPPER.r },
      ],
    }
  }
  const springAxis = norm(cross(w, sq))
  return [
    handle('bell-l:palm', add(spring, mul(sq, -0.9)), add(palmAt, mul(w, -bottom))),
    handle('bell-l:fingers', add(spring, mul(sq, 0.9)), add(add(palmAt, mul(sq, gap)), mul(w, -bottom))),
    { key: 'bell-l:spring', center: spring, axis: springAxis, plateR: GRIPPER.spring, halfLen: 1.4, pieces: [{ kind: 'coil', k0: -1.4, k1: 1.4, r: GRIPPER.spring }] },
  ]
}

/** Ab wheel sizes, rig units: the wheel's radius and half its width, and how far each handle reaches past the fist. */
export const WHEEL = { r: 9.5, half: 2.2, past: 5, grip: 1.5 }

/**
 * An ab wheel between the two hands: the wheel itself, drawn just behind the nearer arm, and a handle through
 * each fist (keys `bell-l:…`, `bell-r:…`: drawn with that hand, its ends showing past it).
 */
export function wheelPieces(b: Body3): Bell[] {
  const center = mul(add(b.left.hand, b.right.hand), 0.5)
  const reach = Math.abs(b.right.hand.x - b.left.hand.x) / 2 + WHEEL.past
  const toe = (b.left.toe.z + b.right.toe.z) / 2
  const spin = (((center.z - toe) / WHEEL.r) * 180) / Math.PI
  const L = (reach - WHEEL.half) / 2
  const handle = (key: string, side: 1 | -1): Bell => ({
    key,
    center: add(center, mul(X, side * (WHEEL.half + L))),
    axis: X,
    plateR: WHEEL.grip,
    halfLen: L,
    pieces: [{ kind: 'grip', k0: -L, k1: L, r: WHEEL.grip }],
  })
  return [
    { key: 'wheel', layer: 'arms', center, axis: X, plateR: WHEEL.r, halfLen: WHEEL.half, pieces: [{ kind: 'tyre', k0: -WHEEL.half, k1: WHEEL.half, r: WHEEL.r, spin }] },
    handle('bell-l:handle', -1),
    handle('bell-r:handle', 1),
  ]
}

/** Everything held or used for a spec: its dumbbells (with these plates or fixed weight), a gripper, an ab wheel, the bike. */
export function heldItems(spec: AnimationSpec, b: Body3, plates?: number[], fixedKg?: number): Bell[] {
  return [
    ...(spec.dumbbell ? bells(b, spec.dumbbell.grip, spec.dumbbell.handle, plates, fixedKg) : []),
    ...(spec.gripper ? gripperPieces(b) : []),
    ...(spec.wheel ? wheelPieces(b) : []),
    ...(spec.bike ? bikePieces(b) : []),
  ]
}

/**
 * Stationary bike sizes, rig units (about a cm), forwards (z) from the pelvis and heights above the floor:
 * saddle top, bottom bracket (`bb`), crank length, handlebar, flywheel, the base's two feet (z) and half
 * width (`foot`), and the pedals' distance out from the middle.
 */
export const BIKE = {
  saddle: 89,
  bb: { z: 20, h: 28 },
  crank: 17,
  bar: { z: 52, h: 95, half: 21 },
  head: { z: 46, h: 76 },
  wheel: { z: 60, h: 32, r: 20, w: 4 },
  base: [-16, 78] as const,
  foot: 22,
  pedalOut: 14,
}

/** The floor's height (y, the body frame) under a body sitting on the bike: the saddle is under the glutes. */
export function bikeFloor(b: Body3): number {
  return trunkReach(b) + BIKE.saddle
}

/** A crank's pedal (where the ball of the foot pushes) for a crank angle, near (−1) or far (+1) side. */
export function pedalAt(b: Body3, crank: number, side: 1 | -1): Vec3 {
  const floor = bikeFloor(b)
  const a = rad(crank)
  return v3(side * BIKE.pedalOut, floor - BIKE.bb.h - BIKE.crank * Math.cos(a), BIKE.bb.z + BIKE.crank * Math.sin(a))
}

/**
 * The bike as coaxial pieces the bell renderer draws, in the body frame: saddle, seat tube, down tube and
 * column to the handlebar, the flywheel (a disc square to the figure's side), the base, and the cranks and
 * pedals at the body's `crank` angle. The frame (in the middle) layers behind the trunk and the near leg
 * and in front of the far leg (`layer: 'legs'`); the saddle and bar behind the whole body; each crank and
 * pedal just behind the leg on its side (`layer: 'leg-l'`/`'leg-r'`).
 */
export function bikePieces(b: Body3): Bell[] {
  const floor = bikeFloor(b)
  const at = (x: number, h: number, z: number) => v3(x, floor - h, z)
  // the frame between the legs (behind the near leg, over the far one); `bias` instead: behind the whole body
  const tube = (key: string, from: Vec3, to: Vec3, r: number, bias?: number): Bell => {
    const d = sub(to, from)
    const L = len(d)
    return { key: `bike-${key}`, center: mul(add(from, to), 0.5), axis: norm(d), plateR: r, halfLen: L / 2, ...(bias === undefined ? { layer: 'legs' as const } : { bias }), pieces: [{ kind: 'frame', k0: -L / 2, k1: L / 2, r }] }
  }
  const bb = at(0, BIKE.bb.h, BIKE.bb.z)
  const head = at(0, BIKE.head.h, BIKE.head.z)
  const bar = at(0, BIKE.bar.h, BIKE.bar.z)
  const w = BIKE.wheel
  const out: Bell[] = [
    // the frame pieces share one depth (between the legs), so this order is their draw order. The feet
    // cross under the base: their far halves (+x, the figure's right, away from every camera) behind it,
    // their near halves in front; then everything rising from the base
    ...BIKE.base.map((z, i) => tube(`foot${i}-far`, at(0, 2, z), at(BIKE.foot, 2, z), 2)),
    tube('base', at(0, 3, BIKE.base[0]), at(0, 3, BIKE.base[1]), 2.4),
    ...BIKE.base.map((z, i) => tube(`foot${i}-near`, at(-BIKE.foot, 2, z), at(0, 2, z), 2)),
    tube('upright', bb, at(0, 3, BIKE.bb.z), 2.6),
    tube('stay', bb, at(0, w.h, w.z), 2),
    tube('fork', at(0, w.h, w.z), at(0, 3, w.z + 6), 2.2),
    { key: 'bike-wheel', center: at(0, w.h, w.z), axis: X, plateR: w.r, halfLen: w.w / 2, layer: 'legs', pieces: [{ kind: 'frame', k0: -w.w / 2, k1: w.w / 2, r: w.r }] },
    tube('seat', at(0, BIKE.saddle - 3, -3), bb, 2.2),
    tube('down', bb, head, 2.6),
    tube('column', head, bar, 2.2),
    tube('bar', add(bar, v3(-BIKE.bar.half, 0, 0)), add(bar, v3(BIKE.bar.half, 0, 0)), 1.6, -3),
    tube('saddle', at(0, BIKE.saddle - 2.6, -11), at(0, BIKE.saddle - 2.6, 9), 2.6, -2),
  ]
  for (const side of [-1, 1] as const) {
    const p = pedalAt(b, side === -1 ? b.crank : b.crank + 180, side)
    const arm = side * (BIKE.pedalOut - 5)
    // just behind its own leg (near: −x, the figure's left), the crank before the pedal: by its leg, not its
    // own centre, which goes round and would cross the leg's depth (a pop each turn)
    const layer = side === -1 ? 'leg-l' : 'leg-r'
    out.push(
      { ...tube(`crank${side}`, v3(arm, bb.y, bb.z), v3(arm, p.y, p.z), 1.4), layer },
      { ...tube(`pedal${side}`, v3(side * (BIKE.pedalOut - 4.5), p.y, p.z), v3(side * (BIKE.pedalOut + 4.5), p.y, p.z), 1.6), layer },
    )
  }
  return out
}

/** A loop's frame (`AnimationSpec.loop`): the keyframes straight through, at an even pace, over and over. */
export function loopFrame(period: number, sec: number): Frame {
  const repT = (((sec % period) + period) % period) / period
  return { phase: 'down', phaseT: repT, depth: repT, repT }
}

/**
 * The lowest point of a foot's sole (largest y), from the same shapes the foot is drawn with: flat, it is
 * `ankleHeight` below the ankle; with the heel up, the ball of the foot is lower.
 */
export function soleY(s: Side3): number {
  const fd = norm(sub(s.toe, s.heel))
  // perpendicular to the foot, towards the sole (straight down when flat)
  const down = norm(sub(v3(0, 1, 0), mul(fd, fd.y)))
  const at = (along: number, below: number) => s.ankle.y + fd.y * along + down.y * below
  return Math.max(at(-BONES.heel, BONES.ankleHeight), at(BONES.foot * 0.72, BONES.ankleHeight * 0.75), at(BONES.foot, BONES.ankleHeight * 0.3))
}

/** An ellipsoid: centre and its three semi-axis vectors. */
interface Ell {
  c: Vec3
  e: [Vec3, Vec3, Vec3]
}

/** Heel and forefoot. */
function footShapes(s: Side3, sg: 1 | -1): Ell[] {
  const fd = norm(sub(s.toe, s.heel))
  // the ankle is a hinge: the foot's width runs along its axis, across both the shin and the foot (+X for
  // a foot flat on the floor under an upright shin). Unlike the world's up, that is defined for a foot
  // pointing straight down, and never flips the foot over (a hanging foot was drawn inside out).
  const l0 = cross(norm(sub(s.ankle, s.knee)), fd)
  const lat = len(l0) > 0.2 ? norm(l0) : mul(X, -sg)
  const up = cross(lat, fd)
  return [
    { c: add(add(s.ankle, mul(up, -1.6)), mul(fd, -0.6)), e: [mul(fd, 5.4), mul(lat, 3.5), mul(up, 4.4)] },
    { c: add(add(s.ankle, mul(up, -3.1)), mul(fd, 9)), e: [mul(fd, 10.6), mul(lat, 4.4), mul(up, 2.9)] },
  ]
}

/**
 * A fist: palm, four curled fingers (overlapping, so the outline shows a knuckle row), thumb. Or a flat
 * hand on the floor (`down` = the world's down in the body frame): palm down, fingers out along the
 * floor in the forearm's direction (straight ahead when the forearm stands upright, as in a push-up).
 */
function handShapes(s: Side3, sg: 1 | -1, kind: 'fist' | 'flat', down: Vec3): Ell[] {
  const fa = limbFrame(s.elbow, s.wrist, sg)
  if (kind === 'fist') {
    // in the hand's frame: its width runs towards the thumb, the curled fingers sit on the palm side
    const { handU: u, thumb: w, palm: o } = s
    // opening, the curled fingers move out with the gripper's finger handle
    const open = mul(gripperSqueeze(s), GRIPPER.open * s.fingers * 0.75)
    return [
      { c: add(s.wrist, mul(u, 3.4)), e: [mul(u, 3.8), mul(w, 3.5), mul(o, 1.7)] },
      ...FINGERS.map((g): Ell => ({ c: add(add(add(add(s.wrist, mul(u, g.u)), mul(w, g.w)), mul(o, 0.4)), open), e: [mul(u, g.len), mul(w, g.r), mul(o, 1.5)] })),
      { c: add(add(s.wrist, mul(u, 2.8)), mul(w, 3.1)), e: [mul(norm(add(u, mul(w, 0.6))), 3), mul(w, 1.1), mul(o, 1.1)] },
    ]
  }
  const up = mul(down, -1)
  let d = sub(fa.u, mul(down, dot(fa.u, down)))
  if (len(d) < 0.35) d = sub(v3(0, 0, 1), mul(down, down.z))
  d = norm(d)
  let w = norm(cross(up, d))
  // the thumb sits on the side towards the body's middle
  if (dot(w, X) * -sg < 0) w = mul(w, -1)
  const base = add(s.wrist, mul(down, 2))
  return [
    { c: add(base, mul(d, 3.6)), e: [mul(d, 4.2), mul(w, 3.7), mul(up, 1.5)] },
    ...[2.4, 0.8, -0.8, -2.3].map((o, i): Ell => {
      const l = [2.9, 3.2, 3.1, 2.5][i]!
      return { c: add(add(add(base, mul(d, 7.6 + l * 0.9)), mul(w, o * 1.05)), mul(down, 0.4)), e: [mul(d, l), mul(w, 0.92), mul(up, 0.9)] }
    }),
    { c: add(add(base, mul(d, 4.6)), mul(w, 4.4)), e: [mul(norm(add(d, mul(w, 0.7))), 2.9), mul(w, 1.1), mul(up, 1)] },
  ]
}

/** The kneecap: on the front of the knee, across it and along the leg (halfway between the thigh and the shin). */
export function kneecapShape(s: Side3, sg: 1 | -1): Ell {
  const thigh = limbFrame(s.hip, s.knee, sg)
  const front = norm(add(thigh.f, limbFrame(s.knee, s.ankle, sg).f))
  const across = norm(sub(thigh.o, mul(front, dot(thigh.o, front))))
  return { c: add(s.knee, mul(front, 3.4)), e: [mul(front, 3), mul(across, 3.6), mul(cross(front, across), 3.8)] }
}

/** Glutes, in the trunk's frame. */
function gluteShapes(b: Body3): Ell[] {
  return [-5.6, 5.6].map((x) => ({ c: add(add(add(b.pelvis, mul(X, x)), mul(b.spine, -0.06 * BONES.torso)), mul(b.chestN, -7)), e: [mul(X, 6.6), mul(b.spine, 7.4), mul(b.chestN, 5.4)] }))
}

/** How far an ellipsoid reaches along a unit direction. */
const ellReach = (s: Ell, dir: Vec3) => dot(s.c, dir) + Math.sqrt(s.e.reduce((q, a) => q + dot(a, dir) ** 2, 0))

/**
 * Points of the body surface that could touch the floor, each with how far it reaches along `down`:
 * limbs (sampled along their profiles), feet, hands, the trunk's cross-sections, glutes and head.
 */
export type Contact = 'upperArm' | 'forearm' | 'hand' | 'thigh' | 'shin' | 'foot' | 'trunk' | 'head'
function surfaceReach(b: Body3, down: Vec3, hands: 'fist' | 'flat'): { p: Vec3; reach: number; on: Contact; side?: 'l' | 'r' }[] {
  const out: { p: Vec3; reach: number; on: Contact; side?: 'l' | 'r' }[] = []
  for (const [s, sg, side] of [[b.left, -1, 'l'], [b.right, 1, 'r']] as const) {
    const limb = (a: Vec3, z: Vec3, prof: Profile, on: Contact, from = prof[0]!.t) => {
      for (let i = 0; i <= 8; i++) {
        const t = from + ((prof.at(-1)!.t - from) * i) / 8
        const { r } = sampleProfile(prof, t)
        const c = add(a, mul(sub(z, a), t))
        out.push({ p: c, reach: dot(c, down) + r, on, side })
      }
    }
    const ell = (on: Contact) => (e: Ell) => out.push({ p: e.c, reach: ellReach(e, down), on, side })
    // not the round cap over the shoulder joint: it swings with the arm, and the trunk covers that spot
    limb(s.shoulder, s.elbow, PROFILES.upperArm, 'upperArm', 0.2)
    limb(s.elbow, s.wrist, PROFILES.forearm, 'forearm')
    limb(s.hip, s.knee, PROFILES.thigh, 'thigh')
    limb(s.knee, s.ankle, PROFILES.shin, 'shin')
    footShapes(s, sg).forEach(ell('foot'))
    handShapes(s, sg, hands, down).forEach(ell('hand'))
  }
  for (const sec of TORSO)
    for (let k = 0; k < 16; k++) {
      const { p } = torsoSurface(b, sec.t, (k * 360) / 16)
      out.push({ p, reach: dot(p, down), on: 'trunk' })
    }
  for (const g of gluteShapes(b)) out.push({ p: g.c, reach: ellReach(g, down), on: 'trunk' })
  out.push({ p: b.head, reach: dot(b.head, down) + 9.6 * HEAD_SCALE, on: 'head' })
  return out
}

/**
 * How far each part of a body reaches along the world's down (its lowest point), optionally only one
 * side's limbs. The floor under a body lying or planking is the largest of them.
 */
export function reachOf(b: Body3, on: Contact, hands: 'fist' | 'flat' = 'fist', side?: 'l' | 'r'): number {
  return Math.max(...surfaceReach(b, worldDown(b), hands).filter((s) => s.on === on && (!side || !s.side || s.side === side)).map((s) => s.reach))
}
export function floorReach(b: Body3, hands: 'fist' | 'flat' = 'fist'): number {
  return Math.max(...surfaceReach(b, worldDown(b), hands).map((s) => s.reach))
}

/**
 * How far below the pelvis a seated body's underside reaches (world down): the glutes, the base of the
 * trunk and the tops of the thighs, which is what rests on a seat.
 */
/** How far the trunk's underside (the glutes) reaches below the pelvis: on a bike saddle, only that rests. */
function trunkReach(b: Body3): number {
  return Math.max(...surfaceReach(b, worldDown(b), 'fist').filter((s) => s.on === 'trunk').map((s) => s.reach))
}

export function seatReach(b: Body3): number {
  const down = worldDown(b)
  let r = trunkReach(b)
  for (const s of [b.left, b.right])
    for (let i = 0; i <= 6; i++) {
      // the top of the thigh, as far as a seat's front edge (beyond it the thigh is off the pad)
      const t = PROFILES.thigh[0]!.t + ((0.4 - PROFILES.thigh[0]!.t) * i) / 6
      r = Math.max(r, dot(add(s.hip, mul(sub(s.knee, s.hip), t)), down) + sampleProfile(PROFILES.thigh, t).r)
    }
  return r
}

/** Half the seat's width. */
const halfOf = (c: Chair) => (c.width === undefined ? CHAIR.half : c.width / 2)

/** One flat face of the chair on screen, back to front. */
export interface ChairFace {
  d: string
  /** `seat` (seat and backrest panel) or `frame` (legs, posts); `End` faces (across the chair) sit in shadow. */
  tone: 'seat' | 'seatEnd' | 'frame' | 'frameEnd'
  /** A highlight along the top edge. */
  rim?: string
  /** Its screen rectangle. */
  x0: number
  x1: number
  y0: number
  y1: number
}

/**
 * The chair as the camera sees it. Every camera is level, so a box standing upright shows only upright
 * faces, each a plain rectangle on screen: at most two per box (one along the chair, one across it),
 * rounded where they meet the silhouette. Boxes are drawn far to near; the rear posts are split at the
 * seat, so the seat never has to cross them.
 */
function chairFaces(chair: Chair, floorY: number, anchor: Vec3, view: View, placeW: (p: Vec3) => Vec, depthW: (p: Vec3) => number): ChairFace[] {
  const C = { ...CHAIR, half: halfOf(chair) }
  const seatTop = floorY - (chair.height ?? C.height)
  const seatLow = seatTop + C.seat
  const yaw = rad(chair.facing ?? 0)
  const c = v3(anchor.x + (chair.at.x ?? 0), 0, anchor.z + chair.at.z)
  // the chair's frame: x across (its own right), z towards where it faces
  const ax = v3(Math.cos(yaw), 0, -Math.sin(yaw))
  const az = v3(Math.sin(yaw), 0, Math.cos(yaw))
  const toW = (x: number, z: number) => add(c, add(mul(ax, x), mul(az, z)))
  type Box = { x: [number, number]; y: [number, number]; z: [number, number]; mat: 'seat' | 'frame'; r: number }
  const boxes: Box[] = [{ x: [-C.half, C.half], y: [seatTop, seatLow], z: [-C.deep, C.deep], mat: 'seat', r: 1.4 }]
  const L = C.leg
  const lx = C.half - L - 0.4
  const lz = C.deep - L - 0.4
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) boxes.push({ x: [sx * lx - L, sx * lx + L], y: [seatLow, floorY], z: [sz * lz - L, sz * lz + L], mat: 'frame', r: 0.5 })
    // rear post, up from the seat to the top of the backrest
    if (chair.back !== false) boxes.push({ x: [sx * lx - L, sx * lx + L], y: [seatTop - C.back, seatTop], z: [-lz - L, -lz + L], mat: 'frame', r: 0.7 })
  }
  // backrest panel between the posts, and a rail under the seat at the front
  if (chair.back !== false) boxes.push({ x: [-lx + L, lx - L], y: [seatTop - C.panel[1], seatTop - C.panel[0]], z: [-lz - C.rail / 2, -lz + C.rail / 2], mat: 'seat', r: 1 })
  boxes.push({ x: [-lx + L, lx - L], y: [seatLow, seatLow + 3.2], z: [lz - 0.9, lz + 0.9], mat: 'frame', r: 0.4 })
  const vd = viewDir(view)
  const f = (n: number) => n.toFixed(2)
  /** A rectangle with its own corner radius on the left and right. */
  const rect = (x0: number, x1: number, y0: number, y1: number, rl: number, rr: number) => {
    rl = Math.min(rl, (x1 - x0) / 2, (y1 - y0) / 2)
    rr = Math.min(rr, (x1 - x0) / 2, (y1 - y0) / 2)
    return `M${f(x0 + rl)},${f(y0)}H${f(x1 - rr)}Q${f(x1)},${f(y0)} ${f(x1)},${f(y0 + rr)}V${f(y1 - rr)}Q${f(x1)},${f(y1)} ${f(x1 - rr)},${f(y1)}H${f(x0 + rl)}Q${f(x0)},${f(y1)} ${f(x0)},${f(y1 - rl)}V${f(y0 + rl)}Q${f(x0)},${f(y0)} ${f(x0 + rl)},${f(y0)}Z`
  }
  const sx = dot(ax, vd)
  const sz = dot(az, vd)
  const out: { depth: number; faces: ChairFace[] }[] = []
  for (const b of boxes) {
    const y0 = placeW(v3(0, b.y[0], 0)).y
    const y1 = placeW(v3(0, b.y[1], 0)).y
    const xs = (pts: Vec3[]) => pts.map((p) => placeW(p).x)
    // the face along the chair (normal ±x) and the one across it (±z) that turn towards the camera
    const fx = sx > 0 ? b.x[1] : b.x[0]
    const fz = sz > 0 ? b.z[1] : b.z[0]
    const side = Math.abs(sx) > 0.02 ? xs([toW(fx, b.z[0]), toW(fx, b.z[1])]) : null
    const end = Math.abs(sz) > 0.02 ? xs([toW(b.x[0], fz), toW(b.x[1], fz)]) : null
    const all = [...(side ?? []), ...(end ?? [])]
    const x0 = Math.min(...all)
    const x1 = Math.max(...all)
    const tone = (e: boolean): ChairFace['tone'] => (b.mat === 'seat' ? (e ? 'seatEnd' : 'seat') : e ? 'frameEnd' : 'frame')
    const faces: ChairFace[] = []
    if (side && end) {
      // the silhouette in the side's tone, the end face over its part, rounded only on the outside
      const ex0 = Math.min(...end)
      const ex1 = Math.max(...end)
      faces.push({ d: rect(x0, x1, y0, y1, b.r, b.r), tone: tone(false), x0, x1, y0, y1 })
      faces.push({ d: rect(ex0, ex1, y0, y1, ex0 <= x0 + 1e-6 ? b.r : 0, ex1 >= x1 - 1e-6 ? b.r : 0), tone: tone(true), x0: ex0, x1: ex1, y0, y1 })
    } else faces.push({ d: rect(x0, x1, y0, y1, b.r, b.r), tone: tone(!side), x0, x1, y0, y1 })
    if (b.mat === 'seat') faces[0]!.rim = `M${f(x0 + b.r)},${f(y0 + 0.9)}H${f(x1 - b.r)}`
    out.push({ depth: depthW(toW((b.x[0] + b.x[1]) / 2, (b.z[0] + b.z[1]) / 2)), faces })
  }
  return out.sort((p, q) => p.depth - q.depth).flatMap((o) => o.faces)
}

/** Where a chair's legs touch the floor, in the world (for the contact shadow). */
function chairFeet(chair: Chair, anchor: Vec3): Vec3[] {
  const yaw = rad(chair.facing ?? 0)
  const c = v3(anchor.x + (chair.at.x ?? 0), 0, anchor.z + chair.at.z)
  return [-1, 1].flatMap((x) => [-1, 1].map((z) => add(c, v3(x * halfOf(chair) * Math.cos(yaw) + z * CHAIR.deep * Math.sin(yaw), 0, -x * halfOf(chair) * Math.sin(yaw) + z * CHAIR.deep * Math.cos(yaw)))))
}

export interface Figure {
  parts: Part[]
  /** The chair, if any: drawn behind the body (the body sits on it, or rests a foot or hand on it). */
  chair?: ChairFace[]
  floor: number
  place: (p: Vec3) => Vec
  depthOf: (p: Vec3) => number
  body: Body3
  /** Direction towards the viewer, in the body's frame (for facing tests on body-frame normals). */
  toViewer: Vec3
  /** Screen x span of what touches the floor, for the contact shadow. */
  contact: { x0: number; x1: number }
}

/**
 * A prop's depth when layered with the body: its centre's, nudged by `bias`; or, for `layer: 'legs'`,
 * between the far leg and the near one, nearer the far leg (from the side, that is behind the trunk too).
 */
export function bellDepth(b: Bell, fig: Pick<Figure, 'parts' | 'depthOf' | 'body'>): number {
  if (b.layer === 'legs') {
    const d = fig.parts.filter((p) => p.key === 'leg-l' || p.key === 'leg-r').map((p) => p.depth)
    if (d.length === 2) return Math.min(...d) + 0.3 * Math.abs(d[0]! - d[1]!)
  }
  if (b.layer === 'leg-l' || b.layer === 'leg-r') {
    const own = fig.parts.find((p) => p.key === b.layer)
    const other = fig.parts.find((p) => p.key === (b.layer === 'leg-l' ? 'leg-r' : 'leg-l'))
    if (own && other) {
      // the legs' depths can be close (a 3/4 view): placed by their gap, as the frame is (at 0.3 of it)
      const d = Math.abs(own.depth - other.depth)
      return own.depth >= other.depth ? other.depth + 0.65 * d : own.depth - 0.3 * d - 0.01
    }
  }
  if (b.layer === 'arms') {
    const arm = (s: 'l' | 'r') => fig.parts.filter((p) => p.key === `uarm-${s}` || p.key === `farm-${s}`).map((p) => p.depth)
    // by the hands, not the arms' draw order: that one changes as they reach out
    const leftNear = fig.depthOf(fig.body.left.hand) >= fig.depthOf(fig.body.right.hand)
    const [near, far] = leftNear ? [arm('l'), arm('r')] : [arm('r'), arm('l')]
    // over all of the far arm, even where that one's forearm comes over the near upper arm
    if (near.length && far.length) return Math.max(Math.min(...near) - 0.01, Math.max(...far) + 0.005)
  }
  return fig.depthOf(b.center) + 0.5 + (b.bias ?? 0)
}

interface FigureOptions {
  plant?: AnimationSpec['plant']
  pin?: AnimationSpec['pin']
  hands?: AnimationSpec['hands']
  chair?: Chair
  bike?: boolean
  wheel?: boolean
}
/** `figure` for a spec's options. */
export function figureFor(spec: AnimationSpec, body: Body3, view: View, origin: Vec): Figure {
  return figure(body, view, spec.anchor, origin, { plant: spec.plant, pin: spec.pin, hands: spec.hands, chair: spec.chair, bike: spec.bike, wheel: spec.wheel })
}

/**
 * Where a posed body goes for a camera, without laying it out: the floor, and `place` (body frame to the
 * screen) with the anchor at `origin`. All a dumbbell's trail needs (`figure` does the rest).
 */
export function placement(body: Body3, view: View, anchor: AnimationSpec['anchor'], origin: Vec, opts: FigureOptions = {}) {
  const { plant = 'both', pin = 'pelvis', hands = 'fist', chair, bike } = opts
  const down = worldDown(body)
  const reach = anchor === 'floor' ? surfaceReach(body, down, hands) : []
  const seated = anchor === 'pelvis' && chair !== undefined
  // world y of the floor (the body frame and the world share the pelvis as origin)
  const floorY =
    anchor === 'floor'
      ? Math.max(...reach.map((s) => s.reach))
      : seated
        ? seatReach(body) + (chair.height ?? CHAIR.height)
        : anchor === 'pelvis' && bike
          ? bikeFloor(body)
          : Math.max(soleY(body.left), soleY(body.right))
  const mid2 = (a: Vec3, b: Vec3) => mul(add(a, b), 0.5)
  // the anchor point in the world, put at `origin`: on the floor plane (ankle height) under what stays put
  let at: Vec3
  if (anchor === 'floor') {
    const w = toWorld(body, pin === 'feet' ? (plant === 'near' ? body.left.toe : plant === 'far' ? body.right.toe : mid2(body.left.toe, body.right.toe)) : pin === 'hands' ? mid2(body.left.hand, body.right.hand) : body.pelvis)
    at = v3(w.x, floorY - BONES.ankleHeight, w.z)
  } else if (seated || (anchor === 'pelvis' && bike)) at = v3(0, floorY - BONES.ankleHeight, 0)
  else {
    const planted = plant === 'near' ? body.left.ankle : plant === 'far' ? body.right.ankle : mid2(body.left.ankle, body.right.ankle)
    at = anchor === 'feet' ? v3(planted.x, floorY - BONES.ankleHeight, planted.z) : body.pelvis
  }
  const a = project(at, view)
  const placeW = (p: Vec3): Vec => {
    const q = project(p, view)
    return { x: q.x - a.x + origin.x, y: q.y - a.y + origin.y }
  }
  const place = (p: Vec3): Vec => placeW(toWorld(body, p))
  return { down, reach, seated, floorY, at, a, placeW, place }
}

/** `placement` for a spec's options. */
export const placementFor = (spec: AnimationSpec, body: Body3, view: View, origin: Vec) =>
  placement(body, view, spec.anchor, origin, { plant: spec.plant, pin: spec.pin, hands: spec.hands, chair: spec.chair, bike: spec.bike })

/**
 * Lay out a posed body for a camera, with the anchor at `origin`. Feet: the planted foot (or the middle
 * of both) stays put across the floor, and the floor stays at `origin.y + ankleHeight`.
 */
export function figure(body: Body3, view: View, anchor: AnimationSpec['anchor'], origin: Vec, opts: FigureOptions | AnimationSpec['plant'] = {}): Figure {
  const { plant = 'both', pin = 'pelvis', hands = 'fist', chair, bike, wheel } = typeof opts === 'string' ? { plant: opts } : opts
  const { down, reach, seated, floorY, at, a, placeW, place } = placement(body, view, anchor, origin, { plant, pin, hands, chair, bike })
  const depthOf = (p: Vec3) => project(toWorld(body, p), view).d
  const mid = depthOf(add(body.pelvis, mul(body.spine, BONES.torso / 2)))
  // standing with a chair: a wrist just above its seat, over it, rests there (one-arm row)
  const onSeat = (wrist: Vec3): boolean => {
    if (!chair || seated) return false
    const w = toWorld(body, wrist)
    const top = floorY - (chair.height ?? CHAIR.height)
    if (w.y < top - 8 || w.y > top + 1) return false
    const yaw = rad(chair.facing ?? 0)
    const dx = w.x - (at.x + (chair.at.x ?? 0))
    const dz = w.z - (at.z + chair.at.z)
    return Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) < halfOf(chair) && Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) < CHAIR.deep
  }
  const parts: Part[] = []
  const ell = (c: Vec3, e: [Vec3, Vec3, Vec3]) => ellipsoidPath(c, e, place)
  const avgDepth = (pts: Vec3[]) => pts.reduce((s, p) => s + depthOf(p), 0) / pts.length
  const limb = (key: string, pts: Vec3[], paths: string[], extra?: Partial<Part>) => {
    const depth = avgDepth(pts)
    parts.push({ key, paths, depth, far: depth < mid - 3, ...extra })
  }
  const vd = toBody(body, viewDir(view))
  /** A surface curve as a path, broken where it turns away from the camera. */
  const curve = (pts: { p: Vec3; n: Vec3 }[]) => {
    let d = ''
    let pen = false
    for (const { p, n } of pts) {
      if (dot(norm(n), vd) < 0.18) {
        pen = false
        continue
      }
      const q = place(p)
      d += `${pen ? 'L' : 'M'}${q.x.toFixed(2)},${q.y.toFixed(2)}`
      pen = true
    }
    return d
  }
  const range = (a: number, b: number, n = 12) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n)
  // Trunk and legs read as one body (group `core`), in a fixed order so nothing pops mid-rep.
  // Front and 3/4: the legs draw over the trunk (thighs come at the camera in a squat; their flat tops
  // never dome over the belly), the near leg over the far one. Back: the trunk draws over them. The seam fades around the crotch and comes
  // in partly as the thighs come forward: the crease of a squat seen from the front.
  // Side: the legs sit just behind and in front of the trunk, so arms never split the group, and the
  // seams fade around the hip, so the buttock runs into the thigh.
  const core = view !== 'side'
  // ...unless the legs lie away from the camera (a push-up seen from the front-left: they stretch out behind)
  const kneesAt = (depthOf(body.left.knee) + depthOf(body.right.knee)) / 2 - depthOf(body.pelvis)
  // (a rollout starts with the knees under the hips and ends stretched out: the trunk over them all along)
  const legsOver = (view === 'front' || view === 'quarter') && !wheel && kneesAt > -12
  const thighsAt = Math.max(...[body.left, body.right].map((s) => depthOf(s.knee) - depthOf(s.hip)))
  const crotch = place(add(body.pelvis, mul(body.spine, -4)))
  const hip = place(add(add(body.pelvis, mul(body.chestN, -2)), mul(body.spine, 1)))
  const fade = core ? { ...crotch, rx: 46, ry: 20, strength: 1 - 0.4 * smoothstep(6, 36, thighsAt) } : { ...hip, rx: 23, ry: 18, strength: 1 }
  for (const [name, s, sg] of [['l', body.left, -1], ['r', body.right, 1]] as const) {
    // Leg: thigh, shin, kneecap, foot (heel + forefoot).
    const shin = limbFrame(s.knee, s.ankle, sg)
    const thigh = limbFrame(s.hip, s.knee, sg)
    const kneecap = kneecapShape(s, sg)
    // the top rounds off over the hip, flattening as the thigh comes at the camera
    const comeAt = smoothstep(4, 30, Math.abs(depthOf(s.knee) - depthOf(s.hip)))
    // Legs drawn over the trunk (front, 3/4): a thigh hanging straight down meets the trunk along the
    // groin crease (high at the hip, low at the crotch) instead of doming up over the belly; as it swings
    // at the camera (squat) it grows back to the full rounded top, which then sits below the belly anyway.
    const fullCap = 1 - (view === 'front' ? 0.6 : 0.3) * comeAt
    const T0 = PROFILES.thigh[0]!.t
    const hipOut = sub2(place(s.hip), place(body.pelvis))
    // the crease only reads with the trunk upright over the thigh: it fades as the hip folds (hinge, squat)
    const hipFlex = (Math.acos(Math.max(-1, Math.min(1, -dot(thigh.u, body.spine)))) * 180) / Math.PI
    const crease = Math.min(1 - comeAt, 1 - smoothstep(12, 45, hipFlex))
    const thighPath = legsOver
      ? limbOutline(s.hip, s.knee, PROFILES.thigh, view, place, fullCap * (1 - crease), { outer: lerp(T0, 0.06, crease), inner: lerp(T0, 0.26, crease), outward: hipOut })
      : limbOutline(s.hip, s.knee, PROFILES.thigh, view, place, fullCap)
    const shinPath = limbOutline(s.knee, s.ankle, PROFILES.shin, view, place)
    const kneeBend = (Math.acos(Math.max(-1, Math.min(1, dot(thigh.u, shin.u)))) * 180) / Math.PI
    // only lying down do the thigh and shin cross on screen (knees up, seen from the feet)
    const segments = anchor === 'floor' ? { thigh: thighPath, shin: shinPath, near: avgDepth([s.knee, s.ankle]) > avgDepth([s.hip, s.knee]) ? ('shin' as const) : ('thigh' as const), cover: smoothstep(20, 55, kneeBend) * smoothstep(0, 1.5, Math.abs(depthOf(s.ankle) - depthOf(s.hip))) } : undefined
    limb(`leg-${name}`, core ? [s.hip, s.knee, s.ankle] : [s.hip, s.knee, s.ankle, s.toe], [
      thighPath,
      shinPath,
      ell(kneecap.c, kneecap.e),
      ...footShapes(s, sg).map((f) => ell(f.c, f.e)),
    ], core ? { group: 'core', fade, far: false, depth: (legsOver ? mid + 0.05 : mid - 1) - sg * 0.01, segments } : { group: 'core', fade, depth: mid + sg * -0.5, segments })
    // Arm: upper arm with the deltoid, then forearm and hand. The forearm gets its own outline only
    // when it is in front of the upper arm (a bent arm seen from the front), so it never blobs.
    const ua = limbFrame(s.shoulder, s.elbow, sg)
    const upperD = avgDepth([s.shoulder, s.elbow])
    const foreD = avgDepth([s.elbow, s.wrist])
    const armFar = (upperD + foreD) / 2 < mid - 3
    // An upper arm hanging from the far side of the torso stays behind the trunk, however the torso
    // leans (depth alone flips it on top at the bottom of a squat seen from 3/4).
    const shoulderMid = add(body.pelvis, mul(body.spine, BONES.torso - 7))
    const farShoulder = depthOf(s.shoulder) < depthOf(shoulderMid) - 4
    const upperDepth = farShoulder ? Math.min(upperD, foreD, mid - 0.5) : Math.min(upperD, foreD)
    // ...and so does its forearm, unless it comes well out in front (a goblet held at the chest): a far
    // hand hanging under a hinged torso sits about level with the body, and depth alone flips it over
    // the trunk and legs partway through the rep.
    // A forearm reaching back behind the head (overhead triceps extension) goes behind the trunk, which
    // holds the head, even though its upper arm (elbow up in front) stays in front.
    // (front view only: from the side or 3/4 the forearm passes beside the head, and switching there pops)
    const behindHead = view === 'front' && dot(s.wrist, down) < dot(body.neckBase, down) && depthOf(s.wrist) < depthOf(body.head) - 6
    const foreDepth = behindHead ? Math.min(foreD, mid - 0.5) : farShoulder && foreD < mid + 2 ? upperDepth + 0.01 : Math.max(upperD, foreD) + 0.01
    // behind the body = dimmer, fading in and out with depth rather than switching
    const dim = lerp(0.62, 1, smoothstep(mid - 6, mid, (upperD + foreD) / 2))
    limb(`uarm-${name}`, [s.shoulder, s.elbow], [
      ell(add(add(s.shoulder, mul(ua.u, 4.2)), mul(ua.o, 1)), [mul(ua.u, 9.6), mul(ua.f, 7.6), mul(ua.o, 7.2)]),
      limbOutline(s.shoulder, s.elbow, PROFILES.upperArm, view, place),
    ], { group: `arm-${name}`, far: armFar, dim, depth: upperDepth })
    limb(`farm-${name}`, [s.elbow, s.wrist], [
      limbOutline(s.elbow, s.wrist, PROFILES.forearm, view, place),
      // open hands only where they rest on the floor; a raised hand stays a fist
      ...handShapes(s, sg, hands === 'flat' && (dot(s.wrist, down) > floorY - 12 || onSeat(s.wrist)) ? 'flat' : 'fist', down).map((h) => ell(h.c, h.e)),
    ], { group: `arm-${name}`, far: armFar, dim, depth: foreDepth, edge: smoothstep(1.5, 6, foreD - upperD) })
  }
  // Trunk: torso, glutes, chest, neck, head.
  const hx = (q: number[]) => add(add(add(body.head, mul(X, q[0]!)), mul(body.headUp, q[1]!)), mul(body.headFwd, q[2]!))
  const k = HEAD_SCALE
  const head = (s: { at: number[]; r: number[] }, flip = 1) =>
    ell(hx([s.at[0]! * flip * k, s.at[1]! * k, s.at[2]! * k]), [mul(X, s.r[0]! * k), mul(body.headUp, s.r[1]! * k), mul(body.headFwd, s.r[2]! * k)])
  const tx = (x: number, t: number, f: number) => add(add(add(body.pelvis, mul(X, x)), mul(body.spine, t * BONES.torso)), mul(body.chestN, f))
  const torsoE = (c: Vec3, r: number[]) => ell(c, [mul(X, r[0]!), mul(body.spine, r[1]!), mul(body.chestN, r[2]!)])
  parts.push({
    key: 'trunk',
    paths: [
      torsoOutline(body, view, place),
      // glutes: behind the body, so not from the front, where they would hang below the crotch
      ...(view === 'front' ? [] : gluteShapes(body).map((g) => ell(g.c, g.e))),
      torsoE(tx(-6.8, 0.77, 9.6), [7.2, 5.2, 4.6]),
      torsoE(tx(6.8, 0.77, 9.6), [7.2, 5.2, 4.6]),
      // trapezius: the slope from the neck down to the shoulders
      torsoE(tx(-6.4, 0.97, -1.2), [8.6, 4.6, 6]),
      torsoE(tx(6.4, 0.97, -1.2), [8.6, 4.6, 6]),
      limbOutline(add(body.neckBase, mul(body.chestN, 0.6)), add(body.neckBase, mul(body.headUp, BONES.neck + 4)), PROFILES.neck, view, place),
      head(HEAD.cranium),
      head(HEAD.face),
      head(HEAD.chin),
      head(HEAD.nose),
      head(HEAD.ear),
      head(HEAD.ear, -1),
    ],
    depth: mid,
    far: false,
    group: 'core',
    fade,
    lines: formLines(),
  })

  function formLines(): string[] {
    const ts = (t: number, phi: number) => torsoSurface(body, t, phi)
    const lines: string[] = []
    for (const sgn of [1, -1]) {
      // collarbone, lower edge of the chest, shoulder blade
      lines.push(curve(range(10, 52).map((ph) => ts(0.955 - 0.03 * Math.sin(rad((ph - 10) * 2.2)), sgn * ph))))
      lines.push(curve(range(10, 58).map((ph) => ts(0.66 + 0.05 * ((ph - 10) / 48) ** 1.6, sgn * ph))))
      lines.push(curve(range(0, 1, 14).map((u) => ts(0.62 + 0.24 * u, sgn * (162 - 22 * Math.sin(Math.PI * u))))))
      // fold under each glute, on the glute's own surface
      const c = tx(sgn * 5.6, -0.06, -7)
      lines.push(
        curve(
          range(-60, 70).map((a) => {
            const ux = sgn * Math.sin(rad(a)) * 0.92
            const uy = -Math.cos(rad(a)) * 0.92
            const uz = -0.38
            const p = add(add(add(c, mul(X, 6.6 * ux)), mul(body.spine, 7.4 * uy)), mul(body.chestN, 5.4 * uz))
            return { p, n: add(add(mul(X, ux / 6.6), mul(body.spine, uy / 7.4)), mul(body.chestN, uz / 5.4)) }
          }),
        ),
      )
    }
    // centre line of the abs, spine
    lines.push(curve(range(0.2, 0.64).map((t) => ts(t, 0))))
    lines.push(curve(range(0.12, 0.98).map((t) => ts(t, 180))))
    return lines.filter((l) => l.length > 0)
  }
  // Arms reaching across the front should cover the trunk; sort by depth, stable.
  parts.sort((p, q) => p.depth - q.depth)
  // contact shadow: under the feet, or under everything touching the floor
  const xs =
    anchor === 'floor'
      ? reach.filter((r) => r.reach > floorY - 4).map((r) => place(r.p).x)
      : [body.left, body.right].flatMap((sd) => [place(sd.heel).x, place(sd.toe).x])
  const chairDraw = chair ? chairFaces(chair, floorY, at, view, placeW, (p) => project(p, view).d) : undefined
  if (chair) for (const p of chairFeet(chair, at)) xs.push(placeW(v3(p.x, floorY, p.z)).x)
  if (bike) for (const z of [BIKE.base[0], BIKE.base[1]]) for (const x of [-BIKE.foot, BIKE.foot]) xs.push(place(v3(x, floorY, z)).x)
  return { parts, chair: chairDraw, floor: floorY - a.y + origin.y, place, depthOf, body, toViewer: vd, contact: { x0: Math.min(...xs), x1: Math.max(...xs) } }
}

// ── Muscles ────────────────────────────────────────────────────────────────

/**
 * A muscle's area on the body surface: a range along the segment (`t`) and around it (`phi`).
 * `taper` (default 1) narrows the ends into a spindle; blocks like the abs use less.
 */
type Patch =
  | { on: 'torso'; t: [number, number]; phi: [number, number]; sym?: boolean; taper?: number }
  | { on: 'upperArm' | 'forearm' | 'thigh' | 'shin'; t: [number, number]; phi: [number, number]; taper?: number }

const absRow = (t: [number, number]): Patch => ({ on: 'torso', t, phi: [2.5, 17], sym: true, taper: 0.15 })

/**
 * Where each muscle lies on the body surface, split into heads where it helps the shape read.
 * Limb patches apply to both sides (phi 0 = front, 90 = outer side, 180 = back, -90 = inner).
 */
export const MUSCLES: Record<Muscle, Patch[]> = {
  chest: [{ on: 'torso', t: [0.68, 0.93], phi: [6, 66], sym: true, taper: 0.6 }],
  abs: [absRow([0.14, 0.29]), absRow([0.31, 0.43]), absRow([0.45, 0.55]), absRow([0.57, 0.66])],
  obliques: [{ on: 'torso', t: [0.12, 0.6], phi: [24, 84], sym: true }],
  lats: [{ on: 'torso', t: [0.4, 0.86], phi: [94, 150], sym: true }],
  upperBack: [{ on: 'torso', t: [0.6, 0.9], phi: [152, 178], sym: true, taper: 0.6 }],
  traps: [{ on: 'torso', t: [0.86, 1.04], phi: [128, 179], sym: true, taper: 0.6 }],
  lowerBack: [{ on: 'torso', t: [0.06, 0.52], phi: [163, 179], sym: true, taper: 0.5 }],
  glutes: [{ on: 'torso', t: [-0.13, 0.15], phi: [112, 178], sym: true, taper: 0.6 }, { on: 'thigh', t: [-0.06, 0.14], phi: [125, 235] }],
  hipFlexors: [{ on: 'thigh', t: [-0.04, 0.14], phi: [-40, 40], taper: 0.6 }],
  quads: [
    { on: 'thigh', t: [0.12, 0.88], phi: [-24, 26] }, // rectus femoris
    { on: 'thigh', t: [0.1, 0.9], phi: [32, 112] }, // vastus lateralis
    { on: 'thigh', t: [0.5, 0.96], phi: [-66, -28] }, // vastus medialis
  ],
  hamstrings: [
    { on: 'thigh', t: [0.16, 0.9], phi: [124, 177] },
    { on: 'thigh', t: [0.16, 0.9], phi: [183, 236] },
  ],
  calves: [
    { on: 'shin', t: [0.06, 0.58], phi: [108, 177] },
    { on: 'shin', t: [0.06, 0.58], phi: [183, 252] },
  ],
  frontDelts: [{ on: 'upperArm', t: [-0.08, 0.3], phi: [-42, 40] }],
  sideDelts: [{ on: 'upperArm', t: [-0.08, 0.3], phi: [46, 124] }],
  rearDelts: [{ on: 'upperArm', t: [-0.08, 0.3], phi: [130, 222] }],
  biceps: [
    { on: 'upperArm', t: [0.32, 0.9], phi: [-52, 50] },
    { on: 'upperArm', t: [0.42, 0.9], phi: [54, 86] }, // brachialis: elbow flexor, lumped with the biceps
  ],
  triceps: [{ on: 'upperArm', t: [0.32, 0.92], phi: [122, 238] }],
  forearmFlexors: [
    { on: 'forearm', t: [0.04, 0.66], phi: [-75, 38] },
    { on: 'forearm', t: [0.02, 0.56], phi: [44, 124] }, // brachioradialis: lights with the front forearm (hammer curls)
  ],
  forearmExtensors: [{ on: 'forearm', t: [0.04, 0.66], phi: [128, 240] }],
  grip: [{ on: 'forearm', t: [0.64, 1], phi: [-90, 90], taper: 0.5 }],
  cardio: [{ on: 'torso', t: [0.72, 0.84], phi: [-40, -14], taper: 0.5 }],
}

/** Body that is no tracked muscle but drawn in the muscle tone so the figure reads as anatomy. */
export const NEUTRAL: Patch[] = [
  { on: 'shin', t: [0.08, 0.8], phi: [-22, 62] }, // tibialis
  { on: 'thigh', t: [0.04, 0.6], phi: [-122, -72] }, // adductors
]

/** A muscle (or neutral) shape on one part, as a closed path in screen space. */
export interface Region {
  part: string
  d: string
  /** Where the shape faces the camera most (its highlight), its rough radius on screen, and how squarely it faces (0..1). */
  hot: { x: number; y: number; r: number; facing: number }
  /** For a leg: which segment the shape lies on (see `Part.segments`). */
  seg?: 'thigh' | 'shin'
}

type SurfaceAt = (t: number, phi: number) => { p: Vec3; n: Vec3 }

/**
 * Screen outline of the visible part of a surface patch. Muscles are spindles: the patch narrows
 * towards its ends. Each row across the patch keeps the angles that face the camera; the rows'
 * ends make the two sides of the shape, which is then clipped to its body part when drawn.
 */
function patchOutline(at: SurfaceAt, t0: number, t1: number, p0: number, p1: number, taper: number, vd: Vec3, place: (p: Vec3) => Vec): Omit<Region, 'part'> | null {
  const NT = 14
  const NP = 18
  const left: Vec[] = []
  const right: Vec[] = []
  const mid = (p0 + p1) / 2
  let best = { p: v3(0, 0, 0), facing: -1 }
  // every visible point, placed only if the hull is needed (rarely)
  const seen: Vec3[] = []
  for (let i = 0; i <= NT; i++) {
    const u = i / NT
    const t = lerp(t0, t1, u)
    // full through the belly, rounding off quickly at the ends
    const spindle = 0.2 + 0.8 * Math.sin(Math.PI * u) ** 0.35
    const half = ((p1 - p0) / 2) * (1 - taper * (1 - spindle))
    let lo: Vec3 | null = null
    let hi: Vec3 | null = null
    for (let j = 0; j <= NP; j++) {
      const ph = mid - half + (2 * half * j) / NP
      const sp = at(t, ph)
      const facing = dot(norm(sp.n), vd)
      if (facing > 0.04) {
        if (lo === null) lo = sp.p
        hi = sp.p
        seen.push(sp.p)
        // the highlight sits at the most camera-facing point, kept off the very ends of the spindle
        const f = facing * (0.75 + 0.25 * Math.sin(Math.PI * u))
        if (f > best.facing) best = { p: sp.p, facing: f }
      }
    }
    if (lo === null || hi === null) continue
    left.push(place(lo))
    right.push(place(hi))
  }
  if (left.length < 2) return null
  let pts = [...left, ...right.reverse()]
  // a patch seen end-on (a thigh pointing at the camera) can fold over itself: use the hull of what shows
  if (selfIntersects(pts)) pts = convexHull(seen.map(place))
  const xs = pts.map((q) => q.x)
  const ys = pts.map((q) => q.y)
  const r = (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys)) / 4
  return { d: smoothClosed(pts), hot: { ...place(best.p), r, facing: Math.min(1, best.facing) } }
}

/** Whether a closed polygon's edges cross (neighbouring edges excepted). */
export function selfIntersects(pts: Vec[]): boolean {
  const n = pts.length
  const cr = (a: Vec, b: Vec, c: Vec) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
  for (let i = 0; i < n; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % n]!
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const c = pts[j]!
      const d = pts[(j + 1) % n]!
      if (cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0) return true
    }
  }
  return false
}

/** Convex hull (monotone chain), counter-clockwise. */
export function convexHull(pts: Vec[]): Vec[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y)
  if (p.length < 3) return p
  const cr = (o: Vec, a: Vec, b: Vec) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lower: Vec[] = []
  for (const q of p) {
    while (lower.length >= 2 && cr(lower.at(-2)!, lower.at(-1)!, q) <= 0) lower.pop()
    lower.push(q)
  }
  const upper: Vec[] = []
  for (const q of p.reverse()) {
    while (upper.length >= 2 && cr(upper.at(-2)!, upper.at(-1)!, q) <= 0) upper.pop()
    upper.push(q)
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

function patchRegions(fig: Figure, view: View, patches: Patch[]): Region[] {
  const b = fig.body
  const vd = fig.toViewer
  void view
  const out: Region[] = []
  const add1 = (part: string, at: SurfaceAt, patch: Patch, flip = false) => {
    const [p0, p1] = flip ? [-patch.phi[1], -patch.phi[0]] : patch.phi
    const shape = patchOutline(at, patch.t[0], patch.t[1], p0, p1, patch.taper ?? 1, vd, fig.place)
    if (shape) out.push({ part, ...shape, ...(patch.on === 'thigh' || patch.on === 'shin' ? { seg: patch.on } : {}) })
  }
  for (const patch of patches) {
    if (patch.on === 'torso') {
      const at = torsoSurfaceAt(b)
      add1('trunk', at, patch)
      if (patch.sym) add1('trunk', at, patch, true)
      continue
    }
    for (const [name, side, sgn] of [['l', b.left, -1], ['r', b.right, 1]] as const) {
      const [a, z, part] =
        patch.on === 'upperArm' ? [side.shoulder, side.elbow, 'uarm'] : patch.on === 'forearm' ? [side.elbow, side.wrist, 'farm'] : patch.on === 'thigh' ? [side.hip, side.knee, 'leg'] : [side.knee, side.ankle, 'leg']
      const prof = PROFILES[patch.on]
      // forearm muscles turn with the forearm (`twist`): the flexors follow the palm
      const turn = patch.on === 'forearm' ? side.twist : 0
      const surface = limbSurfaceAt(a, z, prof, sgn)
      add1(`${part}-${name}`, (t, ph) => surface(t, ph + turn), patch)
    }
  }
  return out
}

/** Shapes of a muscle as the camera sees it, one per visible patch and side. */
export function muscleRegions(fig: Figure, view: View, m: Muscle): Region[] {
  return patchRegions(fig, view, MUSCLES[m])
}
export function neutralRegions(fig: Figure, view: View): Region[] {
  return patchRegions(fig, view, NEUTRAL)
}

// ── Timeline ────────────────────────────────────────────────────────────────

export type Phase = 'down' | 'pauseBottom' | 'up' | 'pauseTop'
export const PHASES: Phase[] = ['down', 'pauseBottom', 'up', 'pauseTop']

/** Seconds per phase. Pauses get a short minimum so the turnaround never looks robotic. */
export function phaseDurations(t: Tempo): Record<Phase, number> {
  return { down: Math.max(0.6, t.down), pauseBottom: Math.max(0.25, t.pauseBottom), up: Math.max(0.6, t.up), pauseTop: Math.max(0.45, t.pauseTop) }
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

interface Frame {
  phase: Phase
  phaseT: number
  /** 0 = top pose, 1 = bottom pose (eased). */
  depth: number
  repT: number
}

export function frameAt(tempo: Tempo, sec: number): Frame {
  const d = phaseDurations(tempo)
  const total = PHASES.reduce((s, p) => s + d[p], 0)
  let t = ((sec % total) + total) % total
  const repT = t / total
  for (const phase of PHASES) {
    if (t <= d[phase]) {
      const phaseT = t / d[phase]
      const depth = phase === 'down' ? easeInOut(phaseT) : phase === 'pauseBottom' ? 1 : phase === 'up' ? 1 - easeInOut(phaseT) : 0
      return { phase, phaseT, depth, repT }
    }
    t -= d[phase]
  }
  return { phase: 'pauseTop', phaseT: 1, depth: 0, repT: 1 }
}

/** How hard the main muscles work, 0..1: building on the way down, peaking at the bottom and the drive. */
export function effort(f: Frame): number {
  switch (f.phase) {
    case 'down':
      return 0.35 + 0.45 * f.phaseT
    case 'pauseBottom':
      return 0.85
    case 'up':
      return 1 - 0.55 * f.phaseT
    default:
      return 0.35
  }
}

/** The standing figure's frame; `frameBox` grows it (same shape) when a movement reaches outside. */
export const BASE_BOX = { x: 34, y: 18, w: 172, h: 204 }
/** A close-up is at most this many times the standard frame's scale: both hands, or one (a gripper). */
const HANDS_ZOOM = { both: 1.6, one: 2.6 }

/**
 * The close-up frame (`frame: 'hands'`): the standard frame's shape, fitted to the elbows, hands and what
 * they hold over the whole rep (only the near arm when one hand works), centred on them, never zoomed in
 * past `HANDS_ZOOM`.
 */
function handsBox(spec: AnimationSpec, view: View, origin: Vec): string {
  const b = BASE_BOX
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  // one working hand: frame just that arm
  const one = spec.gripper === true || spec.dumbbell?.grip === 'near'
  for (let i = 0; i <= 20; i++) {
    const f = figureFor(spec, solve3(poseAlong(spec.keyframes, i / 20)), view, origin)
    const pts: [Vec3, number][] = []
    for (const s of one ? [f.body.left] : [f.body.left, f.body.right]) pts.push([s.elbow, 6], [s.wrist, 5], [s.hand, 6])
    for (const bell of heldItems(spec, f.body)) for (const k of [-1, 1]) pts.push([add(bell.center, mul(bell.axis, k * bell.halfLen)), bell.plateR])
    for (const [p, r] of pts) {
      const q = f.place(p)
      minX = Math.min(minX, q.x - r)
      maxX = Math.max(maxX, q.x + r)
      minY = Math.min(minY, q.y - r)
      maxY = Math.max(maxY, q.y + r)
    }
  }
  const pad = 10
  const k = Math.max(1 / (one ? HANDS_ZOOM.one : HANDS_ZOOM.both), (maxX - minX + 2 * pad) / b.w, (maxY - minY + 2 * pad) / b.h)
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const r1 = (n: number) => Math.round(n * 10) / 10
  return `${r1(cx - (b.w * k) / 2)} ${r1(cy - (b.h * k) / 2)} ${r1(b.w * k)} ${r1(b.h * k)}`
}

/** Width over height of the frame for floor exercises. */
export const FLOOR_ASPECT = 1.5

/**
 * One camera frame for a whole animation, so it never moves mid-rep: the base box, grown about its
 * bottom centre (the floor stays put) to hold the head, hands and bells at every point of the rep.
 */
export function frameBox(spec: AnimationSpec, view: View, origin: Vec, pad = 6): string {
  const b = BASE_BOX
  if (spec.frame === 'hands') return handsBox(spec, view, origin)
  const floor = spec.anchor === 'floor'
  // a chair reaches out past the body: that frame is centred on what it holds instead of on the figure
  const fit = floor || spec.chair !== undefined || spec.bike === true
  let minX = fit ? Infinity : b.x, maxX = fit ? -Infinity : b.x + b.w, minY = floor ? Infinity : b.y
  for (let i = 0; i <= 20; i++) {
    const f = figureFor(spec, solve3(poseAlong(spec.keyframes, i / 20)), view, origin)
    const pts: [Vec3, number][] = [[f.body.head, BONES.headR], [f.body.left.elbow, 5], [f.body.right.elbow, 5], [f.body.left.toe, 4], [f.body.right.toe, 4], [f.body.left.heel, 4], [f.body.right.heel, 4]]
    for (const s of [f.body.left, f.body.right]) pts.push([s.hand, 5], [s.knee, 7], [s.shoulder, 8])
    if (floor) for (const t of [0.15, 0.5, 0.85]) pts.push([add(f.body.pelvis, mul(f.body.spine, t * BONES.torso)), 14])
    for (const bell of heldItems(spec, f.body))
      // long pieces (the bike's tubes) by their ends, a dumbbell by a circle round it
      if (bell.pieces) for (const k of [-1, 1]) pts.push([add(bell.center, mul(bell.axis, k * bell.halfLen)), bell.plateR + 1])
      else pts.push([bell.center, bell.halfLen + 2])
    for (const [p, r] of pts) {
      const q = f.place(p)
      minX = Math.min(minX, q.x - r - pad)
      maxX = Math.max(maxX, q.x + r + pad)
      minY = Math.min(minY, q.y - r - pad)
    }
    // the chair: every face
    for (const face of f.chair ?? []) {
      minX = Math.min(minX, face.x0 - pad)
      maxX = Math.max(maxX, face.x1 + pad)
    }
  }
  const bottom = b.y + b.h
  const r1 = (n: number) => Math.round(n * 10) / 10
  if (floor) {
    // lying: a wide frame of fixed shape, centred on the body, the floor where it is when standing
    const w = Math.max(maxX - minX, (bottom - minY) * FLOOR_ASPECT)
    const cx0 = (minX + maxX) / 2
    return `${r1(cx0 - w / 2)} ${r1(bottom - w / FLOOR_ASPECT)} ${r1(w)} ${r1(w / FLOOR_ASPECT)}`
  }
  if (fit) {
    // the standard frame's shape and size (bigger only if needed), centred on its content, floor put
    const k = Math.max(1, (bottom - minY) / b.h, (maxX - minX) / b.w)
    const cx0 = (minX + maxX) / 2
    return `${r1(cx0 - (b.w * k) / 2)} ${r1(bottom - b.h * k)} ${r1(b.w * k)} ${r1(b.h * k)}`
  }
  const cx = b.x + b.w / 2
  const k = Math.max(1, (bottom - minY) / b.h, (2 * Math.max(cx - minX, maxX - cx)) / b.w)
  return `${r1(cx - (b.w * k) / 2)} ${r1(bottom - b.h * k)} ${r1(b.w * k)} ${r1(b.h * k)}`
}
