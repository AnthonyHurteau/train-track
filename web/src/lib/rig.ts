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
 * Views are cameras on the same pose: side (from the figure's left), front, back.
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
}

export interface Pose {
  lean: number
  neck: number
  near: Limbs
  far?: Partial<Limbs>
}

export type View = 'side' | 'front' | 'back'

export interface AnimationSpec {
  /** Cameras worth showing, best first. Default: side, front. */
  views?: View[]
  /** What stays put: the feet (squats, standing) or the pelvis (seated, lying). */
  anchor: 'feet' | 'pelvis'
  /** `goblet`: one bell upright in both hands at the chest. `pair`: one in each hand. `near`: left hand only. */
  dumbbell?: { grip: 'goblet' | 'pair' | 'near' }
  /** Top (start) first, bottom last. */
  keyframes: Pose[]
  tempo?: Tempo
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

export const BONES = {
  torso: 50, neck: 5, headR: 10.5, upperArm: 29, forearm: 26, hand: 4, thigh: 43, shin: 42, foot: 19, heel: 5,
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
const LIMB_KEYS = ['upperArm', 'forearm', 'thigh', 'shin', 'foot', 'armOut', 'forearmOut', 'legOut', 'shinOut', 'footOut'] as const

export function limbsOf(p: Pose, side: 'near' | 'far'): Limbs {
  return side === 'near' ? p.near : { ...p.near, ...p.far }
}

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const l = (x: Limbs, y: Limbs) => {
    const out = {} as Limbs
    for (const k of LIMB_KEYS) (out as unknown as Record<string, number>)[k] = lerp(x[k] ?? 0, y[k] ?? 0, t)
    return out
  }
  return { lean: lerp(a.lean, b.lean, t), neck: lerp(a.neck, b.neck, t), near: l(a.near, b.near), far: l(limbsOf(a, 'far'), limbsOf(b, 'far')) }
}

/** Pose at `u` in 0..1 along the keyframes. */
export function poseAlong(frames: Pose[], u: number): Pose {
  if (frames.length === 1) return frames[0]!
  const x = Math.min(1, Math.max(0, u)) * (frames.length - 1)
  const i = Math.min(frames.length - 2, Math.floor(x))
  return lerpPose(frames[i]!, frames[i + 1]!, x - i)
}

// ── Skeleton ───────────────────────────────────────────────────────────────

export interface Side3 {
  shoulder: Vec3
  elbow: Vec3
  wrist: Vec3
  hand: Vec3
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
}

function side3(p: Pose, which: 'near' | 'far', pelvis: Vec3, spine: Vec3, chestN: Vec3): Side3 {
  const l = limbsOf(p, which)
  const s: 1 | -1 = which === 'near' ? -1 : 1
  const top = add(pelvis, mul(spine, BONES.torso - 7))
  const shoulder = add(add(top, mul(X, s * BONES.shoulderHalf)), mul(chestN, -1.5))
  const elbow = add(shoulder, mul(limbDir(l.upperArm, l.armOut ?? 0, s), BONES.upperArm))
  const fdir = limbDir(l.forearm, l.forearmOut ?? l.armOut ?? 0, s)
  const wrist = add(elbow, mul(fdir, BONES.forearm))
  const hand = add(wrist, mul(fdir, BONES.hand))
  const hip = add(pelvis, mul(X, s * BONES.hipHalf))
  const knee = add(hip, mul(limbDir(l.thigh, l.legOut ?? 0, s), BONES.thigh))
  const ankle = add(knee, mul(limbDir(l.shin, l.shinOut ?? l.legOut ?? 0, s), BONES.shin))
  const fd = footDir(l.foot, l.footOut ?? 0, s)
  return { shoulder, elbow, wrist, hand, hip, knee, ankle, heel: add(ankle, mul(fd, -BONES.heel)), toe: add(ankle, mul(fd, BONES.foot)) }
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
  return { pelvis, spine, chestN, neckBase, head, headUp, headFwd, left: side3(p, 'near', pelvis, spine, chestN), right: side3(p, 'far', pelvis, spine, chestN) }
}

// ── Cameras ────────────────────────────────────────────────────────────────

export interface P2 extends Vec {
  /** Towards the viewer = larger. */
  d: number
}
/** Direction from the figure towards the viewer. */
export function viewDir(view: View): Vec3 {
  return view === 'side' ? v3(-1, 0, 0) : view === 'front' ? v3(0, 0, 1) : v3(0, 0, -1)
}
export function project(p: Vec3, view: View): P2 {
  if (view === 'side') return { x: p.z, y: p.y, d: -p.x }
  if (view === 'front') return { x: -p.x, y: p.y, d: p.z }
  return { x: p.x, y: p.y, d: -p.z }
}

// ── Surfaces ───────────────────────────────────────────────────────────────

/** Torso cross-sections from the pelvis (t = 0) to the neck (t = 1): half-width, half-depth, forward offset. */
const TORSO: { t: number; w: number; d: number; f: number }[] = [
  { t: -0.13, w: 9, d: 8, f: -0.5 },
  { t: -0.02, w: 15.5, d: 11.5, f: -1.5 },
  { t: 0.12, w: 15, d: 11, f: -0.5 },
  { t: 0.34, w: 12.8, d: 9.5, f: 0.8 },
  { t: 0.58, w: 14.5, d: 11.5, f: 1.8 },
  { t: 0.78, w: 17, d: 12, f: 2.6 },
  { t: 0.9, w: 18, d: 10.5, f: 1.5 },
  { t: 0.98, w: 13, d: 8, f: 0 },
  { t: 1.04, w: 6.5, d: 6, f: 0 },
]

/** Radius along a limb (t from the near joint), with `s` pushing the centre towards the limb's front. */
export type Profile = { t: number; r: number; s?: number }[]
export const PROFILES: Record<'upperArm' | 'forearm' | 'thigh' | 'shin' | 'foot' | 'neck', Profile> = {
  upperArm: [{ t: -0.08, r: 7.4 }, { t: 0.18, r: 6.8, s: 0.3 }, { t: 0.55, r: 5.6, s: 0.6 }, { t: 1, r: 4.4 }],
  forearm: [{ t: 0, r: 4.6 }, { t: 0.25, r: 5.1, s: 0.4 }, { t: 1, r: 3.3 }],
  thigh: [{ t: -0.05, r: 10.5, s: -0.5 }, { t: 0.35, r: 9.6, s: 0.8 }, { t: 0.8, r: 7.4, s: 0.6 }, { t: 1, r: 6.4 }],
  shin: [{ t: 0, r: 6 }, { t: 0.28, r: 7, s: -1.6 }, { t: 0.65, r: 5, s: -0.6 }, { t: 1, r: 3.8 }],
  foot: [{ t: 0, r: 4.4 }, { t: 0.45, r: 3.4 }, { t: 1, r: 2.4 }],
  neck: [{ t: -0.1, r: 6.8 }, { t: 0.5, r: 5.8 }, { t: 1, r: 5.4 }],
}

/** Front of a limb: perpendicular to it, in the sagittal sense. */
function limbFront(u: Vec3): Vec3 {
  const n = cross(X, u)
  return len(n) < 0.15 ? v3(0, 0, 1) : norm(n)
}

/** Surface point of a limb a→b at t, angle phi around it (0 = front, 90 = outer side, 180 = back). */
function limbSurface(a: Vec3, b: Vec3, prof: Profile, t: number, phi: number, side: 1 | -1) {
  const u = norm(sub(b, a))
  const f = limbFront(u)
  const o = norm(cross(u, f)) // roughly lateral
  const outer = dot(o, X) * side >= 0 ? o : mul(o, -1)
  const { r, s } = sampleProfile(prof, t)
  const c = add(add(a, mul(sub(b, a), t)), mul(f, s))
  const n = add(mul(f, Math.cos(rad(phi))), mul(outer, Math.sin(rad(phi))))
  return { p: add(c, mul(n, r)), n }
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
  const { c, w, d } = torsoAt(b, t)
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

/** Outline of a limb with a profile, as seen by the camera: sides from the profile, round ends. */
function limbOutline(a: Vec3, b: Vec3, prof: Profile, view: View, place: (p: Vec3) => Vec): string {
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
  const T0 = prof[0]!.t
  const T1 = prof.at(-1)!.t
  const N = 7
  for (let i = 0; i <= N; i++) {
    const t = T0 + ((T1 - T0) * i) / N
    const { r, s } = sampleProfile(prof, t)
    const c = place(add(add(a, mul(sub(b, a), t)), mul(f, s)))
    left.push({ x: c.x + nx * r, y: c.y + ny * r })
    right.push({ x: c.x - nx * r, y: c.y - ny * r })
  }
  // Round caps: a few points around each end.
  const cap = (c: Vec, r: number, dir: 1 | -1) => {
    const out: Vec[] = []
    for (const k of [0.35, 0.65]) {
      const ang = Math.PI * k
      out.push({ x: c.x + dir * sx * r * Math.sin(ang) + nx * r * Math.cos(ang), y: c.y + dir * sy * r * Math.sin(ang) + ny * r * Math.cos(ang) })
    }
    return out
  }
  const end = sampleProfile(prof, T1)
  const start = sampleProfile(prof, T0)
  const cEnd = place(add(add(a, mul(sub(b, a), T1)), mul(f, end.s)))
  const cStart = place(add(add(a, mul(sub(b, a), T0)), mul(f, start.s)))
  const capEnd = cap(cEnd, end.r, 1)
  const capStart = cap(cStart, start.r, -1).reverse()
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
}

export interface Bell {
  key: string
  center: Vec3
  /** Unit vector along the handle. */
  axis: Vec3
  plateR: number
  halfLen: number
}

/** Where the dumbbells are for a grip. */
export function bells(b: Body3, grip: NonNullable<AnimationSpec['dumbbell']>['grip']): Bell[] {
  if (grip === 'goblet') {
    const top = mul(add(b.left.hand, b.right.hand), 0.5)
    return [{ key: 'bell', center: add(top, v3(0, 13, 1.5)), axis: v3(0, 1, 0), plateR: 12, halfLen: 15 }]
  }
  const one = (h: Vec3, k: string): Bell => ({ key: k, center: h, axis: X, plateR: 9, halfLen: 11 })
  return grip === 'near' ? [one(b.left.hand, 'bell-l')] : [one(b.left.hand, 'bell-l'), one(b.right.hand, 'bell-r')]
}

export interface Figure {
  parts: Part[]
  floor: number
  place: (p: Vec3) => Vec
  depthOf: (p: Vec3) => number
  body: Body3
}

/** Lay out a posed body for a camera, with the anchor at `origin`. */
export function figure(body: Body3, view: View, anchor: AnimationSpec['anchor'], origin: Vec): Figure {
  const ankleMid = mul(add(body.left.ankle, body.right.ankle), 0.5)
  const a = project(anchor === 'feet' ? ankleMid : body.pelvis, view)
  const place = (p: Vec3): Vec => {
    const q = project(p, view)
    return { x: q.x - a.x + origin.x, y: q.y - a.y + origin.y }
  }
  const depthOf = (p: Vec3) => project(p, view).d
  const mid = depthOf(add(body.pelvis, mul(body.spine, BONES.torso / 2)))
  const parts: Part[] = []
  const ell = (c: Vec3, e: [Vec3, Vec3, Vec3]) => ellipsoidPath(c, e, place)
  const avgDepth = (pts: Vec3[]) => pts.reduce((s, p) => s + depthOf(p), 0) / pts.length
  const limb = (key: string, pts: Vec3[], paths: string[], extra?: Partial<Part>) => {
    const depth = avgDepth(pts)
    parts.push({ key, paths, depth, far: depth < mid - 3, ...extra })
  }
  const vd = viewDir(view)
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
  // Front and back: trunk and legs read as one body. Their seams fade around the crotch, unless the
  // thighs come towards the camera (a squat seen from the front), where the outline shows the fold.
  const core = view !== 'side'
  const thighsAt = Math.max(...[body.left, body.right].map((s) => depthOf(s.knee) - depthOf(s.hip)))
  const crotch = place(add(body.pelvis, mul(body.spine, -4)))
  const fade = core ? { ...crotch, rx: 27, ry: 17, strength: 1 - smoothstep(10, 28, thighsAt) } : undefined
  for (const [name, s, sg] of [['l', body.left, -1], ['r', body.right, 1]] as const) {
    // Leg: thigh, shin, kneecap, foot (heel + forefoot).
    const fd = norm(sub(s.toe, s.heel))
    const lat = norm(cross(fd, v3(0, -1, 0)))
    const up = cross(lat, fd)
    const shin = limbFrame(s.knee, s.ankle, sg)
    const thigh = limbFrame(s.hip, s.knee, sg)
    const kneeF = norm(add(thigh.f, shin.f))
    limb(`leg-${name}`, core ? [s.hip, s.knee, s.ankle] : [s.hip, s.knee, s.ankle, s.toe], [
      limbOutline(s.hip, s.knee, PROFILES.thigh, view, place),
      limbOutline(s.knee, s.ankle, PROFILES.shin, view, place),
      ell(add(s.knee, mul(kneeF, 3.4)), [mul(kneeF, 3), mul(lat, 3.6), mul(norm(sub(thigh.u, shin.u)), 3.8)]),
      ell(add(add(s.ankle, mul(up, -1.6)), mul(fd, -0.6)), [mul(fd, 5.4), mul(lat, 3.5), mul(up, 4.4)]),
      ell(add(add(s.ankle, mul(up, -3.1)), mul(fd, 9)), [mul(fd, 10.6), mul(lat, 4.4), mul(up, 2.9)]),
    ], core ? { group: 'core', fade, far: false } : undefined)
    // Arm: upper arm with the deltoid, then forearm and hand. The forearm gets its own outline only
    // when it is in front of the upper arm (a bent arm seen from the front), so it never blobs.
    const ua = limbFrame(s.shoulder, s.elbow, sg)
    const fa = limbFrame(s.elbow, s.wrist, sg)
    const palmW = fa.f // palm faces across the forearm; its width runs front to back
    const upperD = avgDepth([s.shoulder, s.elbow])
    const foreD = avgDepth([s.elbow, s.wrist])
    const armFar = (upperD + foreD) / 2 < mid - 3
    limb(`uarm-${name}`, [s.shoulder, s.elbow], [
      ell(add(add(s.shoulder, mul(ua.u, 4.2)), mul(ua.o, 1)), [mul(ua.u, 9.6), mul(ua.f, 7.6), mul(ua.o, 7.2)]),
      limbOutline(s.shoulder, s.elbow, PROFILES.upperArm, view, place),
    ], { group: `arm-${name}`, far: armFar, depth: Math.min(upperD, foreD) })
    limb(`farm-${name}`, [s.elbow, s.wrist], [
      limbOutline(s.elbow, s.wrist, PROFILES.forearm, view, place),
      // palm, curled fingers, thumb
      ell(add(s.wrist, mul(fa.u, 3.4)), [mul(fa.u, 3.8), mul(palmW, 3.5), mul(fa.o, 1.7)]),
      ell(add(add(s.wrist, mul(fa.u, 7)), mul(fa.o, -0.4)), [mul(fa.u, 2.9), mul(palmW, 3.1), mul(fa.o, 1.5)]),
      ell(add(add(s.wrist, mul(fa.u, 2.8)), mul(palmW, 3.1)), [mul(norm(add(fa.u, mul(palmW, 0.6))), 3), mul(palmW, 1.1), mul(fa.o, 1.1)]),
    ], { group: `arm-${name}`, far: armFar, depth: Math.max(upperD, foreD) + 0.01, edge: smoothstep(1.5, 6, foreD - upperD) })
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
      torsoE(tx(-5.6, -0.06, -7), [6.6, 7.4, 5.4]),
      torsoE(tx(5.6, -0.06, -7), [6.6, 7.4, 5.4]),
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
    ...(core ? { group: 'core', fade } : {}),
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
  const floorY = Math.max(body.left.ankle.y, body.right.ankle.y) + BONES.ankleHeight
  return { parts, floor: place(v3(0, floorY, 0)).y, place, depthOf, body }
}

// ── Muscles ────────────────────────────────────────────────────────────────

type Patch =
  | { on: 'torso'; t: [number, number]; phi: [number, number]; sym?: boolean }
  | { on: 'upperArm' | 'forearm' | 'thigh' | 'shin'; t: [number, number]; phi: [number, number] }

/** Where each muscle lies on the body surface. Limb patches apply to both sides. */
export const MUSCLES: Record<Muscle, Patch[]> = {
  chest: [{ on: 'torso', t: [0.7, 0.92], phi: [8, 62], sym: true }],
  abs: [{ on: 'torso', t: [0.12, 0.64], phi: [-20, 20] }],
  obliques: [{ on: 'torso', t: [0.14, 0.58], phi: [42, 88], sym: true }],
  lats: [{ on: 'torso', t: [0.45, 0.85], phi: [100, 145], sym: true }],
  upperBack: [{ on: 'torso', t: [0.62, 0.9], phi: [150, 180], sym: true }],
  traps: [{ on: 'torso', t: [0.88, 1.04], phi: [135, 180], sym: true }],
  lowerBack: [{ on: 'torso', t: [0.1, 0.42], phi: [160, 180], sym: true }],
  glutes: [{ on: 'torso', t: [-0.12, 0.12], phi: [115, 175], sym: true }, { on: 'thigh', t: [-0.05, 0.12], phi: [130, 200] }],
  hipFlexors: [{ on: 'thigh', t: [-0.02, 0.2], phi: [-30, 30] }],
  quads: [{ on: 'thigh', t: [0.12, 0.9], phi: [-50, 60] }],
  hamstrings: [{ on: 'thigh', t: [0.2, 0.88], phi: [145, 215] }],
  calves: [{ on: 'shin', t: [0.1, 0.55], phi: [140, 220] }],
  frontDelts: [{ on: 'upperArm', t: [-0.08, 0.22], phi: [-30, 40] }],
  sideDelts: [{ on: 'upperArm', t: [-0.08, 0.22], phi: [55, 115] }],
  rearDelts: [{ on: 'upperArm', t: [-0.08, 0.22], phi: [140, 200] }],
  biceps: [{ on: 'upperArm', t: [0.3, 0.85], phi: [-35, 35] }],
  triceps: [{ on: 'upperArm', t: [0.25, 0.85], phi: [145, 215] }],
  forearmFlexors: [{ on: 'forearm', t: [0.08, 0.65], phi: [-40, 40] }],
  forearmExtensors: [{ on: 'forearm', t: [0.08, 0.65], phi: [140, 220] }],
  grip: [{ on: 'forearm', t: [0.55, 1], phi: [-90, 90] }],
  cardio: [{ on: 'torso', t: [0.62, 0.8], phi: [-25, 25] }],
}

export interface Dot extends Vec {
  /** 0..1: how squarely the surface faces the camera. */
  facing: number
  depth: number
  /** Which part it belongs to, to clip it to that part. */
  part: string
  /** 0..1: weight within the muscle's oval, fading to its edge. */
  w: number
}

/** Points covering a muscle's surface patches, with how much each faces the camera. */
export function muscleDots(fig: Figure, view: View, m: Muscle): Dot[] {
  const b = fig.body
  const vd = viewDir(view)
  const out: Dot[] = []
  const push = (p: Vec3, n: Vec3, part: string, w: number) => {
    const facing = dot(norm(n), vd)
    if (facing <= 0.05 || w <= 0) return
    out.push({ ...fig.place(p), facing, depth: fig.depthOf(p), part, w })
  }
  for (const patch of MUSCLES[m]) {
    const ts = 8
    const ps = 9
    for (let i = 0; i <= ts; i++)
      for (let j = 0; j <= ps; j++) {
        const t = patch.t[0] + ((patch.t[1] - patch.t[0]) * i) / ts
        const phi = patch.phi[0] + ((patch.phi[1] - patch.phi[0]) * j) / ps
        // An oval inside the patch, strongest in the middle: muscles have no corners.
        const r2 = ((2 * i) / ts - 1) ** 2 + ((2 * j) / ps - 1) ** 2
        const w = Math.min(1, 1.35 * (1 - r2 ** 1.5))
        if (patch.on === 'torso') {
          const s = torsoSurface(b, t, phi)
          push(s.p, s.n, 'trunk', w)
          if (patch.sym) {
            const s2 = torsoSurface(b, t, -phi)
            push(s2.p, s2.n, 'trunk', w)
          }
        } else {
          for (const [name, side, sgn] of [['l', b.left, -1], ['r', b.right, 1]] as const) {
            const [a, z, part] =
              patch.on === 'upperArm' ? [side.shoulder, side.elbow, 'uarm'] : patch.on === 'forearm' ? [side.elbow, side.wrist, 'farm'] : patch.on === 'thigh' ? [side.hip, side.knee, 'leg'] : [side.knee, side.ankle, 'leg']
            const s = limbSurface(a, z, PROFILES[patch.on], t, phi, sgn)
            push(s.p, s.n, `${part}-${name}`, w)
          }
        }
      }
  }
  return out
}

// ── Timeline ────────────────────────────────────────────────────────────────

export type Phase = 'down' | 'pauseBottom' | 'up' | 'pauseTop'
export const PHASES: Phase[] = ['down', 'pauseBottom', 'up', 'pauseTop']

/** Seconds per phase. Pauses get a short minimum so the turnaround never looks robotic. */
export function phaseDurations(t: Tempo): Record<Phase, number> {
  return { down: Math.max(0.6, t.down), pauseBottom: Math.max(0.25, t.pauseBottom), up: Math.max(0.6, t.up), pauseTop: Math.max(0.45, t.pauseTop) }
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

export interface Frame {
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

/** Relaxed standing pose for the muscle map. */
export const ANATOMY_POSE: Pose = {
  lean: 0,
  neck: 0,
  near: { upperArm: 0, forearm: 4, thigh: 0, shin: 0, foot: 90, armOut: 13, forearmOut: 9, legOut: 4, shinOut: 1, footOut: 12 },
}
