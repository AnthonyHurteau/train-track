import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import TimedSet from './TimedSet.vue'

vi.mock('@/lib/haptics', () => ({ cue: { tick: vi.fn(), done: vi.fn() }, unlockAudio: vi.fn() }))

describe('TimedSet', () => {
  it('paused partway, it counts as started: the time held is what gets logged', async () => {
    vi.useFakeTimers()
    const w = mount(TimedSet, { props: { durationSec: 60, perSide: false } })
    const vm = w.vm as unknown as { started: boolean; running: boolean; elapsed: () => number }
    expect(vm.started).toBe(false)
    const buttons = () => w.findAll('button')
    await buttons().find((b) => /start/i.test(b.attributes('aria-label') ?? b.text()))!.trigger('click')
    await vi.advanceTimersByTimeAsync(3000 + 35_000) // the 3 s lead, then 35 s held
    await buttons().find((b) => /pause/i.test(b.attributes('aria-label') ?? b.text()))!.trigger('click')
    expect([vm.running, vm.started]).toEqual([false, true])
    expect(vm.elapsed()).toBeGreaterThanOrEqual(34)
    expect(vm.elapsed()).toBeLessThanOrEqual(36)
    vi.useRealTimers()
  })
})
