import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import AdminView from './AdminView.vue'
import { useAuth } from '@/stores/auth'
import { mockFetch } from '@/__tests__/helpers'
import type { Account } from '@/lib/admin'

const Stub = defineComponent({ render: () => null })
const acct = (username: string, over: Partial<Account> = {}): Account => ({
  username, admin: false, builtin: false, disabled: false, mustChangePassword: false, createdAt: 0, lastLoginAt: null, ...over,
})
const ADMIN = acct('admin', { admin: true, builtin: true, lastLoginAt: Date.now() / 1000 })
const SAM = acct('sam')
let wrapper: VueWrapper | undefined

async function mountAdmin(...responses: Parameters<typeof mockFetch>) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuth().me = { username: 'admin', mustChangePassword: false, admin: true }
  const calls = mockFetch(...responses)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Stub }, { path: '/admin', component: AdminView }] })
  await router.push('/admin')
  wrapper = mount(AdminView, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, calls }
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!
const buttonIn = (root: ParentNode, text: string) => {
  const b = [...root.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent?.trim().startsWith(text) || x.getAttribute('aria-label') === text)
  if (!b) throw new Error(`no button "${text}"`)
  return b
}
const body = (c: { init: RequestInit }) => JSON.parse(String(c.init.body))
/** Mutating requests hash their body with crypto.subtle (off the main thread): wait for `n` calls, then settle. */
async function untilCalls(calls: unknown[], n: number) {
  await vi.waitFor(() => expect(calls).toHaveLength(n))
  await flushPromises()
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

describe('AdminView', () => {
  it('lists the accounts with what sets them apart', async () => {
    const { wrapper } = await mountAdmin({ status: 200, body: [ADMIN, acct('sam', { disabled: true, mustChangePassword: true })] })
    const rows = wrapper.findAll('[data-user]')
    expect(rows.map((r) => r.attributes('data-user'))).toEqual(['admin', 'sam'])
    expect(rows[0]!.text()).toContain('You')
    expect(rows[0]!.text()).toContain('Admin')
    expect(rows[0]!.text()).toContain('Signed in today')
    expect(rows[1]!.text()).toContain('Disabled')
    expect(rows[1]!.text()).toContain('Never signed in')
    expect(rows[1]!.text()).not.toContain('password reset') // implied until the first sign-in
  })

  it('creates an account and shows its password once', async () => {
    const { wrapper, calls } = await mountAdmin({ status: 200, body: [ADMIN] }, { status: 201, body: { user: acct('sam.b'), password: 'Generated-Password-24chr' } })
    await wrapper.get('button[aria-label="Add user"]').trigger('click')
    await flushPromises()
    const input = dialog().querySelector('input')!
    input.value = 'x y'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(dialog().textContent).toContain('only')
    expect(buttonIn(dialog(), 'Create account').disabled).toBe(true)
    input.value = 'Sam.B'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    buttonIn(dialog(), 'Create account').click()
    await untilCalls(calls, 2)
    expect(calls[1]!.url).toBe('/api/admin/users')
    expect(body(calls[1]!)).toEqual({ username: 'Sam.B', admin: false })
    expect(dialog().querySelector('[data-password]')!.textContent).toBe('Generated-Password-24chr')
    expect(dialog().textContent).toContain("won't be shown again")
    expect(wrapper.findAll('[data-user]').map((r) => r.attributes('data-user'))).toEqual(['admin', 'sam.b'])
  })

  it('resets a password, toggles the admin role and sign-in', async () => {
    const { wrapper, calls } = await mountAdmin(
      { status: 200, body: [ADMIN, SAM] },
      { status: 200, body: { user: acct('sam', { mustChangePassword: true }), password: 'New-One-Time-Password-24' } },
      { status: 200, body: acct('sam', { admin: true, mustChangePassword: true }) },
      { status: 200, body: acct('sam', { admin: true, disabled: true, mustChangePassword: true }) },
    )
    await wrapper.get('[data-user="sam"]').trigger('click')
    await flushPromises()
    buttonIn(dialog(), 'Reset password').click()
    await untilCalls(calls, 2)
    expect(calls[1]!.url).toBe('/api/admin/users/sam/password')
    expect(dialog().querySelector('[data-password]')!.textContent).toBe('New-One-Time-Password-24')
    buttonIn(dialog(), 'Done').click()
    await flushPromises()

    const [adminSwitch, signInSwitch] = [...dialog().querySelectorAll<HTMLButtonElement>('[role="switch"]')]
    expect(adminSwitch!.getAttribute('aria-checked')).toBe('false')
    adminSwitch!.click()
    await untilCalls(calls, 3)
    expect(calls[2]!.init.method).toBe('PATCH')
    expect(body(calls[2]!)).toEqual({ admin: true })
    signInSwitch!.click()
    await untilCalls(calls, 4)
    expect(body(calls[3]!)).toEqual({ disabled: true })
    expect(wrapper.get('[data-user="sam"]').text()).toContain('Disabled')
  })

  it('deletes only after a confirmation', async () => {
    const { wrapper, calls } = await mountAdmin({ status: 200, body: [ADMIN, SAM] }, { status: 204 })
    await wrapper.get('[data-user="sam"]').trigger('click')
    await flushPromises()
    buttonIn(dialog(), 'Delete user').click()
    await flushPromises()
    expect(calls).toHaveLength(1)
    expect(dialog().textContent).toContain("can't be undone")
    buttonIn(dialog(), 'Delete').click()
    await untilCalls(calls, 2)
    expect(calls[1]!.init.method).toBe('DELETE')
    expect(calls[1]!.url).toBe('/api/admin/users/sam')
    expect(wrapper.findAll('[data-user]').map((r) => r.attributes('data-user'))).toEqual(['admin'])
  })

  it('the built-in admin cannot be deleted or demoted', async () => {
    const { wrapper } = await mountAdmin({ status: 200, body: [ADMIN] })
    await wrapper.get('[data-user="admin"]').trigger('click')
    await flushPromises()
    expect(buttonIn(dialog(), 'Delete user').disabled).toBe(true)
    expect(dialog().textContent).toContain("The built-in admin can't be deleted.")
    expect(dialog().textContent).toContain('The built-in admin is always an admin.')
  })

  it('shows what the API refused', async () => {
    const { wrapper, calls } = await mountAdmin({ status: 200, body: [ADMIN] }, { status: 400, body: { error: 'bad_request', message: 'sam already exists', reason: 'username_taken', vars: { username: 'sam' } } })
    await wrapper.get('button[aria-label="Add user"]').trigger('click')
    await flushPromises()
    const input = dialog().querySelector('input')!
    input.value = 'sam'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    buttonIn(dialog(), 'Create account').click()
    await untilCalls(calls, 2)
    await vi.waitFor(() => expect(dialog().querySelector('[role="alert"]')).not.toBeNull())
    expect(dialog().querySelector('[role="alert"]')!.textContent).toBe('sam already exists.')
  })
})
