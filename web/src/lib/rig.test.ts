import { describe, expect, it } from 'vitest'
import {
  ANATOMY_POSE, BONES, MUSCLES, bells, effort, figure, frameAt, muscleDots, phaseDurations, poseAlong, project, solve3, type Pose,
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
    expect(f.parts.at(-1)!.key).toBe('arm-l') // near arm on top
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

describe('muscles', () => {
  const b = solve3(ANATOMY_POSE)
  const dots = (view: 'front' | 'back', m: keyof typeof MUSCLES) => muscleDots(figure(b, view, 'feet', { x: 0, y: 0 }), view, m).length

  it('every muscle has a place on the body', () => {
    for (const m of ALL) expect(MUSCLES[m].length, m).toBeGreaterThan(0)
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
