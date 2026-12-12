import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { chart, chartMuscles, muscleWeights } from './anatomy'
import { MUSCLES } from './types'
import MuscleMap from '@/components/MuscleMap.vue'

describe('anatomy chart', () => {
  it('shows every muscle from at least one side', () => {
    const shown = new Set([...chartMuscles('front'), ...chartMuscles('back')])
    for (const m of MUSCLES) expect(shown.has(m), m).toBe(true)
  })

  it('draws mirrored shapes as closed paths', () => {
    for (const view of ['front', 'back'] as const) {
      const c = chart(view)
      expect(c.body.length).toBeGreaterThan(8)
      for (const { muscle, paths } of c.muscles) {
        expect(paths.length % 2, muscle).toBe(0) // left + right
        for (const d of paths) expect(d).toMatch(/^M[-\d.]+,[-\d.]+C.*Z$/)
      }
    }
  })

  it('front and back show different muscles', () => {
    expect(chartMuscles('front')).toContain('chest')
    expect(chartMuscles('front')).not.toContain('glutes')
    expect(chartMuscles('back')).toContain('glutes')
    expect(chartMuscles('back')).not.toContain('chest')
  })

  it('weights: main full, helpers lighter, explicit weights win and clamp', () => {
    const w = muscleWeights(['quads'], ['abs', 'quads'])
    expect(w.get('quads')).toBe(1)
    expect(w.get('abs')).toBeCloseTo(0.4)
    expect(w.has('chest')).toBe(false)
    const v = muscleWeights(['quads'], [], { quads: 0.3, chest: 2 })
    expect(v.get('quads')).toBe(0.3)
    expect(v.get('chest')).toBe(1)
  })

  it('MuscleMap shades worked muscles by weight and shows a heart for cardio', () => {
    const w = mount(MuscleMap, { props: { main: ['glutes'], helps: ['hamstrings', 'cardio'] } })
    const weight = (m: string) => w.findAll(`[data-muscle="${m}"]`).map((g) => g.attributes('data-weight'))
    expect(weight('glutes')).toEqual(['1'])
    expect(weight('hamstrings')).toEqual(['0.4'])
    expect(weight('chest')).toEqual(['0'])
    expect(w.find('[data-muscle="cardio"]').exists()).toBe(true)
    expect(mount(MuscleMap, { props: { main: ['chest'], helps: [] } }).find('[data-muscle="cardio"]').exists()).toBe(false)
  })
})
