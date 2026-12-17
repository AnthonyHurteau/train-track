import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { mockFetch } from '@/__tests__/helpers'
import LoginView from './LoginView.vue'

afterEach(() => vi.unstubAllGlobals())

describe('LoginView', () => {
  it('a wrong try keeps the same form (focus, keyboard) and puts the cursor back in the password', async () => {
    setActivePinia(createPinia())
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: LoginView }] })
    const w = mount(LoginView, { global: { plugins: [router] }, attachTo: document.body })
    const form = w.find('form').element
    const [user, pass] = w.findAll('input')
    await user!.setValue('admin')
    await pass!.setValue('wrong one')
    mockFetch({ status: 401, body: { error: 'unauthorized', message: 'unauthorized' } })
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(w.find('[role="alert"]').exists()).toBe(true))
    await flushPromises()
    expect(w.find('[role="alert"]').text()).toBe('Wrong username or password.')
    expect(w.find('form').element).toBe(form) // not remounted
    expect(document.activeElement).toBe(w.findAll('input')[1]!.element)
    expect((w.findAll('input')[1]!.element as HTMLInputElement).value).toBe('')
    w.unmount()
  })
})
