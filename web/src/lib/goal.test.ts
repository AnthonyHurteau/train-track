import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockFetch } from '@/__tests__/helpers'
import { defaultGoal, forgetGoal, receivedGoal, setWeeklyGoal, weeklyGoal } from './goal'

afterEach(() => forgetGoal())

describe('weekly goal', () => {
  it('reads only 1–7 from the account; the rotation stands in until set', () => {
    for (const g of [0, 8, 2.5, '4', null]) {
      receivedGoal(g)
      expect(weeklyGoal.value).toBeUndefined()
    }
    receivedGoal(5)
    expect(weeklyGoal.value).toBe(5)
    expect([defaultGoal(4), defaultGoal(0), defaultGoal(9)]).toEqual([4, 3, 7])
  })

  it('a stepper held through several values saves once, the last, on its own', async () => {
    const calls = mockFetch({ status: 200, body: {} })
    void setWeeklyGoal(3, 10)
    await setWeeklyGoal(4, 10)
    expect(weeklyGoal.value).toBe(4)
    expect(calls.map((c) => [c.init.method, c.url, c.init.body])).toEqual([['PUT', '/api/preferences', JSON.stringify({ weeklyGoal: 4 })]])
    vi.unstubAllGlobals()
  })
})
