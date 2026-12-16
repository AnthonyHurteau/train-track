import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import Stepper from './Stepper.vue'
import { feel } from '@/lib/haptics'

vi.mock('@/lib/haptics', () => ({ feel: { step: vi.fn(), edge: vi.fn() } }))

describe('Stepper', () => {
  it('steps with a light tap each, holds to repeat, and says the end with a double tap', async () => {
    vi.useFakeTimers()
    const reps = ref(8)
    const w = mount(defineComponent(() => () => h(Stepper, { label: 'Reps', max: 10, modelValue: reps.value, 'onUpdate:modelValue': (v: number) => (reps.value = v) })))
    const plus = w.find('[aria-label="Increase Reps"]')
    await plus.trigger('pointerdown')
    await nextTick()
    expect(w.find('output').text()).toBe('9')
    expect(feel.step).toHaveBeenCalledTimes(1)
    // held: repeats to the end, then stops with one double tap
    await vi.advanceTimersByTimeAsync(2000)
    expect(w.find('output').text()).toBe('10')
    expect(feel.step).toHaveBeenCalledTimes(2)
    expect(feel.edge).toHaveBeenCalledTimes(1)
    await plus.trigger('pointerup')
    vi.useRealTimers()
  })
})
