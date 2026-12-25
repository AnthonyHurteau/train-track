// Audits every built-in animation for drawing glitches, so they don't have to be found by eye:
//   pnpm --filter web audit:figure            (or AUDIT_EX=bent-over-row,floor-press to narrow it down)
// For each exercise, camera and frame of the rep, it measures how much of each body part and dumbbell
// is actually visible once everything drawn over it is accounted for (same draw order as FigureSvg), and
// reports:
//  - pop:    a part's visibility jumps between two frames 1% of the rep apart (draw order flipping)
//  - hidden: a limb that moves (relative to the trunk) mostly out of sight for a good part of the rep, in a
//            3/4 or front view (side views hide the far limbs by nature). A limb is the upper arm, forearm
//            and its dumbbell together, or a leg.
// Writes the report to AUDIT_OUT (default $TMPDIR/figure-audit.txt) and fails if anything is found.
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { BUILT_IN } from '@/animations'
import { DEFAULT_VIEWS, bellDepth, bellPieces, heldItems, type AnimationSpec, figureFor, poseAlong, solve3, type Bell, type Figure, type Vec, type View } from '@/lib/rig'
import { handOf, layers, nearSide } from '@/lib/layers'

const FRAMES = 100
const STEP = 1.4 // sample grid, in figure units
const POP = 0.22
const HIDDEN = 0.35
const HIDDEN_SPAN = 0.2
/** How far (figure units) a limb's middle must move against the trunk's over the rep to count as moving. */
const MOVES = 12
/** Findings checked by eye and accepted, by `id view kind key`, with why. */
const EXPECTED: Record<string, string> = {
  'push-up quarter hidden leg-r': 'feet together: the far leg runs right behind the near one',
  'push-up quarter hidden arm-r': 'the far arm passes behind the chest at the bottom, its hand still on show',
  'incline-push-up quarter hidden arm-r': 'as in the push-up: behind the chest at the bottom, its hand on the bench on show',
  'ab-wheel-rollout quarter hidden leg-r': 'as in the push-up: once stretched out, the far leg runs right behind the near one',
  'dead-bug rear hidden leg-r': 'the extending far leg is partly behind the bent near leg, still reads clearly',
  'bike quarter hidden leg-r': 'the far leg pedals behind the near leg and the frame, still reads clearly',
  // not a draw-order change (the order around it holds): pointing up, the thin far crank sweeps behind the frame's tubes
  'bike side pop bike-crank1': 'the far crank passing behind the seat tube at the top of its turn',
}

type Poly = Vec[]
type Box = { x0: number; y0: number; x1: number; y1: number }
interface Shape { key: string; polys: Poly[]; box: Box }

/** Flattens the rig's paths: closed Catmull-Rom beziers (`M…C…Z`) and full ellipses (`M…A…A…Z`). */
export function flatten(d: string): Poly {
  const n = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number)
  if (d.includes('A')) {
    // M x0,y0 A rx,ry deg 1 0 x1,y1 …: the two arc ends are the ends of the ellipse's first axis
    const [x0, y0, rx, ry, deg, , , x1, y1] = n as [number, number, number, number, number, number, number, number, number]
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const a = (deg * Math.PI) / 180
    return Array.from({ length: 24 }, (_, i) => {
      const t = (i / 24) * 2 * Math.PI
      const ex = Math.cos(t) * rx
      const ey = Math.sin(t) * ry
      return { x: cx + ex * Math.cos(a) - ey * Math.sin(a), y: cy + ex * Math.sin(a) + ey * Math.cos(a) }
    })
  }
  const pts: Poly = []
  let px = n[0]!
  let py = n[1]!
  for (let i = 2; i + 5 < n.length; i += 6) {
    const [c1x, c1y, c2x, c2y, x, y] = n.slice(i, i + 6) as [number, number, number, number, number, number]
    for (const t of [0.25, 0.5, 0.75, 1]) {
      const u = 1 - t
      pts.push({ x: u * u * u * px + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x, y: u * u * u * py + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y })
    }
    px = x
    py = y
  }
  return pts
}

function boxOf(polys: Poly[]): Box {
  const xs = polys.flat().map((p) => p.x)
  const ys = polys.flat().map((p) => p.y)
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

function inside(p: Vec, poly: Poly): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!
    const b = poly[j]!
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c
  }
  return c
}
const inShape = (p: Vec, s: Shape) => p.x >= s.box.x0 && p.x <= s.box.x1 && p.y >= s.box.y0 && p.y <= s.box.y1 && s.polys.some((q) => inside(p, q))

function hull(pts: Vec[]): Poly {
  const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y)
  const cross = (o: Vec, a: Vec, b: Vec) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lo: Vec[] = []
  const hi: Vec[] = []
  for (const p of s) {
    while (lo.length >= 2 && cross(lo.at(-2)!, lo.at(-1)!, p) <= 0) lo.pop()
    lo.push(p)
  }
  for (const p of s.reverse()) {
    while (hi.length >= 2 && cross(hi.at(-2)!, hi.at(-1)!, p) <= 0) hi.pop()
    hi.push(p)
  }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)]
}

/** A prop's silhouette (a held dumbbell's near or far half; else all of it): its cylinders' end circles' hull, on screen. */
function bellShape(fig: Figure, b: Bell, key: string, near: boolean | undefined): Shape | undefined {
  const toward = b.axis.x * fig.toViewer.x + b.axis.y * fig.toViewer.y + b.axis.z * fig.toViewer.z
  const a = b.axis
  // two unit vectors across the axis
  const t = Math.abs(a.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 }
  const dot = a.x * t.x + a.y * t.y + a.z * t.z
  let u = { x: t.x - a.x * dot, y: t.y - a.y * dot, z: t.z - a.z * dot }
  const ul = Math.hypot(u.x, u.y, u.z)
  u = { x: u.x / ul, y: u.y / ul, z: u.z / ul }
  const v = { x: a.y * u.z - a.z * u.y, y: a.z * u.x - a.x * u.z, z: a.x * u.y - a.y * u.x }
  const polys: Poly[] = []
  for (const p of bellPieces(b)) {
    // as FigureSvg draws it: a gripper (its own pieces) runs through the fist, all of it behind the hand
    if (near !== undefined && (!b.pieces && nearSide(p.k0, p.k1, toward)) !== near) continue
    const pts: Vec[] = []
    for (const k of [p.k0, p.k1])
      for (let i = 0; i < 12; i++) {
        const c = Math.cos((i / 12) * 2 * Math.PI) * p.r
        const s = Math.sin((i / 12) * 2 * Math.PI) * p.r
        pts.push(fig.place({ x: b.center.x + a.x * k + u.x * c + v.x * s, y: b.center.y + a.y * k + u.y * c + v.y * s, z: b.center.z + a.z * k + u.z * c + v.z * s }))
      }
    polys.push(hull(pts))
  }
  return polys.length ? { key, polys, box: boxOf(polys) } : undefined
}

interface Seen { all: number; vis: number; x: number; y: number }
/** Samples of each part and dumbbell (a bell's halves together): how many, how many visible, their middle. */
export function visibility(fig: Figure, bs: Bell[]): Map<string, Seen> {
  const shapes = new Map<string, Shape>()
  for (const p of fig.parts) {
    const polys = p.paths.map(flatten).filter((q) => q.length > 2)
    shapes.set(p.key, { key: p.key, polys, box: boxOf(polys) })
  }
  const draws: { key: string; depth: number; hand?: string; half?: 'back' | 'front' }[] = []
  for (const b of bs) {
    const hand = handOf(b.key)
    for (const near of hand ? [false, true] : [true]) {
      const key = hand ? `${b.key}-${near ? 'front' : 'back'}` : b.key
      const s = bellShape(fig, b, key, hand ? near : undefined) // not in a hand: whole
      if (!s) continue
      shapes.set(key, s)
      draws.push({ key, depth: bellDepth(b, fig), hand, half: hand ? (near ? 'front' : 'back') : undefined })
    }
  }
  const order = layers(fig.parts, draws).flatMap((l) =>
    l.kind === 'bell' ? [l.key] : l.parts.flatMap((p, i) => [...l.under.filter((u) => u.before === i).map((u) => u.bell.key), p.key]),
  )
  const seen = new Map<string, Seen>()
  order.forEach((key, i) => {
    const s = shapes.get(key)!
    const over = order.slice(i + 1).map((k) => shapes.get(k)!).filter((o) => o.box.x0 < s.box.x1 && o.box.x1 > s.box.x0 && o.box.y0 < s.box.y1 && o.box.y1 > s.box.y0)
    let all = 0
    let vis = 0
    let sx = 0
    let sy = 0
    for (let y = s.box.y0 + STEP / 2; y < s.box.y1; y += STEP)
      for (let x = s.box.x0 + STEP / 2; x < s.box.x1; x += STEP) {
        const p = { x, y }
        if (!inShape(p, s)) continue
        all++
        sx += x
        sy += y
        if (!over.some((o) => inShape(p, o))) vis++
      }
    const name = key.replace(/-(back|front)$/, '')
    const o = seen.get(name) ?? { all: 0, vis: 0, x: 0, y: 0 }
    seen.set(name, { all: o.all + all, vis: o.vis + vis, x: o.x + sx, y: o.y + sy })
  })
  return seen
}

/** Merges parts into limbs: `arm-l` (upper arm, forearm, its bell), `leg-l`, …; the rest as they are. */
function limbs(m: Map<string, Seen>): Map<string, Seen> {
  const out = new Map<string, Seen>()
  for (const [k, s] of m) {
    const name = k.replace(/^(uarm|farm|bell)-/, 'arm-').replace(/:.*$/, '') // a gripper's spring: its hand's
    const o = out.get(name) ?? { all: 0, vis: 0, x: 0, y: 0 }
    out.set(name, { all: o.all + s.all, vis: o.vis + s.vis, x: o.x + s.x, y: o.y + s.y })
  }
  return out
}

/** Findings for one exercise from one camera. */
function audit(id: string, spec: AnimationSpec, view: View): string[] {
  const found: string[] = []
  const frames: Map<string, Seen>[] = []
  for (let i = 0; i <= FRAMES; i++) {
    const fig = figureFor(spec, solve3(poseAlong(spec.keyframes, i / FRAMES)), view, { x: 114, y: 206 })
    // everything drawn with the body: dumbbells, a gripper, the bike
    frames.push(visibility(fig, heldItems(spec, fig.body)))
  }
  const frac = (s?: Seen) => (s && s.all ? s.vis / s.all : 0)
  for (const key of frames[0]!.keys()) {
    const v = frames.map((f) => frac(f.get(key)))
    for (let i = 1; i < v.length; i++)
      if (Math.abs(v[i]! - v[i - 1]!) > POP && !EXPECTED[`${id} ${view} pop ${key}`]) found.push(`${id} ${view}: pop    ${key} ${(v[i - 1]! * 100).toFixed(0)}% -> ${(v[i]! * 100).toFixed(0)}% at ${(i / FRAMES).toFixed(2)}`)
  }
  if (view === 'side') return found
  const ls = frames.map(limbs)
  for (const key of ls[0]!.keys()) {
    if (!/^(arm|leg)-/.test(key)) continue
    const rel = ls.map((f) => {
      const s = f.get(key)!
      const t = f.get('trunk')!
      return { x: s.x / s.all - t.x / t.all, y: s.y / s.all - t.y / t.all }
    })
    const moves = Math.max(...rel.map((a) => Math.max(...rel.map((b) => Math.hypot(a.x - b.x, a.y - b.y)))))
    const v = ls.map((f) => frac(f.get(key)))
    const hidden = v.filter((x) => x < HIDDEN).length / v.length
    if (moves > MOVES && hidden > HIDDEN_SPAN && !EXPECTED[`${id} ${view} hidden ${key}`])
      found.push(`${id} ${view}: hidden ${key} (moves ${moves.toFixed(0)}) under ${HIDDEN * 100}% visible for ${(hidden * 100).toFixed(0)}% of the rep (min ${(Math.min(...v) * 100).toFixed(0)}%)`)
  }
  return found
}

it('audits the built-in animations', { timeout: 600_000 }, () => {
  const only = process.env.AUDIT_EX?.split(',')
  const found: string[] = []
  for (const [id, spec] of Object.entries(BUILT_IN)) {
    if (only && !only.includes(id)) continue
    for (const view of (spec.views ?? DEFAULT_VIEWS) as View[]) found.push(...audit(id, spec, view))
  }
  const out = process.env.AUDIT_OUT ?? `${process.env.TMPDIR ?? '/tmp'}/figure-audit.txt`
  writeFileSync(out, found.join('\n') + '\n')
  console.log(found.length ? found.join('\n') : 'no glitches found')
  expect(found).toEqual([])
})

it('still catches a known glitch: the floor press from the feet-end 3/4 hides the far arm behind the knees', { timeout: 60_000 }, () => {
  expect(audit('floor-press', BUILT_IN['floor-press']!, 'quarter').some((f) => f.includes('hidden arm-r'))).toBe(true)
})
it('measures the props too: the gripper (with its hand) and the bike', () => {
  const keys = (id: string) => {
    const spec = BUILT_IN[id]!
    const fig = figureFor(spec, solve3(poseAlong(spec.keyframes, 0.5)), 'front', { x: 114, y: 206 })
    return [...limbs(visibility(fig, heldItems(spec, fig.body))).keys()]
  }
  expect(keys('gripper')).not.toContain(expect.stringMatching(/^bell-|:/))
  expect(keys('bike')).toEqual(expect.arrayContaining(['bike-wheel', 'bike-saddle']))
})
