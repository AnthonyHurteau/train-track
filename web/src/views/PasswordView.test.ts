import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import PasswordView from './PasswordView.vue'

describe('PasswordView', () => {
  it("doesn't save until the new password is typed twice, the same", async () => {
    setActivePinia(createPinia())
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: PasswordView }] })
    const w = mount(PasswordView, { global: { plugins: [router] } })
    const inputs = w.findAll('input')
    const save = () => w.find('button[type="submit"]')
    await inputs[0]!.setValue('old password here')
    await inputs[1]!.setValue('a new long password')
    // confirm left empty: a typo in the new one would be saved unseen
    expect(save().attributes('disabled')).toBeDefined()
    await inputs[2]!.setValue('a new long passwrod')
    expect(save().attributes('disabled')).toBeDefined()
    await inputs[2]!.setValue('a new long password')
    expect(save().attributes('disabled')).toBeUndefined()
  })
})
