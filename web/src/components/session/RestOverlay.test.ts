import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import RestOverlay from './RestOverlay.vue'
import { cue } from '@/lib/haptics'

const mountRest = (leftMs: number) =>
  mount(RestOverlay, { props: { until: Date.now() + leftMs, total: 60, next: [] }, attachTo: document.body })

describe('RestOverlay', () => {
  it('at zero says "Go" with its haptic, then ends a moment later (not at once)', async () => {
    const go = vi.spyOn(cue, 'go')
    // already over when it opens (back in the app after the rest ran out): it still ends
    const w = mountRest(-1000)
    await flushPromises()
    expect(go).toHaveBeenCalledOnce()
    expect(w.find('[data-go]').text()).toBe('Go')
    expect(w.emitted('end')).toBeUndefined()
    // ±15 s and skip do nothing once it's going
    await w.find('[aria-label="Skip the rest"]').trigger('click')
    await w.findAll('button').find((b) => b.text() === '+15 s')!.trigger('click')
    await vi.waitFor(() => expect(w.emitted('end')).toHaveLength(1), { timeout: 2000 })
    expect([w.emitted('skip'), w.emitted('add')]).toEqual([undefined, undefined])
    w.unmount()
    go.mockRestore()
  })

  it('skipped: a light tap and `skip`, once; ±15 s taps lighter', async () => {
    const skip = vi.spyOn(cue, 'skip')
    const nudge = vi.spyOn(cue, 'nudge')
    const w = mountRest(30_000)
    await w.findAll('button').find((b) => b.text() === '−15 s')!.trigger('click')
    expect(w.emitted('add')).toEqual([[-15]])
    expect(nudge).toHaveBeenCalledOnce()
    await w.find('[aria-label="Skip the rest"]').trigger('click')
    await w.find('[aria-label="Skip the rest"]').trigger('click')
    await flushPromises()
    expect(w.emitted('skip')).toHaveLength(1)
    expect(skip).toHaveBeenCalledOnce()
    expect(w.find('[data-go]').exists()).toBe(false)
    w.unmount()
    skip.mockRestore()
    nudge.mockRestore()
  })
})
