import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import TextField from './TextField.vue'

describe('TextField', () => {
  it('an error marks the field invalid and is tied to it (aria-describedby); none, neither', async () => {
    const w = mount(TextField, { props: { label: 'Name', modelValue: 'x' } })
    const input = () => w.find('input')
    expect(input().attributes('aria-invalid')).toBeUndefined()
    expect(input().attributes('aria-describedby')).toBeUndefined()
    await w.setProps({ error: 'Up to 40 characters' })
    expect(input().attributes('aria-invalid')).toBe('true')
    const id = input().attributes('aria-describedby')!
    expect(w.find(`[id="${id}"]`).text()).toBe('Up to 40 characters')
    w.unmount()
  })
})
