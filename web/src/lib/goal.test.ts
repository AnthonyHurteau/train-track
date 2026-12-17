import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockFetch } from '@/__tests__/helpers'
import { defaultGoal, flushGoal, forgetGoal, goalReadyToLeave, receivedGoal, setWeeklyGoal, weeklyGoal } from './goal'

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

  it('closing the page within the wait sends it in the same call, in a request that outlives the page', async () => {
    const calls = mockFetch({ status: 200, body: {} })
    const saved = setWeeklyGoal(5, 60_000)
    await vi.waitFor(() => expect(goalReadyToLeave()).toBe(true)) // its hash, made ahead
    window.dispatchEvent(new Event('pagehide'))
    expect(calls.map((c) => [c.init.method, c.url, c.init.body, c.init.keepalive])).toEqual([['PUT', '/api/preferences', JSON.stringify({ weeklyGoal: 5 }), true]])
    expect((calls[0]!.init.headers as Record<string, string>)['x-amz-content-sha256']).toMatch(/^[0-9a-f]{64}$/)
    await saved
    vi.unstubAllGlobals()
  })

  it('going to the background within the wait saves it at once', async () => {
    const calls = mockFetch({ status: 200, body: {} })
    const saved = setWeeklyGoal(6, 60_000)
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await saved
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    expect(calls.map((c) => [c.init.body, c.init.keepalive])).toEqual([[JSON.stringify({ weeklyGoal: 6 }), true]])
    vi.unstubAllGlobals()
  })

  it('a flush (sign-out) saves the waiting step once; nothing waiting, nothing sent', async () => {
    const calls = mockFetch({ status: 200, body: {} })
    const first = setWeeklyGoal(2, 60_000)
    void setWeeklyGoal(6, 60_000)
    await flushGoal()
    await first // every caller's promise settles with the save
    await flushGoal()
    expect(calls.map((c) => c.init.body)).toEqual([JSON.stringify({ weeklyGoal: 6 })])
    vi.unstubAllGlobals()
  })
})
