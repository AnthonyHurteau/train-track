import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ExerciseAnimation from '@/components/ExerciseAnimation.vue'
import { BUILT_IN } from '.'
import { bikePose } from './bike'
import { layers } from '@/lib/layers'
import { BASE_BOX, BIKE, BONES, bellDepth, bikeFloor, bikePieces, figureFor, frameBox, loopFrame, pedalAt, poseAlong, solve3 } from '@/lib/rig'

const origin = { x: 116, y: 206 }
const bike = BUILT_IN['bike']!

describe('stationary bike', () => {
  it('is a built-in loop on the bike, the last keyframe the same as the first', () => {
    expect(bike.bike).toBe(true)
    expect(bike.anchor).toBe('pelvis')
    expect(bike.loop).toBeGreaterThan(0)
    const first = bike.keyframes[0]!
    const last = bike.keyframes.at(-1)!
    expect(last.crank! - first.crank!).toBe(360)
    for (const k of ['thigh', 'shin', 'upperArm'] as const) expect(last.near[k]).toBeCloseTo(first.near[k], 6)
  })

  it('a loop runs at an even pace, round and round', () => {
    expect(loopFrame(2, 0.5).depth).toBeCloseTo(0.25, 9)
    expect(loopFrame(2, 2.5).depth).toBeCloseTo(0.25, 9)
    expect(loopFrame(2, -0.5).depth).toBeCloseTo(0.75, 9)
  })

  it('keeps both feet on the pedals all the way round', () => {
    for (let i = 0; i <= 32; i++) {
      const u = i / 32
      const b = solve3(poseAlong(bike.keyframes, u))
      for (const [s, side, a] of [[b.left, -1, b.crank], [b.right, 1, b.crank + 180]] as const) {
        const p = pedalAt(b, a, side)
        // the ankle 6 above and 9 behind its pedal, within a unit between the solved keyframes
        expect(Math.hypot(s.ankle.y - (p.y - 6), s.ankle.z - (p.z - 9)), `${u}`).toBeLessThan(1)
      }
    }
  })

  it('the pedals go round the bottom bracket, opposite each other', () => {
    const b = solve3(bikePose(90))
    const near = pedalAt(b, 90, -1)
    const far = pedalAt(b, 270, 1)
    const floor = bikeFloor(b)
    expect(near.y).toBeCloseTo(floor - BIKE.bb.h, 6)
    expect(near.z - far.z).toBeCloseTo(2 * BIKE.crank, 6)
  })

  it('hands on the bar, the glutes on the saddle, the floor where it is standing', () => {
    const f = figureFor(bike, solve3(bike.keyframes[0]!), 'side', origin)
    expect(f.floor).toBeCloseTo(origin.y + BONES.ankleHeight, 6)
    const b = f.body
    const barY = bikeFloor(b) - BIKE.bar.h
    expect(Math.abs(b.left.hand.y - barY)).toBeLessThan(3)
    expect(Math.abs(b.left.hand.z - BIKE.bar.z)).toBeLessThan(3)
  })

  it('draws the bike between the legs: frame behind the near leg, in front of the far one', () => {
    const pieces = bikePieces(solve3(bike.keyframes[0]!))
    expect(pieces.every((p) => p.key.startsWith('bike-') && p.pieces && (p.bias !== undefined || p.layer))).toBe(true)
    // each crank and pedal goes with the leg on its side, whatever their angle (no pop as they turn)
    expect(pieces.filter((p) => /crank|pedal/.test(p.key)).map((p) => [p.key, p.layer])).toEqual([
      ['bike-crank-1', 'leg-l'], ['bike-pedal-1', 'leg-l'], ['bike-crank1', 'leg-r'], ['bike-pedal1', 'leg-r'],
    ])
    for (const view of ['side', 'quarter', 'front'] as const)
      for (const k of bike.keyframes) {
        const body = solve3(k)
        const fig = figureFor(bike, body, view, origin)
        const order = layers(fig.parts, bikePieces(body).map((b) => ({ key: b.key, depth: bellDepth(b, fig) }))).flatMap((l) => (l.kind === 'run' ? l.parts.map((p) => p.key) : [l.key]))
        const at = (key: string) => order.indexOf(key)
        for (const [leg, side] of [['leg-l', -1], ['leg-r', 1]] as const) {
          // behind its own leg (the foot on the pedal), the crank before the pedal
          expect(at(`bike-pedal${side}`), `${view}: pedal${side} behind ${leg}`).toBeLessThan(at(leg))
          expect(at(`bike-crank${side}`)).toBeLessThan(at(`bike-pedal${side}`))
        }
        // the near ones in front of the frame, the far ones behind it
        expect(at('bike-down'), view).toBeLessThan(at('bike-crank-1'))
        expect(at('bike-pedal1'), view).toBeLessThan(at('bike-down'))
      }
    // the draw order, from the side, round the crank: far leg, frame, trunk and near leg
    for (const k of bike.keyframes) {
      const fig = figureFor(bike, solve3(k), 'side', origin)
      const order = layers(fig.parts, pieces.map((b) => ({ key: b.key, depth: bellDepth(b, fig) }))).flatMap((l) => (l.kind === 'run' ? l.parts.map((p) => p.key) : [l.key]))
      const at = (key: string) => order.indexOf(key)
      expect(at('leg-r')).toBeLessThan(at('bike-down'))
      expect(at('bike-down')).toBeLessThan(at('trunk') === -1 ? at('leg-l') : Math.min(at('trunk'), at('leg-l')))
      expect(at('bike-saddle')).toBeLessThan(at('leg-r'))
      expect(at('bike-wheel')).toBeLessThan(at('leg-l'))
      // the feet cross under the base: far halves behind it, near halves in front
      for (const i of [0, 1]) {
        expect(at(`bike-foot${i}-far`)).toBeLessThan(at('bike-base'))
        expect(at(`bike-foot${i}-near`)).toBeGreaterThan(at('bike-base'))
      }
    }
    const html = mount(ExerciseAnimation, { props: { spec: bike, at: 0.3 } }).html()
    expect(html).not.toMatch(/NaN/)
    // no rep timeline for a loop
    expect(html).not.toContain('Lower')
  })

  it('frames the bike and rider at the standard shape', () => {
    const [, y, w, h] = frameBox(bike, 'side', origin).split(' ').map(Number) as [number, number, number, number]
    expect(y + h).toBeCloseTo(BASE_BOX.y + BASE_BOX.h, 0)
    expect(w / h).toBeCloseTo(BASE_BOX.w / BASE_BOX.h, 2)
  })
})
