import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import LineChart from './LineChart.vue'
import { formatClock } from '@/lib/session'

const day = 86400
const chart = (values: number[], props = {}) =>
  mount(LineChart, { props: { points: values.map((value, i) => ({ t: (i + 1) * day, value, label: '' })), unit: 's', title: 'Longest hold', ...props } })
const texts = (w: ReturnType<typeof chart>) => w.findAll('svg text').map((t) => t.text())

describe('LineChart', () => {
  it('a hold that never changed: ticks 5 s apart (each reads once), the peak as a clock without a unit', () => {
    const t = texts(chart([45, 45], { format: formatClock, minStep: 5, unitless: true }))
    expect(t.slice(0, 3)).toEqual(['0:40', '0:45', '0:50'])
    expect(t.at(-1)).toBe('0:45')
  })

  it('reps: whole ticks, the peak with its unit', () => {
    const t = texts(chart([10, 11], { unit: 'reps', minStep: 1 }))
    expect(t.slice(0, 2)).toEqual(['10', '11'])
    expect(t.at(-1)).toBe('11 reps')
  })
})
