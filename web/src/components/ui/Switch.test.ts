import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import Switch from './Switch.vue'

vi.mock('@/lib/haptics', () => ({ feel: { select: vi.fn() } }))

describe('Switch', () => {
  it('disabled: a click or Space does nothing, but it stays focusable and says so', async () => {
    const onUpdate = vi.fn()
    const w = mount(Switch, { props: { label: 'Admin', modelValue: false, disabled: true, 'onUpdate:modelValue': onUpdate } })
    const sw = w.find('[role="switch"]')
    expect(sw.attributes('aria-disabled')).toBe('true')
    expect(sw.attributes('disabled')).toBeUndefined()
    await sw.trigger('click') // what Space/Enter on a button sends
    await w.find('label').trigger('click')
    expect(onUpdate).not.toHaveBeenCalled()
    await w.setProps({ disabled: false })
    await sw.trigger('click')
    expect(onUpdate).toHaveBeenCalledWith(true)
    expect(sw.attributes('aria-disabled')).toBeUndefined()
  })
})
