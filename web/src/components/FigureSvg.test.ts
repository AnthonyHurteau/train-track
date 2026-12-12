import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FigureSvg from './FigureSvg.vue'
import { BUILT_IN } from '@/animations'
import { bells, figure, poseAlong, solve3 } from '@/lib/rig'

const spec = BUILT_IN['lateral-raise']!
const fig = figure(solve3(poseAlong(spec.keyframes, 0.5)), 'quarter', 'feet', { x: 114, y: 206 })
const pair = bells(fig.body, 'pair', 'neutral')
const trail = (x: number) => Array.from({ length: 6 }, (_, i) => ({ a: { x, y: 100 + i * 3 }, b: { x, y: 103 + i * 3 }, o: 0.5, w: 6 - i }))

describe('FigureSvg', () => {
  it('draws one motion trail per dumbbell, each with its own gradient', () => {
    const w = mount(FigureSvg, { props: { fig, view: 'quarter', bells: pair, trails: [trail(80), trail(150)], viewBox: '0 0 240 240' } })
    const comets = w.findAll('path[fill^="url(#comet"]')
    expect(comets).toHaveLength(2)
    expect(new Set(comets.map((c) => c.attributes('fill'))).size).toBe(2)
  })

  it('draws each bell as plates, collars and a grip, plates in the accent', () => {
    const w = mount(FigureSvg, { props: { fig, view: 'quarter', bells: pair, viewBox: '0 0 240 240' } })
    const rects = w.findAll('rect[rx]')
    const plates = rects.filter((r) => r.attributes('fill')?.startsWith('url(#iron'))
    expect(plates.length).toBe(2 * 6) // three plates a side, two bells
    expect(rects.filter((r) => r.attributes('fill') === 'var(--steel-lo)')).toHaveLength(2) // one grip each
  })
})
