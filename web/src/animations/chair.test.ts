import { describe, expect, it } from 'vitest'
import { BUILT_IN } from '.'
import { soleY, solve3 } from '@/lib/rig'

describe('Bulgarian split squat', () => {
  const ex = BUILT_IN['bulgarian-split-squat']!
  const at = (i: number) => {
    const b = solve3(ex.keyframes[i]!)
    const floor = Math.max(soleY(b.left), soleY(b.right))
    const r = b.left // rear leg (near)
    const u = { y: r.hip.y - r.knee.y, z: r.hip.z - r.knee.z }
    const v = { y: r.ankle.y - r.knee.y, z: r.ankle.z - r.knee.z }
    const inner = (Math.acos((u.y * v.y + u.z * v.z) / Math.hypot(u.y, u.z) / Math.hypot(v.y, v.z)) * 180) / Math.PI
    return { b, floor, flex: 180 - inner, kneeUp: floor - r.knee.y }
  }

  it('the rear knee bends within what a knee can (about 100° at the bottom), off the floor', () => {
    for (let i = 0; i < ex.keyframes.length; i++) {
      const { flex, kneeUp } = at(i)
      expect(flex, `keyframe ${i}`).toBeLessThan(115)
      expect(kneeUp, `keyframe ${i}`).toBeGreaterThan(8)
    }
    expect(at(ex.keyframes.length - 1).flex).toBeGreaterThan(90)
  })

  it('the hip drops nearly straight down over the feet', () => {
    const top = at(0)
    const bottom = at(ex.keyframes.length - 1)
    // hip relative to the planted (front, far) ankle
    const dz = (b: typeof top.b) => b.right.ankle.z - b.left.hip.z
    expect(Math.abs(dz(top.b) - dz(bottom.b))).toBeLessThan(10)
    const hipUp = (s: typeof top) => s.floor - s.b.left.hip.y
    expect(hipUp(top) - hipUp(bottom)).toBeGreaterThan(25)
  })
})
