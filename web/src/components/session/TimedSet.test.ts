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

  it('per side: the second side waits for Start, then runs its own lead and hold', async () => {
    vi.useFakeTimers()
    const w = mount(TimedSet, { props: { durationSec: 20, perSide: true } })
    const vm = w.vm as unknown as { started: boolean; running: boolean; elapsed: () => number }
    const button = (re: RegExp) => w.findAll('button').find((b) => re.test(b.attributes('aria-label') ?? ''))
    await button(/start timer/i)!.trigger('click')
    await vi.advanceTimersByTimeAsync(3000 + 20_000 + 10_000) // the lead, the first side, then 10 s more
    expect(vm.running).toBe(false)
    expect(vm.started).toBe(true)
    expect(vm.elapsed()).toBe(20)
    expect(w.text()).toContain('Right side')
    expect(w.text()).toContain('Switch sides')
    expect(w.emitted('done')).toBeUndefined()
    await button(/start right side/i)!.trigger('click')
    await vi.advanceTimersByTimeAsync(3000 + 20_000 + 100)
    expect(w.emitted('done')).toEqual([[20]])
    expect(w.text()).not.toContain('Switch sides')
    vi.useRealTimers()
  })

  it('one button starts and pauses: keyboard focus stays on it through start, pause, the end and Reset', async () => {
    vi.useFakeTimers()
    try {
      const w = mount(TimedSet, { props: { durationSec: 5, perSide: false }, attachTo: document.body })
      const toggle = () => w.find<HTMLButtonElement>('[data-timer-toggle]')
      const resetButton = () => w.find<HTMLButtonElement>('[aria-label="Reset timer"]')
      expect(resetButton().attributes('aria-disabled')).toBe('true')
      toggle().element.focus()
      await toggle().trigger('click')
      expect(toggle().attributes('aria-label')).toBe('Pause timer')
      expect(document.activeElement).toBe(toggle().element)
      await toggle().trigger('click')
      expect(toggle().attributes('aria-label')).toBe('Resume timer')
      expect(document.activeElement).toBe(toggle().element)
      await toggle().trigger('click')
      await vi.advanceTimersByTimeAsync(3000 + 5000 + 100)
      // the hold is over: the button rests (aria-disabled, still focused) and a press does nothing
      expect(w.emitted('done')).toEqual([[5]])
      expect(toggle().attributes('aria-disabled')).toBe('true')
      expect(toggle().attributes('disabled')).toBeUndefined()
      expect(document.activeElement).toBe(toggle().element)
      await toggle().trigger('click')
      expect((w.vm as unknown as { running: boolean }).running).toBe(false)
      // Reset, then Reset again (nothing left to reset): focus stays on it
      resetButton().element.focus()
      await resetButton().trigger('click')
      expect(resetButton().attributes('aria-disabled')).toBe('true')
      expect(document.activeElement).toBe(resetButton().element)
      expect(toggle().attributes('aria-label')).toBe('Start timer')
      w.unmount()
    } finally {
      vi.useRealTimers()
    }
  })
})
