/**
 * Whether an exercise's own animation (any JSON, from the API: an agent's or an old save) is a spec the
 * renderer can draw. The API refuses a bad one on save (`model.rs`, the same rules); this guards what's
 * stored already. Unknown fields are left alone here.
 */
import type { AnimationSpec } from '@/lib/rig'

const VIEWS = ['side', 'quarter', 'rear', 'front', 'back']
/** Keyframes in one spec, at most. */
const MAX_KEYFRAMES = 64
/** Any angle or length, at most (degrees, or the rig's units). */
const BIG = 1000

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, lo = -BIG, hi = BIG) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const opt = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v)
const oneOf = (list: readonly string[]) => (v: unknown) => typeof v === 'string' && list.includes(v)

const LIMBS = ['upperArm', 'forearm', 'thigh', 'shin', 'foot'] as const
const LIMBS_OPT = ['armOut', 'forearmOut', 'legOut', 'shinOut', 'footOut', 'twist', 'wrist', 'wristDev'] as const

function limbs(v: unknown, partial: boolean): boolean {
  if (!isObj(v)) return false
  if (!LIMBS.every((k) => (partial ? opt(v[k], num) : num(v[k])))) return false
  return LIMBS_OPT.every((k) => opt(v[k], num)) && opt(v.fingers, (f) => num(f, 0, 1))
}

function pose(v: unknown): boolean {
  return isObj(v) && num(v.lean) && num(v.neck) && limbs(v.near, false) && opt(v.far, (f) => limbs(f, true)) && opt(v.roll, num) && opt(v.crank, num)
}

export function isAnimationSpec(v: unknown): v is AnimationSpec {
  if (!isObj(v)) return false
  const k = v.keyframes
  if (!Array.isArray(k) || k.length < 1 || k.length > MAX_KEYFRAMES || !k.every(pose)) return false
  return (
    oneOf(['feet', 'pelvis', 'floor'])(v.anchor) &&
    opt(v.views, (vs) => Array.isArray(vs) && vs.length > 0 && vs.length <= VIEWS.length && vs.every(oneOf(VIEWS)) && new Set(vs).size === vs.length) &&
    opt(v.pin, oneOf(['pelvis', 'feet', 'hands'])) &&
    opt(v.hands, oneOf(['fist', 'flat'])) &&
    opt(v.plant, oneOf(['both', 'near', 'far'])) &&
    opt(v.dumbbell, (d) => isObj(d) && oneOf(['goblet', 'pair', 'near'])(d.grip) && opt(d.handle, oneOf(['across', 'neutral', 'end']))) &&
    opt(v.chair, (c) => isObj(c) && isObj(c.at) && num(c.at.z) && opt(c.at.x, num) && opt(c.facing, num) && opt(c.height, (h) => num(h, 1)) && opt(c.width, (w) => num(w, 1)) && opt(c.back, (b) => typeof b === 'boolean')) &&
    opt(v.frame, oneOf(['body', 'hands'])) &&
    opt(v.gripper, (g) => typeof g === 'boolean') &&
    opt(v.bike, (b) => typeof b === 'boolean') &&
    opt(v.wheel, (w) => typeof w === 'boolean') &&
    opt(v.loop, (l) => num(l, 0.2, 60)) &&
    opt(v.tempo, (t) => isObj(t) && ['down', 'pauseBottom', 'up', 'pauseTop'].every((p) => num(t[p], 0, 10)) && num(Number(t.down) + Number(t.up), 0.1))
  )
}
