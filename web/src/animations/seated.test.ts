import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FigureSvg from '@/components/FigureSvg.vue'
import { PRESS_ARMS, SEAT, SEATED, seatedLegs } from './seated'
import { BUILT_IN } from '.'
import { BASE_BOX, BONES, CHAIR, bells, figureFor, frameBox, poseAlong, seatReach, soleY, solve3, type AnimationSpec, type View } from '@/lib/rig'

const origin = { x: 116, y: 206 }
const U = [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1]
const press = SEATED['seated-overhead-press']!
const at = (spec: AnimationSpec, u: number, view: View = 'side') => figureFor(spec, solve3(poseAlong(spec.keyframes, u)), view, origin)

describe('seated family', () => {
  it('the seated press is a built-in, sitting on a chair', () => {
    expect(BUILT_IN['seated-overhead-press']).toBe(press)
    expect(press.anchor).toBe('pelvis')
    expect(press.chair).toBe(SEAT)
    expect(press.dumbbell?.grip).toBe('pair')
  })

  it('the glutes rest on the seat and the soles on the floor through the rep', () => {
    for (const u of U) {
      const b = solve3(poseAlong(press.keyframes, u))
      const floor = seatReach(b) + CHAIR.height
      // a sole: within 1 unit of the floor (keyframes are blended linearly), never through it
      for (const s of [b.left, b.right]) {
        expect(floor - soleY(s), `sole ${u}`).toBeGreaterThan(-0.05)
        expect(floor - soleY(s), `sole ${u}`).toBeLessThan(1)
      }
      // flat feet, ahead of the seat's front edge
      expect(b.left.toe.y - b.left.heel.y).toBeCloseTo(0, 6)
      expect(b.left.heel.z).toBeGreaterThan(SEAT.at.z + CHAIR.deep)
    }
  })

  it('the pelvis, the feet and the floor stay put on screen from every camera', () => {
    for (const view of ['side', 'quarter'] as const) {
      const top = at(press, 0, view)
      for (const u of U.slice(1)) {
        const f = at(press, u, view)
        const d = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y)
        expect(d(f.place(f.body.pelvis), top.place(top.body.pelvis)), `pelvis ${view} ${u}`).toBeLessThan(0.5)
        expect(d(f.place(f.body.left.toe), top.place(top.body.left.toe)), `toe ${view} ${u}`).toBeLessThan(0.5)
        expect(f.floor).toBeCloseTo(top.floor, 6)
      }
    }
  })

  it('the floor is where it is standing, the seat the chair height above it', () => {
    const f = at(press, 0.5)
    expect(f.floor).toBeCloseTo(origin.y + BONES.ankleHeight, 6)
    const seat = f.chair!.find((c) => c.tone === 'seat')!
    expect(f.floor - seat.y0).toBeCloseTo(CHAIR.height, 1)
    // the glutes on it
    expect(f.place(f.body.pelvis).y + seatReach(f.body)).toBeCloseTo(seat.y0, 1)
  })

  it('sits tall against the backrest without going through it', () => {
    const f = at(press, 0)
    // the backrest's front, from the side: right edge of the panel behind the body
    const back = Math.max(...f.chair!.filter((c) => c.x1 < f.place(f.body.pelvis).x).map((c) => c.x1))
    const trunkBack = Math.min(...[0.1, 0.5, 0.8].map((t) => f.place({ x: 0, y: -t * BONES.torso, z: -11 }).x))
    expect(trunkBack - back).toBeGreaterThan(-1)
    expect(trunkBack - back).toBeLessThan(6)
  })

  it('the bells go from locked out overhead to beside the head, elbows out', () => {
    const b0 = solve3(press.keyframes[0]!)
    const b1 = solve3(press.keyframes.at(-1)!)
    const [top] = bells(b0, 'pair')
    const [bottom] = bells(b1, 'pair')
    expect(b0.left.shoulder.y - top!.center.y).toBeGreaterThan(50)
    expect(b1.left.shoulder.y - bottom!.center.y).toBeGreaterThan(20) // still above the shoulder
    expect(b1.left.shoulder.y - bottom!.center.y).toBeLessThan(45)
    expect(b1.left.shoulder.x - b1.left.elbow.x).toBeGreaterThan(20) // elbow out to the side
  })

  it('shares its arms with the standing press', () => {
    const standing = BUILT_IN['standing-overhead-press']!
    for (const [k, arms] of [[0, PRESS_ARMS.top], [1, PRESS_ARMS.bottom]] as const)
      for (const [key, v] of Object.entries(arms)) expect(standing.keyframes[k]!.near[key as keyof typeof arms]).toBe(v)
  })

  it('seatedLegs keeps the upper body and only sets the legs', () => {
    const p = seatedLegs({ lean: 5, neck: -3, near: { upperArm: 40, forearm: 90 } })
    expect(p.lean).toBe(5)
    expect(p.near.upperArm).toBe(40)
    expect(p.near.thigh).toBeGreaterThan(70) // thighs about level
    expect(p.near.thigh).toBeLessThan(100)
    expect(Math.abs(p.near.shin)).toBeLessThan(25) // shins about upright
  })

  it('the frame holds the chair and the whole rep, at the standard size, floor put', () => {
    for (const view of ['side', 'quarter'] as const) {
      const [x, y, w, h] = frameBox(press, view, origin).split(' ').map(Number) as [number, number, number, number]
      expect(y + h).toBeCloseTo(BASE_BOX.y + BASE_BOX.h, 0)
      expect(w).toBeCloseTo(BASE_BOX.w, 0)
      for (const u of U) {
        const f = at(press, u, view)
        for (const c of f.chair!) {
          expect(c.x0, view).toBeGreaterThan(x)
          expect(c.x1, view).toBeLessThan(x + w)
        }
        for (const p of [f.body.head, f.body.left.hand, f.body.right.hand, f.body.left.toe]) {
          const q = f.place(p)
          expect(q.x).toBeGreaterThan(x)
          expect(q.x).toBeLessThan(x + w)
          expect(q.y).toBeGreaterThan(y)
        }
      }
    }
  })

  it('the contact shadow runs under the chair legs and the feet', () => {
    const f = at(press, 0)
    expect(f.contact.x0).toBeLessThanOrEqual(Math.min(...f.chair!.map((c) => c.x0)) + 4)
    expect(f.contact.x1).toBeGreaterThanOrEqual(f.place(f.body.left.toe).x - 1)
  })
})

describe('chair', () => {
  /** The backrest's screen x from the side, against the pelvis, for a chair turned `facing`. */
  const backrest = (facing: number) => {
    const spec: AnimationSpec = { ...press, chair: { ...SEAT, facing } }
    const f = at(spec, 0)
    const top = Math.min(...f.chair!.map((c) => c.y0))
    const tall = f.chair!.filter((c) => c.y0 < top + 1)
    return (Math.min(...tall.map((c) => c.x0)) + Math.max(...tall.map((c) => c.x1))) / 2 - f.place(f.body.pelvis).x
  }

  it('turns about the vertical: backrest behind the figure, or in front of it facing the other way', () => {
    expect(backrest(0)).toBeLessThan(-10)
    expect(backrest(180)).toBeGreaterThan(10)
    // turned sideways, from the side the backrest is in the middle of the chair
    expect(Math.abs(backrest(90) - SEAT.at.z)).toBeLessThan(3)
  })

  it('shows at most two faces per box, every one a closed finite path, from any camera', () => {
    for (const view of ['side', 'quarter', 'rear', 'front', 'back'] as const)
      for (const facing of [0, 37, 90, 180]) {
        const f = at({ ...press, chair: { ...SEAT, facing } }, 0, view)
        expect(f.chair!.length).toBeGreaterThan(5)
        for (const c of f.chair!) {
          expect(c.d, `${view} ${facing}`).not.toMatch(/NaN|Infinity/)
          expect(c.d.endsWith('Z')).toBe(true)
          expect(c.x1).toBeGreaterThanOrEqual(c.x0)
          expect(c.y1).toBeGreaterThan(c.y0)
        }
      }
  })

  it('standing figures have no chair; FigureSvg draws one behind a seated body', () => {
    expect(at(BUILT_IN['biceps-curl']!, 0).chair).toBeUndefined()
    const f = at(press, 0.5, 'quarter')
    const w = mount(FigureSvg, { props: { fig: f, view: 'quarter', viewBox: '0 0 240 240' } })
    const html = w.html()
    const chairAt = html.indexOf(f.chair![0]!.d.slice(0, 20))
    expect(chairAt).toBeGreaterThan(0)
    // before the body's first silhouette (after the clip paths in <defs>)
    expect(chairAt).toBeGreaterThan(html.indexOf('</defs>'))
    expect(chairAt).toBeLessThan(html.indexOf('stroke-width="2.6"'))
  })
})
