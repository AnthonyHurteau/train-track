import { describe, expect, it } from 'vitest'
import { FLOOR, bisect, reach2 } from './floor'
import { BUILT_IN } from '.'
import {
  BASE_BOX, FLOOR_ASPECT, WHEEL, bellDepth, convexHull, figureFor, floorReach, kneecapShape, frameBox, poseAlong, reachOf, selfIntersects, solve3, toBody, toWorld, worldDown, wheelPieces, type Contact,
} from '@/lib/rig'

const origin = { x: 116, y: 206 }
const U = [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1]
/** How far a part's lowest point is above the floor, at `u` along the keyframes. */
const clearance = (id: string, u: number, on: Contact | 'back', side?: 'l' | 'r') => {
  const b = solve3(poseAlong(FLOOR[id]!.keyframes, u))
  // lying, the shoulder blades (top of the upper arms) touch the floor along with the trunk
  if (on === 'back') return floorReach(b, 'flat') - Math.max(reachOf(b, 'trunk', 'flat'), reachOf(b, 'upperArm', 'flat'))
  return floorReach(b, 'flat') - reachOf(b, on, 'flat', side)
}

describe('solvers', () => {
  it('bisect finds a root either way round', () => {
    expect(bisect((x) => x * x - 2, 0, 3)).toBeCloseTo(Math.SQRT2, 6)
    expect(bisect((x) => x * x - 2, 3, 0)).toBeCloseTo(Math.SQRT2, 6)
  })

  it('reach2 puts the wrist on the target, the elbow where asked', () => {
    const from = { y: 0, z: 0 }
    const to = { y: 30, z: 10 }
    for (const elbow of ['back', 'front'] as const) {
      const { upper, fore } = reach2(from, to, 29, 26, elbow)
      const r = (d: number) => (d * Math.PI) / 180
      const ez = 29 * Math.sin(r(upper))
      const w = { y: 29 * Math.cos(r(upper)) + 26 * Math.cos(r(fore)), z: ez + 26 * Math.sin(r(fore)) }
      expect(w.y).toBeCloseTo(to.y, 5)
      expect(w.z).toBeCloseTo(to.z, 5)
      if (elbow === 'back') expect(ez).toBeLessThan(to.z / 2)
      else expect(ez).toBeGreaterThan(to.z / 2)
    }
  })
})

describe('rolled body', () => {
  it('roll tips the body onto its left side; toWorld and toBody undo each other', () => {
    const b = { roll: 90 }
    const left = toWorld(b, { x: -1, y: 0, z: 0 })
    expect(left.y).toBeCloseTo(1, 6) // left side down
    expect(worldDown(b).x).toBeCloseTo(-1, 6)
    const p = { x: 3, y: -4, z: 5 }
    const q = toBody({ roll: 37 }, toWorld({ roll: 37 }, p))
    expect(q.x).toBeCloseTo(3, 6)
    expect(q.y).toBeCloseTo(-4, 6)
    expect(q.z).toBeCloseTo(5, 6)
    expect(toWorld({ roll: 0 }, p)).toBe(p)
  })
})

describe('floor family', () => {
  /** Touching: within 1 unit (about a cm, under 2 px on screen); linear blending between solved keyframes drifts a little. */
  const touch = 1

  it('every floor exercise is a built-in, anchored to the floor', () => {
    for (const id of ['push-up', 'plank', 'side-plank', 'floor-press', 'dead-bug', 'glute-bridge']) {
      expect(BUILT_IN[id], id).toBe(FLOOR[id])
      expect(FLOOR[id]!.anchor).toBe('floor')
      expect(FLOOR[id]!.keyframes.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('push-up: hands and toes on the floor through the rep; the chest just clears it at the bottom', () => {
    for (const u of U) {
      expect(clearance('push-up', u, 'hand'), `hand ${u}`).toBeLessThan(touch)
      expect(clearance('push-up', u, 'foot'), `foot ${u}`).toBeLessThan(touch)
    }
    expect(clearance('push-up', 0, 'trunk')).toBeGreaterThan(20)
    const chest = clearance('push-up', 1, 'trunk')
    expect(chest).toBeGreaterThan(2)
    expect(chest).toBeLessThan(5)
  })

  it('push-up: hands and toes stay put on screen while the body lowers', () => {
    const spec = FLOOR['push-up']!
    const at = (u: number) => {
      const f = figureFor(spec, solve3(poseAlong(spec.keyframes, u)), 'side', origin)
      return { hand: f.place(f.body.left.wrist), toe: f.place(f.body.left.toe), head: f.place(f.body.head), floor: f.floor }
    }
    const top = at(0)
    for (const u of U.slice(1)) {
      const p = at(u)
      expect(Math.abs(p.hand.x - top.hand.x), `hand x ${u}`).toBeLessThan(1.5)
      expect(Math.abs(p.hand.y - top.hand.y), `hand y ${u}`).toBeLessThan(1)
      expect(Math.abs(p.toe.x - top.toe.x), `toe ${u}`).toBeLessThan(0.5)
      expect(p.floor).toBeCloseTo(top.floor, 6)
    }
    expect(at(1).head.y).toBeGreaterThan(top.head.y + 25)
  })

  it('planks rest on forearms and toes; the side plank on one forearm and the feet', () => {
    for (const u of U) {
      expect(clearance('plank', u, 'forearm')).toBeLessThan(touch)
      expect(clearance('plank', u, 'foot')).toBeLessThan(touch)
      expect(clearance('plank', u, 'trunk')).toBeGreaterThan(10)
      expect(clearance('side-plank', u, 'forearm', 'l')).toBeLessThan(1)
      expect(clearance('side-plank', u, 'foot')).toBeLessThan(touch)
      expect(clearance('side-plank', u, 'forearm', 'r')).toBeGreaterThan(30) // top arm up in the air
      expect(clearance('side-plank', u, 'trunk')).toBeGreaterThan(10)
    }
    expect(FLOOR['side-plank']!.views).toEqual(['front', 'quarter'])
  })

  it('floor press: back and soles on the floor; elbows touch it at the bottom', () => {
    for (const u of U) {
      expect(clearance('floor-press', u, 'back'), `${u}`).toBeLessThan(touch)
      expect(clearance('floor-press', u, 'foot'), `${u}`).toBeLessThan(touch)
      expect(clearance('floor-press', u, 'trunk'), `${u}`).toBeLessThan(2)
      expect(clearance('floor-press', u, 'head')).toBeLessThan(4)
    }
    expect(clearance('floor-press', 1, 'upperArm')).toBeLessThan(touch)
    expect(clearance('floor-press', 0, 'hand')).toBeGreaterThan(50)
  })

  it('dead bug: the back stays down while the arm and leg reach out just off the floor', () => {
    for (const u of U) expect(clearance('dead-bug', u, 'back'), `${u}`).toBeLessThan(touch)
    const arm = clearance('dead-bug', 1, 'hand', 'l')
    const leg = clearance('dead-bug', 1, 'foot', 'r')
    for (const c of [arm, leg]) {
      expect(c).toBeGreaterThan(1.5)
      expect(c).toBeLessThan(7)
    }
    expect(clearance('dead-bug', 1, 'foot', 'l')).toBeGreaterThan(30) // other knee stays over the hip
  })

  it('glute bridge: shoulders, head and soles stay down and in place while the hips rise into one line', () => {
    const at = (u: number) => solve3(poseAlong(FLOOR['glute-bridge']!.keyframes, u))
    const feet = at(1).left.ankle.z - at(1).left.shoulder.z
    for (const u of U) {
      expect(clearance('glute-bridge', u, 'back'), `back ${u}`).toBeLessThan(touch)
      expect(clearance('glute-bridge', u, 'head'), `head ${u}`).toBeLessThan(touch)
      expect(clearance('glute-bridge', u, 'foot'), `foot ${u}`).toBeLessThan(touch)
      expect(Math.abs(at(u).left.ankle.z - at(u).left.shoulder.z - feet), `feet ${u}`).toBeLessThan(touch)
    }
    const hips = (u: number) => floorReach(at(u), 'flat') - at(u).left.hip.y
    expect(hips(0)).toBeGreaterThan(hips(1) + 10)
    // top: the thighs carry on the line of the trunk
    const top = FLOOR['glute-bridge']!.keyframes[0]!
    expect(top.near.thigh).toBeCloseTo(-top.lean, 1)
  })

  it('bodyweight floor moves: what should rest on the floor does, through the rep', () => {
    for (const u of U) {
      for (const on of ['back', 'head', 'hand'] as const) {
        expect(clearance('single-leg-glute-bridge', u, on), `bridge ${on} ${u}`).toBeLessThan(1.5)
        expect(clearance('reverse-crunch', u, on), `crunch ${on} ${u}`).toBeLessThan(1.5)
      }
      expect(clearance('single-leg-glute-bridge', u, 'foot', 'l'), `planted ${u}`).toBeLessThan(touch)
      expect(clearance('bird-dog', u, 'hand', 'l'), `standing hand ${u}`).toBeLessThan(1.5)
      expect(clearance('bird-dog', u, 'shin', 'r'), `standing knee ${u}`).toBeLessThan(1.5)
      // lying on the shoulder, which is wider than the hips
      expect(clearance('side-lying-leg-raise', u, 'trunk'), `side ${u}`).toBeLessThan(5)
      expect(clearance('hollow-hold', u, 'trunk'), `hollow ${u}`).toBeLessThan(touch)
      expect(clearance('hollow-hold', u, 'foot'), `hollow legs ${u}`).toBeGreaterThan(5)
      expect(clearance('hollow-hold', u, 'head'), `hollow head ${u}`).toBeGreaterThan(3)
    }
    expect(clearance('single-leg-glute-bridge', 1, 'foot', 'r')).toBeGreaterThan(40)
    expect(clearance('bird-dog', 0, 'foot', 'l')).toBeGreaterThan(30)
    expect(clearance('bird-dog', 0, 'hand', 'r')).toBeGreaterThan(30)
    expect(clearance('side-lying-leg-raise', 0, 'foot', 'r')).toBeGreaterThan(40)
  })

  it('bench moves: hands on its top (incline push-up), the upper back on its edge (hip thrust), the feet still', () => {
    for (const u of U) {
      const at = (id: string) => ({ spec: FLOOR[id]!, b: solve3(poseAlong(FLOOR[id]!.keyframes, u)) })
      const push = at('incline-push-up')
      const toe = (b: typeof push.b) => (b.left.toe.z + b.right.toe.z) / 2
      const seat = push.spec.chair!
      const top = floorReach(push.b, 'flat') - seat.height!
      expect(Math.abs(top - reachOf(push.b, 'hand', 'flat')), `palm ${u}`).toBeLessThan(1.5)
      expect(Math.abs(push.b.left.wrist.z - toe(push.b) - seat.at.z), `on the bench ${u}`).toBeLessThan(20)
      expect(Math.abs(push.b.left.wrist.x)).toBeLessThan(seat.width! / 2)

      const thrust = at('hip-thrust')
      const { spine, chestN } = thrust.b
      const edge = { y: spine.y * 35 - chestN.y * 9.7, z: spine.z * 35 - chestN.z * 9.7 }
      const bench = thrust.spec.chair!
      expect(Math.abs(floorReach(thrust.b) - bench.height! - edge.y), `edge height ${u}`).toBeLessThan(touch)
      expect(Math.abs(toe(thrust.b) + bench.at.z + 20 - edge.z), `edge place ${u}`).toBeLessThan(1.5)
      expect(clearance('hip-thrust', u, 'foot'), `feet ${u}`).toBeLessThan(touch)
      expect(clearance('hip-thrust', u, 'trunk'), `hips ${u}`).toBeGreaterThan(3)
    }
  })

  it('ab wheel: on the floor under both hands, rolling out without slipping, the knees or toes put, the body off the floor', () => {
    for (const [id, on] of [['ab-wheel-rollout', 'shin'], ['standing-ab-wheel-rollout', 'foot'], ['ab-wheel-plank', 'foot']] as const) {
      const spec = FLOOR[id]!
      let last: { z: number; spin: number } | undefined
      for (let i = 0; i <= 40; i++) {
        const u = i / 40
        const b = solve3(poseAlong(spec.keyframes, u))
        const [wheel] = wheelPieces(b)
        expect(Math.abs(floorReach(b) - wheel!.center.y - WHEEL.r), `${id} wheel ${u}`).toBeLessThan(touch)
        expect(floorReach(b) - reachOf(b, on), `${id} ${on} ${u}`).toBeLessThan(touch)
        expect(floorReach(b) - reachOf(b, 'trunk'), `${id} trunk ${u}`).toBeGreaterThan(2)
        // the fists stay clear of the wheel, on its handles
        expect(b.right.hand.x - b.left.hand.x, id).toBeGreaterThan(2 * WHEEL.half + 6)
        const now = { z: wheel!.center.z - (b.left.toe.z + b.right.toe.z) / 2, spin: wheel!.pieces![0]!.spin! }
        if (last) {
          expect(now.z, `${id} rolls away ${u}`).toBeGreaterThan(last.z)
          expect(((now.spin - last.spin) * Math.PI * WHEEL.r) / 180, `${id} turns ${u}`).toBeCloseTo(now.z - last.z, 6)
        }
        last = now
      }
    }
    expect(FLOOR['ab-wheel-rollout']!.keyframes.at(-1)!.near.upperArm).toBeGreaterThan(70) // reaching well ahead
  })

  it('ab wheel: drawn between the arms, whichever way they reach', () => {
    for (const id of ['ab-wheel-rollout', 'standing-ab-wheel-rollout', 'ab-wheel-plank'])
      for (const view of ['side', 'quarter'] as const)
        for (const u of U) {
          const spec = FLOOR[id]!
          const f = figureFor(spec, solve3(poseAlong(spec.keyframes, u)), view, origin)
          const depth = (k: string) => f.parts.find((p) => p.key === k)!.depth
          const wheel = bellDepth(wheelPieces(f.body)[0]!, f)
          expect(wheel, `${id} ${view} ${u}`).toBeLessThan(depth('farm-l'))
          expect(wheel, `${id} ${view} ${u}`).toBeGreaterThan(Math.max(depth('farm-r'), depth('uarm-r')))
        }
  })

  it('a floor frame is wide, of one shape, with the floor where it is standing', () => {
    for (const [id, spec] of Object.entries(FLOOR))
      for (const view of spec.views ?? ['side', 'quarter'] as const) {
        const [x, y, w, h] = frameBox(spec, view, origin).split(' ').map(Number) as [number, number, number, number]
        expect(w / h, `${id} ${view}`).toBeCloseTo(FLOOR_ASPECT, 1)
        expect(y + h, `${id} ${view}`).toBeCloseTo(BASE_BOX.y + BASE_BOX.h, 0)
        // the whole rep is inside
        for (const u of U) {
          const f = figureFor(spec, solve3(poseAlong(spec.keyframes, u)), view, origin)
          for (const p of [f.body.head, f.body.left.toe, f.body.right.toe, f.body.left.hand, f.body.right.hand]) {
            const q = f.place(p)
            expect(q.x, `${id} ${view} ${u}`).toBeGreaterThan(x)
            expect(q.x, `${id} ${view} ${u}`).toBeLessThan(x + w)
            expect(q.y, `${id} ${view} ${u}`).toBeGreaterThan(y)
          }
        }
      }
  })

  it('the contact shadow spans hands to toes in a push-up', () => {
    const spec = FLOOR['push-up']!
    const f = figureFor(spec, solve3(spec.keyframes[0]!), 'side', origin)
    const toe = f.place(f.body.left.toe).x
    const hand = f.place(f.body.left.wrist).x
    expect(f.contact.x0).toBeLessThan(toe + 3)
    expect(f.contact.x1).toBeGreaterThan(hand)
  })

  it('from 3/4 the trunk draws over legs that stretch away (push-up), under legs that come at the camera (floor press)', () => {
    const order = (id: string) => {
      const spec = FLOOR[id]!
      const keys = figureFor(spec, solve3(spec.keyframes[0]!), 'quarter', origin).parts.map((p) => p.key)
      return keys.indexOf('trunk') > keys.indexOf('leg-l')
    }
    expect(order('push-up')).toBe(true)
    expect(order('floor-press')).toBe(false)
  })

  it('lying legs carry thigh and shin outlines so the nearer covers the farther; standing ones do not', () => {
    const spec = FLOOR['floor-press']!
    const leg = figureFor(spec, solve3(spec.keyframes[0]!), 'quarter', origin).parts.find((p) => p.key === 'leg-l')!
    expect(leg.segments?.near).toBe('shin')
    const squat = BUILT_IN['goblet-squat']!
    expect(figureFor(squat, solve3(squat.keyframes[0]!), 'quarter', origin).parts.find((p) => p.key === 'leg-l')!.segments).toBeUndefined()
  })

  it('a straight leg stays in one piece: the overlap at the knee only shows once it bends', () => {
    const covers = (id: string) => U.flatMap((u) => figureFor(FLOOR[id]!, solve3(poseAlong(FLOOR[id]!.keyframes, u)), 'quarter', origin).parts.flatMap((p) => p.segments?.cover ?? []))
    for (const id of ['push-up', 'incline-push-up', 'plank']) expect(Math.max(...covers(id)), id).toBe(0)
    expect(Math.min(...covers('floor-press'))).toBe(1)
  })

  it('the overlap at the knee changes sides unseen, never in one frame', () => {
    const N = 400
    const spec = FLOOR['reverse-crunch']!
    let swaps = 0
    for (const view of ['quarter', 'rear'] as const) {
      const frames = Array.from({ length: N + 1 }, (_, i) => figureFor(spec, solve3(poseAlong(spec.keyframes, i / N)), view, origin).parts)
      for (const key of ['leg-l', 'leg-r']) {
        const legs = frames.map((parts) => parts.find((p) => p.key === key)!.segments!)
        for (let i = 1; i <= N; i++) {
          if (legs[i]!.near === legs[i - 1]!.near) continue
          swaps++
          expect(Math.max(legs[i]!.cover, legs[i - 1]!.cover), `${view} ${key} ${i / N}`).toBeLessThan(0.35)
        }
      }
    }
    expect(swaps).toBeGreaterThan(0)
  })

  it('the kneecap is a rounded cap on every knee, bent or straight, never a thin spike', () => {
    const dot = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => a.x * b.x + a.y * b.y + a.z * b.z
    for (const [id, spec] of Object.entries(BUILT_IN)) for (const u of U) {
      const b = solve3(poseAlong(spec.keyframes, u))
      for (const [s, sg] of [[b.left, -1], [b.right, 1]] as const) {
        const [f, a, l] = kneecapShape(s, sg).e
        expect([f, a, l].map((v) => Math.sqrt(dot(v!, v!)).toFixed(3)), `${id} ${u}`).toEqual(['3.000', '3.600', '3.800'])
        for (const [v, w] of [[f, a], [a, l], [f, l]] as const) expect(Math.abs(dot(v!, w!)), `${id} ${u}`).toBeLessThan(1e-6)
      }
    }
  })
})

describe('outline helpers', () => {
  it('spots a polygon crossing itself', () => {
    expect(selfIntersects([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }])).toBe(false)
    expect(selfIntersects([{ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 4, y: 0 }, { x: 0, y: 4 }])).toBe(true)
  })

  it('convex hull drops inner points', () => {
    const hull = convexHull([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 1 }, { x: 4, y: 4 }, { x: 0, y: 4 }, { x: 1, y: 2 }])
    expect(hull).toHaveLength(4)
    expect(hull).not.toContainEqual({ x: 2, y: 1 })
  })
})
