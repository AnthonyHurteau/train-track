import { describe, expect, it } from 'vitest'
import {
  ANATOMY_POSE, BONES, MUSCLES, bells, ellipsoidPath, effort, figure, frameAt, muscleDots, phaseDurations, poseAlong, project, solve3, type Pose,
} from './rig'
import { MUSCLES as ALL } from './types'
import { BUILT_IN, animationFor } from '@/animations'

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
    // Thighs coming at the camera (bottom of a squat) bring the fold back.
    const squat = figure(solve3(BUILT_IN['goblet-squat']!.keyframes.at(-1)!), 'front', 'feet', { x: 0, y: 0 })
    expect(squat.parts.find((p) => p.key === 'trunk')!.fade!.strength).toBeLessThan(0.2)
    // The side view keeps separate outlines.
    expect(figure(solve3(ANATOMY_POSE), 'side', 'feet', { x: 0, y: 0 }).parts.some((p) => p.group === 'core')).toBe(false)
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
  const dots = (view: 'front' | 'back', m: keyof typeof MUSCLES) => muscleDots(figure(b, view, 'feet', { x: 0, y: 0 }), view, m).length

  it('every muscle has a place on the body', () => {
    for (const m of ALL) expect(MUSCLES[m].length, m).toBeGreaterThan(0)
  })

  it('muscles fade towards their edges', () => {
    const ws = muscleDots(figure(b, 'front', 'feet', { x: 0, y: 0 }), 'front', 'abs').map((d) => d.w)
    expect(Math.max(...ws)).toBe(1)
    expect(Math.min(...ws)).toBeLessThan(0.3)
  })

  it('front muscles show from the front, back muscles from the back', () => {
    for (const m of ['chest', 'abs', 'quads', 'biceps'] as const) {
      expect(dots('front', m), m).toBeGreaterThan(0)
      expect(dots('back', m), m).toBe(0)
    }
    for (const m of ['upperBack', 'lats', 'hamstrings', 'triceps', 'calves'] as const) {
      expect(dots('back', m), m).toBeGreaterThan(0)
      expect(dots('front', m), m).toBe(0)
    }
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

describe('animationFor', () => {
  it("prefers the exercise's own spec, falls back to the built-in", () => {
    const own = { anchor: 'pelvis', keyframes: [stand] }
    expect(animationFor({ id: 'goblet-squat', animation: own })).toBe(own)
    expect(animationFor({ id: 'goblet-squat', animation: null })).toBe(BUILT_IN['goblet-squat'])
    expect(animationFor({ id: 'goblet-squat', animation: { junk: 1 } })).toBe(BUILT_IN['goblet-squat'])
    expect(animationFor({ id: 'plank', animation: null })).toBeUndefined()
  })
})
