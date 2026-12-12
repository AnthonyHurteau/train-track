import { afterEach, describe, expect, it, vi } from 'vitest'
import { pageLeave, pageLeft } from './pageLeave'

describe('pageLeave', () => {
  afterEach(() => vi.useRealTimers())

  it('resolves when the outgoing page has left, not before', async () => {
    vi.useFakeTimers()
    let done = false
    const p = pageLeave().then(() => (done = true))
    await vi.advanceTimersByTimeAsync(100)
    expect(done).toBe(false)
    pageLeft()
    await p
    expect(done).toBe(true)
  })

  it('gives up after the timeout when no transition runs', async () => {
    vi.useFakeTimers()
    let done = false
    void pageLeave(400).then(() => (done = true))
    await vi.advanceTimersByTimeAsync(399)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
  })
})
