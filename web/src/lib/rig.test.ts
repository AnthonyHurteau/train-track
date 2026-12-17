import { describe, expect, it } from 'vitest'
import {
  hexSize,
  BASE_BOX, BONES, MUSCLES, bellPieces, bells, plateSize, frameBox, soleY, ellipsoidPath, effort, figure, figureFor, frameAt, muscleRegions, neutralRegions, phaseDurations, poseAlong, project, solve3, viewDir, DEFAULT_VIEWS, VIEW_LABEL, type Pose,
} from './rig'
import { MUSCLES as ALL } from './types'
import { BUILT_IN, animationFor } from '@/animations'

/** A relaxed standing pose, arms a little out. */
const ANATOMY_POSE: Pose = {
  lean: 0,
  neck: 0,
  near: { upperArm: 0, forearm: 4, thigh: 0, shin: 0, foot: 90, armOut: 13, forearmOut: 9, legOut: 4, shinOut: 1, footOut: 12 },
}

const stand: Pose = { lean: 0, neck: 0, near: { upperArm: 0, forearm: 0, thigh: 0, shin: 0, foot: 90 } }
const close = (a: number, b: number, digits = 6) => expect(a).toBeCloseTo(b, digits)

describe('3D skeleton', () => {
  it('stands straight: legs under the hips, shoulders wider than hips', () => {
    const b = solve3(stand)
    close(b.left.ankle.y, BONES.thigh + BONES.shin)
    close(b.left.ankle.x, -BONES.hipHalf)
    close(b.right.ankle.x, BONES.hipHalf)
    close(b.neckBase.y, -BONES.torso)
    expect(b.left.shoulder.x).toBeLessThan(b.left.hip.x)
    close(b.left.toe.z, BONES.foot) // feet point forward
  })

  it('swings limbs out to the side and turns the feet out', () => {
    const b = solve3({ ...stand, near: { ...stand.near, armOut: 90, footOut: 30 } })
    close(b.left.elbow.x - b.left.shoulder.x, -BONES.upperArm) // left arm goes left
    close(b.right.elbow.x - b.right.shoulder.x, BONES.upperArm)
    close(b.left.elbow.y, b.left.shoulder.y)
    expect(b.right.toe.x).toBeGreaterThan(b.right.ankle.x)
  })

  it('a squat keeps the feet planted as the hips drop back', () => {
    const spec = BUILT_IN['goblet-squat']!
    const top = solve3(spec.keyframes[0]!)
    const bottom = solve3(spec.keyframes.at(-1)!)
    // Relative to the ankle, the pelvis goes down and back, the knees forward and out.
    const rel = (b: ReturnType<typeof solve3>) => ({ pelvisY: -b.left.ankle.y, pelvisZ: -b.left.ankle.z, kneeZ: b.left.knee.z - b.left.ankle.z })
    expect(rel(bottom).pelvisY - rel(top).pelvisY).toBeGreaterThan(30)
    expect(rel(bottom).pelvisZ).toBeLessThan(rel(top).pelvisZ)
    expect(rel(bottom).kneeZ).toBeGreaterThan(rel(top).kneeZ)
    close(top.left.ankle.x, bottom.left.ankle.x, 0) // stance width holds within a unit
  })
})

describe('cameras', () => {
  const b = solve3(stand)
  it('side looks at the left side, front at the face, back at the back', () => {
    expect(project(b.left.hip, 'side').d).toBeGreaterThan(project(b.right.hip, 'side').d)
    expect(project(b.left.toe, 'front').d).toBeGreaterThan(project(b.left.heel, 'front').d)
    expect(project(b.left.hip, 'front').x).toBeGreaterThan(project(b.right.hip, 'front').x) // mirror
    expect(project(b.left.hip, 'back').x).toBeLessThan(project(b.right.hip, 'back').x)
  })

  it('3/4 sits between front and side: sees the near side and the face, depth along its view direction', () => {
    expect(project(b.left.hip, 'quarter').d).toBeGreaterThan(project(b.right.hip, 'quarter').d)
    expect(project(b.left.toe, 'quarter').d).toBeGreaterThan(project(b.left.heel, 'quarter').d)
    expect(project(b.left.toe, 'quarter').x).toBeGreaterThan(project(b.left.heel, 'quarter').x) // faces right, like the side view
    // Both hips stay apart on screen (the side view stacks them).
    expect(Math.abs(project(b.left.hip, 'quarter').x - project(b.right.hip, 'quarter').x)).toBeGreaterThan(8)
    for (const view of ['side', 'quarter', 'front', 'back'] as const) {
      const vd = viewDir(view)
      const p = { x: 3, y: -2, z: 5 }
      expect(project(p, view).d, view).toBeCloseTo(p.x * vd.x + p.y * vd.y + p.z * vd.z)
    }
  })

  it('every exercise defaults to side + 3/4 cameras', () => {
    expect(DEFAULT_VIEWS).toEqual(['side', 'quarter'])
    expect(BUILT_IN['goblet-squat']!.views).toBeUndefined()
    expect(VIEW_LABEL.quarter).toBe('3/4')
  })

  it('anchors the feet to the origin and draws parts back to front', () => {
    const f = figure(b, 'side', 'feet', { x: 100, y: 200 })
    close(f.floor, 200 + BONES.ankleHeight)
    const depths = f.parts.map((p) => p.depth)
    expect(depths).toEqual([...depths].sort((x, y) => x - y))
    expect(f.parts.at(-1)!.key).toBe('farm-l') // near forearm on top
    expect(f.parts.find((p) => p.key === 'leg-r')!.far).toBe(true)
  })

  it('places the goblet bell between the hands, below them', () => {
    const bb = solve3(BUILT_IN['goblet-squat']!.keyframes[0]!)
    const [bell] = bells(bb, 'goblet')
    close(bell!.center.x, (bb.left.hand.x + bb.right.hand.x) / 2)
    expect(bell!.center.y).toBeGreaterThan(bb.left.hand.y)
    expect(bells(bb, 'pair')).toHaveLength(2)
  })
})

describe('drawing', () => {
  it('outlines an ellipsoid exactly as the camera sees it', () => {
    const place = (p: { x: number; y: number; z: number }) => project(p, 'front')
    const sphere = ellipsoidPath({ x: 0, y: 0, z: 0 }, [{ x: 4, y: 0, z: 0 }, { x: 0, y: 4, z: 0 }, { x: 0, y: 0, z: 4 }], place)
    expect(sphere).toContain('A4.00,4.00')
    // Long along z, seen from the front: only the x and y radii show.
    const egg = ellipsoidPath({ x: 0, y: 0, z: 0 }, [{ x: 3, y: 0, z: 0 }, { x: 0, y: 5, z: 0 }, { x: 0, y: 0, z: 9 }], place)
    expect(egg).toMatch(/A5\.00,3\.00/)
  })

  it('from the front, trunk and legs share one outline with the crotch seam faded', () => {
    const front = figure(solve3(ANATOMY_POSE), 'front', 'feet', { x: 0, y: 0 })
    const core = front.parts.filter((p) => p.group === 'core')
    expect(core.map((p) => p.key).sort()).toEqual(['leg-l', 'leg-r', 'trunk'])
    expect(core.every((p) => !p.far && p.fade && p.fade.strength > 0.9)).toBe(true)
    // Thighs coming at the camera (bottom of a squat) bring part of the fold back.
    const squat = figure(solve3(BUILT_IN['goblet-squat']!.keyframes.at(-1)!), 'front', 'feet', { x: 0, y: 0 })
    expect(squat.parts.find((p) => p.key === 'trunk')!.fade!.strength).toBeLessThan(0.7)
  })

  it('trunk and legs keep one draw order through the rep (nothing pops mid-descent)', () => {
    const spec = BUILT_IN['goblet-squat']!
    for (let u = 0; u <= 1; u += 0.1) {
      const order = (view: 'front' | 'back') => {
        const keys = figure(solve3(poseAlong(spec.keyframes, u)), view, 'feet', { x: 0, y: 0 }).parts.map((p) => p.key)
        return keys.indexOf('leg-l') > keys.indexOf('trunk') && keys.indexOf('leg-r') > keys.indexOf('trunk')
      }
      expect(order('front'), `front u=${u}`).toBe(true) // legs over the trunk
      expect(order('back'), `back u=${u}`).toBe(false) // trunk over the legs
    }
  })

  it('from the side, legs and trunk stay one consecutive group with the hip seam faded', () => {
    const spec = BUILT_IN['goblet-squat']!
    for (const pose of [ANATOMY_POSE, ...spec.keyframes]) {
      const keys = figure(solve3(pose), 'side', 'feet', { x: 0, y: 0 }).parts.map((p) => p.key)
      const i = keys.indexOf('trunk')
      expect(keys.slice(i - 1, i + 2)).toEqual(['leg-r', 'trunk', 'leg-l'])
    }
    const side = figure(solve3(ANATOMY_POSE), 'side', 'feet', { x: 0, y: 0 })
    expect(side.parts.find((p) => p.key === 'leg-l')!.fade!.strength).toBe(1)
  })

  it('a forearm in front of its upper arm gets its own outline', () => {
    const goblet = figure(solve3(BUILT_IN['goblet-squat']!.keyframes[0]!), 'front', 'feet', { x: 0, y: 0 })
    expect(goblet.parts.find((p) => p.key === 'farm-l')!.edge).toBeGreaterThan(0.9)
    const hanging = figure(solve3(ANATOMY_POSE), 'front', 'feet', { x: 0, y: 0 })
    expect(hanging.parts.find((p) => p.key === 'farm-l')!.edge).toBeLessThan(0.1)
  })

  it('draws form lines only where they face the camera', () => {
    const lines = (view: 'front' | 'back') => figure(solve3(ANATOMY_POSE), view, 'feet', { x: 0, y: 0 }).parts.find((p) => p.key === 'trunk')!.lines!
    expect(lines('front').length).toBeGreaterThan(2)
    expect(lines('back').length).toBeGreaterThan(2)
    expect(lines('front').join('')).not.toEqual(lines('back').join(''))
  })
})

describe('muscles', () => {
  const b = solve3(ANATOMY_POSE)
  const shapes = (view: 'front' | 'back', m: keyof typeof MUSCLES) => muscleRegions(figure(b, view, 'feet', { x: 0, y: 0 }), view, m)

  it('every muscle has a place on the body', () => {
    for (const m of ALL) expect(MUSCLES[m].length, m).toBeGreaterThan(0)
  })

  it('draws a muscle as one closed shape per side, on its own part', () => {
    // three heads per leg
    const quads = shapes('front', 'quads')
    expect(quads.map((r) => r.part).sort()).toEqual(['leg-l', 'leg-l', 'leg-l', 'leg-r', 'leg-r', 'leg-r'])
    for (const r of quads) expect(r.d).toMatch(/^M.*Z$/)
    expect(shapes('front', 'chest').map((r) => r.part)).toEqual(['trunk', 'trunk'])
  })

  it('front muscles show from the front, back muscles from the back', () => {
    // (the quads' outer head wraps round far enough to show at the edge from behind)
    for (const m of ['chest', 'abs', 'hipFlexors', 'biceps'] as const) {
      expect(shapes('front', m).length, m).toBeGreaterThan(0)
      expect(shapes('back', m).length, m).toBe(0)
    }
    for (const m of ['upperBack', 'lats', 'hamstrings', 'triceps', 'calves'] as const) {
      expect(shapes('back', m).length, m).toBeGreaterThan(0)
      expect(shapes('front', m).length, m).toBe(0)
    }
  })

  it('each shape knows its highlight: inside its box, facing the camera, sized to the shape', () => {
    const fig = figure(b, 'front', 'feet', { x: 0, y: 0 })
    for (const r of muscleRegions(fig, 'front', 'chest')) {
      expect(r.hot.facing).toBeGreaterThan(0.5)
      expect(r.hot.facing).toBeLessThanOrEqual(1)
      expect(r.hot.r).toBeGreaterThan(2)
      const nums = r.d.match(/-?[\d.]+/g)!.map(Number)
      const xs = nums.filter((_, i) => i % 2 === 0)
      expect(r.hot.x).toBeGreaterThanOrEqual(Math.min(...xs) - 0.5)
      expect(r.hot.x).toBeLessThanOrEqual(Math.max(...xs) + 0.5)
    }
  })

  it('from 3/4, legs stay in front of the trunk and the near leg over the far one, all rep long', () => {
    const spec = BUILT_IN['goblet-squat']!
    for (let u = 0; u <= 1; u += 0.1) {
      const keys = figure(solve3(poseAlong(spec.keyframes, u)), 'quarter', 'feet', { x: 0, y: 0 }).parts.map((p) => p.key)
      expect(keys.indexOf('leg-r'), `u=${u}`).toBeGreaterThan(keys.indexOf('trunk'))
      expect(keys.indexOf('leg-l'), `u=${u}`).toBeGreaterThan(keys.indexOf('leg-r'))
    }
  })

  it('a far upper arm never pops over the trunk, from any camera, all rep long', () => {
    const spec = BUILT_IN['goblet-squat']!
    for (const view of ['side', 'quarter'] as const)
      for (let u = 0; u <= 1.001; u += 0.05) {
        const keys = figure(solve3(poseAlong(spec.keyframes, u)), view, 'feet', { x: 0, y: 0 }).parts.map((p) => p.key)
        expect(keys.indexOf('uarm-r'), `${view} u=${u}`).toBeLessThan(keys.indexOf('trunk'))
        expect(keys.indexOf('uarm-l'), `${view} u=${u}`).toBeGreaterThan(keys.indexOf('trunk'))
      }
  })

  it('neutral tissue (shins, inner thighs) is drawn too', () => {
    expect(neutralRegions(figure(b, 'front', 'feet', { x: 0, y: 0 }), 'front').length).toBeGreaterThan(2)
  })
})

describe('poses and timeline', () => {
  it('interpolates through the keyframes in order', () => {
    const frames: Pose[] = [stand, { ...stand, lean: 10 }, { ...stand, lean: 30 }]
    expect(poseAlong(frames, 0).lean).toBe(0)
    expect(poseAlong(frames, 0.25).lean).toBe(5)
    expect(poseAlong(frames, 0.75).lean).toBe(20)
    expect(poseAlong(frames, 1.5).lean).toBe(30)
    expect(poseAlong([stand], 0.5)).toBe(stand)
  })

  it('follows the tempo: down, hold, up, reset', () => {
    const tempo = { down: 3, pauseBottom: 1, up: 1, pauseTop: 0 }
    expect(phaseDurations(tempo).pauseTop).toBeGreaterThan(0)
    expect(frameAt(tempo, 0.01).phase).toBe('down')
    expect(frameAt(tempo, 1.5).depth).toBeCloseTo(0.5)
    expect(frameAt(tempo, 3.5)).toMatchObject({ phase: 'pauseBottom', depth: 1 })
    expect(frameAt(tempo, 4.5).phase).toBe('up')
    expect(frameAt(tempo, 5.2)).toMatchObject({ phase: 'pauseTop', depth: 0 })
    const total = 3 + 1 + 1 + phaseDurations(tempo).pauseTop
    expect(frameAt(tempo, total + 1.5).depth).toBeCloseTo(0.5)
  })

  it('effort peaks at the bottom and the start of the drive', () => {
    const tempo = { down: 2, pauseBottom: 1, up: 1, pauseTop: 1 }
    const e = (s: number) => effort(frameAt(tempo, s))
    expect(e(2.5)).toBeGreaterThan(e(0.5))
    expect(e(3.05)).toBeGreaterThan(e(3.9))
  })
})

describe('hips from the front and 3/4', () => {
  const ys = (d: string) => (d.match(/-?\d+\.\d+/g) ?? []).map(Number).filter((_, i) => i % 2 === 1)
  it('standing thighs never dome up over the belly, and share the trunk outline (arms never split them off)', () => {
    for (const id of ['biceps-curl', 'farmer-hold', 'lateral-raise'])
      for (const view of ['front', 'quarter'] as const)
        for (const u of [0, 1]) {
          const spec = BUILT_IN[id]!
          const f = figureFor(spec, solve3(poseAlong(spec.keyframes, u)), view, { x: 0, y: 0 })
          const keys = f.parts.map((p) => p.key)
          const run = keys.slice(keys.indexOf('trunk'), Math.max(keys.indexOf('leg-l'), keys.indexOf('leg-r')) + 1)
          expect(run.every((k) => k === 'trunk' || k.startsWith('leg')), `${id} ${view} ${u}: ${run}`).toBe(true)
          const hipY = f.place(f.body.left.hip).y
          for (const leg of ['leg-l', 'leg-r']) expect(Math.min(...ys(f.parts.find((p) => p.key === leg)!.paths[0]!)), `${id} ${view} ${leg}`).toBeGreaterThan(hipY)
        }
  })

  it('in a deep squat the thigh keeps its full rounded top', () => {
    const spec = BUILT_IN['goblet-squat']!
    const f = figureFor(spec, solve3(spec.keyframes.at(-1)!), 'front', { x: 0, y: 0 })
    const hipY = f.place(f.body.left.hip).y
    expect(Math.min(...ys(f.parts.find((p) => p.key === 'leg-l')!.paths[0]!))).toBeLessThan(hipY)
  })
})

describe('animationFor', () => {
  it("prefers the exercise's own spec, falls back to the built-in", () => {
    const own = { anchor: 'pelvis', keyframes: [stand] }
    expect(animationFor({ id: 'goblet-squat', animation: own })).toBe(own)
    expect(animationFor({ id: 'goblet-squat', animation: null })).toBe(BUILT_IN['goblet-squat'])
    expect(animationFor({ id: 'goblet-squat', animation: { junk: 1 } })).toBe(BUILT_IN['goblet-squat'])
    expect(animationFor({ id: 'my-own-move', animation: null })).toBeUndefined()
  })
})

describe('standing family', () => {
  const ids = Object.keys(BUILT_IN)
  const origin = { x: 116, y: 206 }

  it('every built-in has valid keyframes and draws finite shapes from every default camera', () => {
    for (const id of ids) {
      const spec = BUILT_IN[id]!
      expect(spec.keyframes.length, id).toBeGreaterThanOrEqual(2)
      for (const view of spec.views ?? DEFAULT_VIEWS)
        for (const u of [0, 0.5, 1]) {
          const f = figureFor(spec, solve3(poseAlong(spec.keyframes, u)), view, origin)
          for (const p of f.parts) expect(p.paths.join(" "), `${id} ${view} ${u} ${p.key}`).not.toMatch(/NaN|Infinity/)
        }
    }
  })

  it('standing feet sit on the floor; a raised heel lifts the body', () => {
    const flat = solve3(poseAlong(BUILT_IN['biceps-curl']!.keyframes, 0))
    expect(soleY(flat.left)).toBeCloseTo(flat.left.ankle.y + BONES.ankleHeight, 5)
    const raise = BUILT_IN['single-leg-calf-raise']!
    const at = (u: number) => figure(solve3(poseAlong(raise.keyframes, u)), 'side', 'feet', origin, raise.plant)
    const top = at(0)
    const bottom = at(1)
    expect(top.floor).toBeCloseTo(bottom.floor, 5)
    expect(top.place(top.body.pelvis).y).toBeLessThan(bottom.place(bottom.body.pelvis).y - 2)
  })

  it('a planted foot stays put while the other steps away', () => {
    const lunge = BUILT_IN['reverse-lunge']!
    const at = (u: number) => {
      const f = figure(solve3(poseAlong(lunge.keyframes, u)), 'side', 'feet', origin, lunge.plant)
      return { near: f.place(f.body.left.ankle).x, far: f.place(f.body.right.ankle).x }
    }
    expect(at(1).near).toBeCloseTo(at(0).near, 0)
    expect(at(1).far).toBeLessThan(at(0).far - 30)
  })

  it('a neutral handle runs front to back on a hanging arm; the default runs across', () => {
    const b = solve3(poseAlong(BUILT_IN['farmer-hold']!.keyframes, 0))
    expect(Math.abs(bells(b, 'pair', 'neutral')[0]!.axis.z)).toBeGreaterThan(0.9)
    expect(bells(b, 'pair')[0]!.axis.x).toBe(1)
  })

  it('the frame holds the whole rep and only grows when it has to', () => {
    const box = (id: string) => frameBox(BUILT_IN[id]!, 'side', origin).split(' ').map(Number)
    expect(box('biceps-curl')).toEqual([BASE_BOX.x, BASE_BOX.y, BASE_BOX.w, BASE_BOX.h])
    const [, y, w, h] = box('standing-overhead-press') as [number, number, number, number]
    expect(y).toBeLessThan(BASE_BOX.y)
    expect(y + h).toBeCloseTo(BASE_BOX.y + BASE_BOX.h, 0) // the floor stays put
    expect(w / h).toBeCloseTo(BASE_BOX.w / BASE_BOX.h, 2)
  })
})

describe('modular dumbbells', () => {
  const b = bells(solve3(poseAlong(BUILT_IN['biceps-curl']!.keyframes, 1)), 'pair')[0]!
  const pieces = bellPieces(b)

  it('mirror about the grip, plates getting smaller outwards, with a spin-lock nut and bar end past them', () => {
    const right = pieces.filter((p) => p.k0 >= 0).sort((p, q) => p.k0 - q.k0)
    const left = pieces.filter((p) => p.k1 <= 0).sort((p, q) => q.k1 - p.k1)
    expect(left.map((p) => [p.kind, -p.k1, -p.k0, p.r])).toEqual(right.map((p) => [p.kind, p.k0, p.k1, p.r]))
    const plates = right.filter((p) => p.kind === 'plate')
    expect(plates.length).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < plates.length; i++) expect(plates[i]!.r).toBeLessThan(plates[i - 1]!.r)
    expect(right.at(-1)!.kind).toBe('bar')
    expect(right.at(-1)!.k1).toBeCloseTo(b.halfLen, 5) // the frame sizes the bell by its full length
    expect(pieces.find((p) => p.kind === 'grip')!.k0).toBeLessThan(0)
  })

  it('scale with the plate size (the goblet bell is bigger)', () => {
    const g = bells(solve3(poseAlong(BUILT_IN['goblet-squat']!.keyframes, 0)), 'goblet')[0]!
    expect(Math.max(...bellPieces(g).map((p) => p.r))).toBeCloseTo((g.plateR / b.plateR) * Math.max(...pieces.map((p) => p.r)), 5)
  })
})

describe('dumbbells loaded with the set’s plates', () => {
  const body = solve3(poseAlong(BUILT_IN['biceps-curl']!.keyframes, 1))
  const sidePlates = (plates: number[]) => {
    const b = bells(body, 'pair', 'across', plates)[0]!
    return { b, plates: bellPieces(b).filter((p) => p.kind === 'plate' && p.k0 >= 0).sort((p, q) => p.k0 - q.k0) }
  }

  it('draws one plate per kg value, inside out, heavier plates bigger and thicker', () => {
    const { plates } = sidePlates([2, 1, 1])
    expect(plates).toHaveLength(3)
    expect(plates[0]!.r).toBeGreaterThan(plates[1]!.r)
    expect(plates[0]!.k1 - plates[0]!.k0).toBeGreaterThan(plates[1]!.k1 - plates[1]!.k0)
    expect(plates[1]!.r).toBe(plates[2]!.r)
    for (let i = 1; i < plates.length; i++) expect(plates[i]!.k0).toBeCloseTo(plates[i - 1]!.k1, 5) // stacked, no gaps
    expect(plateSize(2).r).toBeCloseTo(8.9, 1) // about the generic bell's inner plate
  })

  it('gets longer with more plates, and its length and size are known to the frame', () => {
    const short = sidePlates([2]).b
    const long = sidePlates([2, 2, 2, 1]).b
    expect(long.halfLen).toBeGreaterThan(short.halfLen)
    expect(Math.max(...bellPieces(long).map((p) => p.k1))).toBeCloseTo(long.halfLen, 5)
    expect(long.plateR).toBeCloseTo(plateSize(2).r, 5)
  })

  it('is a bare handle with collars and nuts when there are no plates', () => {
    const { b, plates } = sidePlates([])
    expect(plates).toHaveLength(0)
    expect(bellPieces(b).some((p) => p.kind === 'grip')).toBe(true)
    expect(b.halfLen).toBeLessThan(bells(body, 'pair')[0]!.halfLen)
  })

  it('keeps the goblet bell’s top plates just above the hands', () => {
    const gb = solve3(poseAlong(BUILT_IN['goblet-squat']!.keyframes, 0))
    const g = bells(gb, 'goblet', 'across', [2, 1])[0]!
    const handsY = (gb.left.hand.y + gb.right.hand.y) / 2
    expect(g.center.y - handsY).toBeCloseTo(8.6, 5) // the top side's inner plate face sits 1.4 below the hands
  })
})

describe('arm draw order through a rep', () => {
  // a hand hanging under a hinged torso sits about level with the body: its forearm must not hop
  // over the trunk and legs partway through the rep (the far arm "popping" in the 3/4 row)
  it.each(['bent-over-row', 'romanian-deadlift', 'rear-delt-fly'])('%s 3/4: the order never changes', (id) => {
    const s = BUILT_IN[id]!
    const orders = new Set<string>()
    for (let i = 0; i <= 100; i++) {
      const f = figureFor(s, solve3(poseAlong(s.keyframes, i / 100)), 'quarter', { x: 114, y: 206 })
      orders.add(f.parts.map((p) => p.key).join(' '))
    }
    expect([...orders]).toHaveLength(1)
  })
  it('a far arm dims smoothly, not in one step', () => {
    const s = BUILT_IN['bent-over-row']!
    const dims = Array.from({ length: 101 }, (_, i) =>
      figureFor(s, solve3(poseAlong(s.keyframes, i / 100)), 'quarter', { x: 114, y: 206 }).parts.find((p) => p.key === 'farm-r')!.dim!)
    for (let i = 1; i < dims.length; i++) expect(Math.abs(dims[i]! - dims[i - 1]!)).toBeLessThan(0.08)
  })
})

describe('rear 3/4 camera', () => {
  it('sees the body from behind-left, drawn with the front of the body to the right like the others', () => {
    // a point in front of the body lands right of one behind it; the left side is nearer the camera
    expect(project({ x: 0, y: 0, z: 10 }, 'rear').x).toBeGreaterThan(project({ x: 0, y: 0, z: -10 }, 'rear').x)
    // the left (near) side is -x, as in the front 3/4
    expect(project({ x: -10, y: 0, z: 0 }, 'rear').d).toBeGreaterThan(project({ x: 10, y: 0, z: 0 }, 'rear').d)
    expect(Math.sign(project({ x: -10, y: 0, z: 0 }, 'quarter').d)).toBe(1)
    expect(project({ x: 0, y: 0, z: -10 }, 'rear').d).toBeGreaterThan(project({ x: 0, y: 0, z: 10 }, 'rear').d)
  })
})

describe('ankles', () => {
  // the angle between the shin (knee to ankle) and the foot (heel to toe): about 90 standing, ~50 on tiptoe
  // or pointed, ~126 at the bottom of a squat, ~138 on tucked toes (push-up). Past that the foot folds back onto the shin and vanishes in its
  // outline (the raised foot of the single-leg calf raise was at ~162).
  it.each(Object.keys(BUILT_IN))('%s: every foot stays in a human range', (id) => {
    const s = BUILT_IN[id]!
    for (let i = 0; i <= 20; i++) {
      const b = solve3(poseAlong(s.keyframes, i / 20))
      for (const side of [b.left, b.right]) {
        const shin = { x: side.ankle.x - side.knee.x, y: side.ankle.y - side.knee.y, z: side.ankle.z - side.knee.z }
        const foot = { x: side.toe.x - side.heel.x, y: side.toe.y - side.heel.y, z: side.toe.z - side.heel.z }
        const cos = (shin.x * foot.x + shin.y * foot.y + shin.z * foot.z) / (Math.hypot(shin.x, shin.y, shin.z) * Math.hypot(foot.x, foot.y, foot.z))
        const deg = (Math.acos(cos) * 180) / Math.PI
        expect(deg, `${id} at ${i / 20}`).toBeGreaterThan(35)
        expect(deg, `${id} at ${i / 20}`).toBeLessThan(145)
      }
    }
  })
})

describe('single-leg calf raise', () => {
  // the free foot hangs just behind, toes pointed, clear of the floor all the way down (it used to drag
  // its toes at the bottom, and before that was folded back into the shin)
  it('keeps the free foot off the floor', () => {
    const s = BUILT_IN['single-leg-calf-raise']!
    for (let i = 0; i <= 20; i++) {
      const b = solve3(poseAlong(s.keyframes, i / 20))
      expect(soleY(b.left) - Math.max(b.right.toe.y, soleY(b.right))).toBeGreaterThan(5)
    }
  })
})

describe('fixed (hex) dumbbells', () => {
  const body = solve3(poseAlong(BUILT_IN['biceps-curl']!.keyframes, 1))
  const fixed = (kg: number, plates?: number[]) => bells(body, 'pair', 'across', plates, kg)[0]!

  it('are a grip and two hex heads, no plates, even if plates are passed', () => {
    const b = fixed(12.5, [2, 1])
    const pieces = bellPieces(b)
    expect(pieces.map((p) => p.kind).sort()).toEqual(['grip', 'hex', 'hex'])
    expect(Math.max(...pieces.map((p) => p.k1))).toBeCloseTo(b.halfLen, 5)
    expect(b.plateR).toBeCloseTo(hexSize(12.5).r, 5)
  })

  it('heavier heads are bigger and longer; a 10 kg head is about 13 cm across', () => {
    expect(hexSize(20).r).toBeGreaterThan(hexSize(10).r)
    expect(hexSize(20).w).toBeGreaterThan(hexSize(10).w)
    expect(2 * hexSize(10).r).toBeCloseTo(13.2, 1)
  })

  it('a goblet hex bell sits on the hands by its head', () => {
    const g = bells(solve3(poseAlong(BUILT_IN['goblet-squat']!.keyframes, 0)), 'goblet', 'across', undefined, 16)[0]!
    expect(g.fixedKg).toBe(16)
  })
})

describe('placement (a trail without a layout)', () => {
  it('places a point exactly as the full layout does, for every built-in and camera', async () => {
    const { figureFor, placementFor, solve3, poseAlong } = await import('./rig')
    for (const spec of Object.values(BUILT_IN))
      for (const view of ['side', 'quarter', 'rear', 'front', 'back'] as const)
        for (const d of [0, 0.5, 1]) {
          const body = solve3(poseAlong(spec.keyframes, d))
          const O = { x: 116, y: 206 }
          expect(placementFor(spec, body, view, O).place(body.left.hand)).toEqual(figureFor(spec, body, view, O).place(body.left.hand))
        }
  })
})
