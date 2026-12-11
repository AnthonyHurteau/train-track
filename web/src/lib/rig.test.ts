import { describe, expect, it } from 'vitest'
import { BONES, effort, frameAt, phaseDurations, poseAlong, solve, type Pose } from './rig'
import { BUILT_IN, animationFor } from '@/animations'

const stand: Pose = { lean: 0, neck: 0, near: { upperArm: 0, forearm: 0, thigh: 0, shin: 0, foot: 90 } }
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6)

describe('forward kinematics', () => {
  it('stacks a standing figure straight up from the planted ankle', () => {
    const s = solve(stand, 'feet', { x: 100, y: 200 })
    close(s.near.leg.ankle.x, 100)
    close(s.near.leg.ankle.y, 200)
    close(s.pelvis.y, 200 - BONES.shin - BONES.thigh)
    close(s.chest.x, 100)
    close(s.chest.y, s.pelvis.y - BONES.torso)
    close(s.near.leg.toe.x, 100 + BONES.foot)
    close(s.floor, 200 + BONES.ankleHeight)
    expect(s.head.y).toBeLessThan(s.neck.y)
  })

  it('keeps the feet planted as the hips drop in a squat', () => {
    const spec = BUILT_IN['goblet-squat']!
    const top = solve(spec.keyframes[0]!, 'feet', { x: 0, y: 0 })
    const bottom = solve(spec.keyframes.at(-1)!, 'feet', { x: 0, y: 0 })
    close(bottom.near.leg.ankle.x, top.near.leg.ankle.x)
    expect(bottom.pelvis.y - top.pelvis.y).toBeGreaterThan(30)
    expect(bottom.pelvis.x).toBeLessThan(top.pelvis.x) // hips go back
    expect(bottom.near.leg.knee.x).toBeGreaterThan(top.near.leg.knee.x) // knees go forward
  })

  it('anchoring the pelvis pins it instead', () => {
    const s = solve({ ...stand, near: { ...stand.near, thigh: 90 } }, 'pelvis', { x: 50, y: 50 })
    close(s.pelvis.x, 50)
    close(s.near.leg.knee.x, 50 + BONES.thigh)
  })

  it('a far side can differ from the near side', () => {
    const s = solve({ ...stand, far: { upperArm: 90 } }, 'pelvis', { x: 0, y: 0 })
    close(s.far.arm.elbow.x - s.far.arm.shoulder.x, BONES.upperArm)
    close(s.near.arm.elbow.x, s.near.arm.shoulder.x)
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
    expect(phaseDurations(tempo).pauseTop).toBeGreaterThan(0) // never a zero-length turnaround
    expect(frameAt(tempo, 0.01).phase).toBe('down')
    expect(frameAt(tempo, 1.5).depth).toBeCloseTo(0.5)
    expect(frameAt(tempo, 3.5)).toMatchObject({ phase: 'pauseBottom', depth: 1 })
    expect(frameAt(tempo, 4.5).phase).toBe('up')
    expect(frameAt(tempo, 5.2)).toMatchObject({ phase: 'pauseTop', depth: 0 })
    const total = 3 + 1 + 1 + phaseDurations(tempo).pauseTop
    expect(frameAt(tempo, total + 1.5).depth).toBeCloseTo(0.5) // loops
  })

  it('effort peaks at the bottom and the start of the drive', () => {
    const tempo = { down: 2, pauseBottom: 1, up: 1, pauseTop: 1 }
    const e = (s: number) => effort(frameAt(tempo, s))
    expect(e(2.5)).toBeGreaterThan(e(0.5))
    expect(e(3.05)).toBeGreaterThan(e(3.9))
    expect(e(4.5)).toBeLessThan(e(3.05))
  })
})

describe('animationFor', () => {
  it("prefers the exercise's own spec, falls back to the built-in", () => {
    const own = { view: 'side', anchor: 'pelvis', keyframes: [stand] }
    expect(animationFor({ id: 'goblet-squat', animation: own })).toBe(own)
    expect(animationFor({ id: 'goblet-squat', animation: null })).toBe(BUILT_IN['goblet-squat'])
    expect(animationFor({ id: 'goblet-squat', animation: { junk: 1 } })).toBe(BUILT_IN['goblet-squat'])
    expect(animationFor({ id: 'plank', animation: null })).toBeUndefined()
  })
})
