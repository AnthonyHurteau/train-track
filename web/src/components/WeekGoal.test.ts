import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import WeekGoal from './WeekGoal.vue'
import type { SessionLog } from '@/lib/types'

const on = (d: number): SessionLog => ({ id: String(d), workoutId: 'a', workoutKey: 'A', workoutName: 'A', startedAt: new Date(2026, 11, d, 18).getTime() / 1000, endedAt: 0, entries: [] })
const now = new Date(2026, 11, 10, 12) // Thursday

describe('WeekGoal', () => {
  it('counts the days trained this week against the goal, today marked', () => {
    const w = mount(WeekGoal, { props: { logs: [on(7), on(9)], goal: 4, now } })
    expect(w.text()).toContain('2')
    expect(w.text()).toContain('of 4 days')
    expect(w.text()).toContain('2 more days to go')
    const days = w.findAll('li').map((l) => l.attributes('aria-label'))
    expect(days).toEqual(['Monday, trained', 'Tuesday', 'Wednesday, trained', 'Thursday, today', 'Friday', 'Saturday', 'Sunday'])
    expect(w.find('ol').attributes('aria-label')).toBe('2 of 4 days this week. 2 more days to go.')
  })

  it('says the goal is met, and past it', () => {
    expect(mount(WeekGoal, { props: { logs: [on(7), on(9), on(10)], goal: 3, now } }).text()).toContain('Goal met')
    expect(mount(WeekGoal, { props: { logs: [on(7), on(8), on(9)], goal: 2, now } }).text()).toContain('3 days, past your goal of 2')
  })
})
