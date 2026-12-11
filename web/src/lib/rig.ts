/**
 * Rigged figure for exercise animations: pose interpolation, forward kinematics and the tempo timeline.
 *
 * Angles are absolute segment directions in degrees, side view, figure facing right:
 * 0 = pointing straight down, 90 = forward, 180 = straight up, -90 = backward.
 * The torso is given as `lean` (0 = upright, + = chest forward) and the head as `neck` relative to it.
 * Limbs are `near` (towards the viewer) and `far`.
 */
import type { Muscle, Tempo } from './types'

export interface Limbs {
  upperArm: number
  forearm: number
  thigh: number
  shin: number
  foot: number
}

export interface Pose {
  lean: number
  neck: number
  near: Limbs
  /** Defaults to `near`. */
  far?: Partial<Limbs>
}

export type Prop = 'dumbbell' | 'bench' | 'chair' | 'wall' | 'bike'

export interface AnimationSpec {
  view: 'side'
  /** What stays put: feet on the floor (squats) or the pelvis (seated, lying). */
  anchor: 'feet' | 'pelvis'
  /** How the dumbbell is held. `goblet`: upright in both hands at the chest. */
  dumbbell?: { grip: 'goblet' | 'near' | 'both' }
  props?: Prop[]
  /** Top (start) first, bottom last; in between are passed through in order. */
  keyframes: Pose[]
  tempo?: Tempo
}

export interface Vec {
  x: number
  y: number
}

export const BONES = { torso: 50, neck: 9, head: 11, upperArm: 29, forearm: 26, thigh: 43, shin: 42, foot: 19, heel: 5, ankleHeight: 6 }

const rad = (d: number) => (d * Math.PI) / 180
const dir = (deg: number, len: number): Vec => ({ x: Math.sin(rad(deg)) * len, y: Math.cos(rad(deg)) * len })
const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y })
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y })

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function limbsOf(p: Pose, side: 'near' | 'far'): Limbs {
  return side === 'near' ? p.near : { ...p.near, ...p.far }
}

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const l = (x: Limbs, y: Limbs): Limbs => ({
    upperArm: lerp(x.upperArm, y.upperArm, t),
    forearm: lerp(x.forearm, y.forearm, t),
    thigh: lerp(x.thigh, y.thigh, t),
    shin: lerp(x.shin, y.shin, t),
    foot: lerp(x.foot, y.foot, t),
  })
  return { lean: lerp(a.lean, b.lean, t), neck: lerp(a.neck, b.neck, t), near: l(a.near, b.near), far: l(limbsOf(a, 'far'), limbsOf(b, 'far')) }
}

/** Pose at `u` in 0..1 along the keyframes (0 = first, 1 = last). */
export function poseAlong(frames: Pose[], u: number): Pose {
  if (frames.length === 1) return frames[0]!
  const x = Math.min(1, Math.max(0, u)) * (frames.length - 1)
  const i = Math.min(frames.length - 2, Math.floor(x))
  return lerpPose(frames[i]!, frames[i + 1]!, x - i)
}

export interface Leg {
  hip: Vec
  knee: Vec
  ankle: Vec
  heel: Vec
  toe: Vec
}
export interface Arm {
  shoulder: Vec
  elbow: Vec
  wrist: Vec
}
export interface Skeleton {
  pelvis: Vec
  chest: Vec
  neck: Vec
  head: Vec
  near: { arm: Arm; leg: Leg }
  far: { arm: Arm; leg: Leg }
  /** Floor level (y). */
  floor: number
}

function leg(hip: Vec, l: Limbs): Leg {
  const knee = add(hip, dir(l.thigh, BONES.thigh))
  const ankle = add(knee, dir(l.shin, BONES.shin))
  return { hip, knee, ankle, heel: add(ankle, dir(l.foot + 180, BONES.heel)), toe: add(ankle, dir(l.foot, BONES.foot)) }
}

function arm(shoulder: Vec, l: Limbs): Arm {
  const elbow = add(shoulder, dir(l.upperArm, BONES.upperArm))
  return { shoulder, elbow, wrist: add(elbow, dir(l.forearm, BONES.forearm)) }
}

/** Forward kinematics from the pelvis at the origin, then shifted so the anchor sits at `origin`. */
export function solve(p: Pose, anchor: AnimationSpec['anchor'], origin: Vec): Skeleton {
  const pelvis = { x: 0, y: 0 }
  const torsoDir = 180 - p.lean
  const chest = add(pelvis, dir(torsoDir, BONES.torso))
  const neck = add(chest, dir(torsoDir - p.neck, BONES.neck))
  const head = add(neck, dir(torsoDir - p.neck, BONES.head))
  // The shoulder joint sits a little below the top of the torso.
  const shoulder = add(pelvis, dir(torsoDir, BONES.torso - 4))
  const near = { arm: arm(shoulder, limbsOf(p, 'near')), leg: leg(pelvis, limbsOf(p, 'near')) }
  const far = { arm: arm(shoulder, limbsOf(p, 'far')), leg: leg(pelvis, limbsOf(p, 'far')) }

  const at = anchor === 'feet' ? near.leg.ankle : pelvis
  const shift = sub(origin, at)
  const mv = (v: Vec) => add(v, shift)
  const mvLeg = (l: Leg): Leg => ({ hip: mv(l.hip), knee: mv(l.knee), ankle: mv(l.ankle), heel: mv(l.heel), toe: mv(l.toe) })
  const mvArm = (a: Arm): Arm => ({ shoulder: mv(a.shoulder), elbow: mv(a.elbow), wrist: mv(a.wrist) })
  return {
    pelvis: mv(pelvis),
    chest: mv(chest),
    neck: mv(neck),
    head: mv(head),
    near: { arm: mvArm(near.arm), leg: mvLeg(near.leg) },
    far: { arm: mvArm(far.arm), leg: mvLeg(far.leg) },
    floor: (anchor === 'feet' ? origin.y : mv(near.leg.ankle).y) + BONES.ankleHeight,
  }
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
  /** 0..1 progress within the phase. */
  phaseT: number
  /** 0 = top pose, 1 = bottom pose (eased). */
  depth: number
  /** 0..1 of the whole rep. */
  repT: number
}

/** Where in the rep we are at `sec` seconds. */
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

/**
 * How hard the main muscles work, 0..1: building through the lowering, peaking at the
 * bottom and through the drive up, easing off at the top.
 */
export function effort(f: Frame): number {
  switch (f.phase) {
    case 'down':
      return 0.35 + 0.45 * f.phaseT
    case 'pauseBottom':
      return 0.85
    case 'up':
      return 1 - 0.55 * f.phaseT
    default:
      return 0.35 * (1 - f.phaseT) + 0.35 * f.phaseT
  }
}

// ── Muscles on the side-view body ───────────────────────────────────────────

export type SegmentName = 'torso' | 'upperArm' | 'forearm' | 'thigh' | 'shin'

/** Where a muscle shows: a stretch [from, to] along a segment, on its front (+1) or back (-1). */
export const MUSCLE_SPOTS: Partial<Record<Muscle, { seg: SegmentName; from: number; to: number; face: 1 | -1 }[]>> = {
  quads: [{ seg: 'thigh', from: 0.15, to: 0.9, face: 1 }],
  hamstrings: [{ seg: 'thigh', from: 0.2, to: 0.9, face: -1 }],
  glutes: [{ seg: 'thigh', from: -0.12, to: 0.3, face: -1 }],
  calves: [{ seg: 'shin', from: 0.12, to: 0.55, face: -1 }],
  abs: [{ seg: 'torso', from: 0.12, to: 0.65, face: 1 }],
  obliques: [{ seg: 'torso', from: 0.15, to: 0.6, face: 1 }],
  lowerBack: [{ seg: 'torso', from: 0.05, to: 0.4, face: -1 }],
  upperBack: [{ seg: 'torso', from: 0.6, to: 0.95, face: -1 }],
  lats: [{ seg: 'torso', from: 0.45, to: 0.85, face: -1 }],
  traps: [{ seg: 'torso', from: 0.85, to: 1.02, face: -1 }],
  chest: [{ seg: 'torso', from: 0.68, to: 0.92, face: 1 }],
  frontDelts: [{ seg: 'upperArm', from: -0.1, to: 0.25, face: 1 }],
  sideDelts: [{ seg: 'upperArm', from: -0.1, to: 0.25, face: 1 }],
  rearDelts: [{ seg: 'upperArm', from: -0.1, to: 0.25, face: -1 }],
  biceps: [{ seg: 'upperArm', from: 0.25, to: 0.85, face: 1 }],
  triceps: [{ seg: 'upperArm', from: 0.2, to: 0.85, face: -1 }],
  forearmFlexors: [{ seg: 'forearm', from: 0.1, to: 0.7, face: 1 }],
  forearmExtensors: [{ seg: 'forearm', from: 0.1, to: 0.7, face: -1 }],
  grip: [{ seg: 'forearm', from: 0.5, to: 1, face: 1 }],
}
