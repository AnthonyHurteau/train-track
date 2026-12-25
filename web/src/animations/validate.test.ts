import { describe, expect, it } from 'vitest'
import { BUILT_IN, animationFor } from './index'
import { isAnimationSpec } from './validate'

const ok = () => structuredClone(BUILT_IN['goblet-squat']!) as unknown as Record<string, unknown>

describe('custom animations', () => {
  it('every built-in passes (the rules fit what the renderer draws)', () => {
    const bad = Object.entries(BUILT_IN).filter(([, s]) => !isAnimationSpec(s)).map(([id]) => id)
    expect(bad).toEqual([])
  })

  it('a malformed one is refused, and the built-in drawn instead: never a crash', () => {
    const broken: Array<(s: Record<string, unknown>) => void> = [
      (s) => (s.keyframes = []),
      (s) => (s.keyframes = [{}]),
      (s) => ((s.keyframes as Record<string, unknown>[])[0]!.near = { upperArm: 'x' }),
      (s) => ((s.keyframes as Record<string, Record<string, unknown>>[])[0]!.near!.thigh = Infinity),
      (s) => ((s.keyframes as Record<string, unknown>[])[0]!.lean = 1e9),
      (s) => (s.keyframes = Array(65).fill((s.keyframes as unknown[])[0])),
      (s) => (s.anchor = 'head'),
      (s) => (s.views = ['top']),
      (s) => (s.views = []),
      (s) => (s.views = ['side', 'side']),
      (s) => (s.dumbbell = { grip: 'one' }),
      (s) => (s.chair = { at: { x: 1 } }),
      (s) => (s.chair = { at: { z: 1 }, width: 0 }),
      (s) => (s.chair = { at: { z: 1 }, back: 'no' }),
      (s) => (s.loop = 0),
      (s) => (s.tempo = { down: 1, up: 1 }),
      (s) => (s.gripper = 'yes'),
      (s) => (s.wheel = 1),
    ]
    for (const [i, change] of broken.entries()) {
      const s = ok()
      change(s)
      expect(isAnimationSpec(s), `case ${i}`).toBe(false)
      expect(animationFor({ id: 'goblet-squat', animation: s })).toBe(BUILT_IN['goblet-squat'])
    }
    expect(animationFor({ id: 'zottman', animation: ok() })).toMatchObject({ anchor: ok().anchor })
  })
})
