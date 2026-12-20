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
  it('a click with no press before it steps (a screen reader); the click ending a press does not step again', async () => {
    const reps = ref(5)
    const w = mount(defineComponent(() => () => h(Stepper, { label: 'Reps', modelValue: reps.value, 'onUpdate:modelValue': (v: number) => (reps.value = v) })))
    await w.find('[aria-label="Increase Reps"]').trigger('click')
    expect(reps.value).toBe(6)
    const minus = w.find('[aria-label="Decrease Reps"]')
    await minus.trigger('pointerdown')
    await minus.trigger('pointerup')
    await minus.trigger('click')
    expect(reps.value).toBe(5)
  })
  it('at an end the button stays focusable (aria-disabled), keeps focus, and a press only says it is the end', async () => {
    const reps = ref(1)
    const w = mount(defineComponent(() => () => h(Stepper, { label: 'Reps', min: 0, max: 2, modelValue: reps.value, 'onUpdate:modelValue': (v: number) => (reps.value = v) })), { attachTo: document.body })
    const minus = w.find<HTMLButtonElement>('[aria-label="Decrease Reps"]')
    minus.element.focus()
    await minus.trigger('keydown', { key: 'Enter' })
    expect(reps.value).toBe(0)
    expect(minus.attributes('aria-disabled')).toBe('true')
    expect(minus.attributes('disabled')).toBeUndefined()
    expect(document.activeElement).toBe(minus.element)
    vi.mocked(feel.edge).mockClear()
    await minus.trigger('keydown', { key: 'Enter' })
    expect(reps.value).toBe(0)
    expect(feel.edge).toHaveBeenCalledOnce()
    expect(w.find('[aria-label="Increase Reps"]').attributes('aria-disabled')).toBeUndefined()
    w.unmount()
  })
})
