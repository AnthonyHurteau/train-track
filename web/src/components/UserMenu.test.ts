import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent, nextTick } from 'vue'
import UserMenu from './UserMenu.vue'
import { useAuth } from '@/stores/auth'
import { useTraining } from '@/stores/training'
import { useTheme } from '@/lib/theme'
import { locale } from '@/lib/i18n'
import { mockFetch } from '@/__tests__/helpers'

const Stub = defineComponent({ render: () => null })
let wrapper: VueWrapper | undefined

beforeEach(() => {
  localStorage.clear()
  useTheme().setMode('system')
  useTheme().setAccent('ember')
})
afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

async function mountMenu(admin = false) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuth().me = { username: 'sam', mustChangePassword: false, admin }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/', '/login', '/password', '/admin'].map((path) => ({ path, component: Stub })),
  })
  await router.push('/')
  wrapper = mount(UserMenu, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await wrapper.get('button[aria-label="Settings"]').trigger('click')
  await flushPromises()
  return { router, dialog: () => document.querySelector<HTMLElement>('[role="dialog"]') }
}

const click = async (el: Element | null | undefined) => {
  ;(el as HTMLElement).click()
  await flushPromises()
}
const buttonWith = (root: ParentNode, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text))

describe('UserMenu', () => {
  it('the avatar opens the settings sheet with the user', async () => {
    const { dialog } = await mountMenu()
    expect(wrapper!.text()).toBe('S')
    expect(dialog()?.textContent).toContain('Settings')
    expect(dialog()?.textContent).toContain('sam')
  })

  it('picks the theme mode', async () => {
    const { dialog } = await mountMenu()
    await click(dialog()!.querySelector('[role="radio"][aria-checked="false"]:not([data-accent])')) // Light
    expect(useTheme().mode.value).toBe('light')
    await click(buttonWith(dialog()!, 'Dark'))
    expect([useTheme().mode.value, document.documentElement.classList.contains('dark')]).toEqual(['dark', true])
    expect(buttonWith(dialog()!, 'Dark')!.getAttribute('aria-checked')).toBe('true')
  })

  it('picks the language: each named in itself, the menu changes at once', async () => {
    const { dialog } = await mountMenu()
    const fr = buttonWith(dialog()!, 'Français')!
    expect([fr.getAttribute('lang'), fr.getAttribute('aria-checked')]).toEqual(['fr', 'false'])
    expect(buttonWith(dialog()!, 'English')!.getAttribute('aria-checked')).toBe('true')
    await click(fr)
    expect(locale.value).toBe('fr')
    expect(dialog()!.querySelector('#menu-language')!.textContent).toBe('Langue')
    expect(localStorage.getItem('tt-lang')).toBe('fr')
  })

  it('picks the accent; each swatch previews its own palette', async () => {
    const { dialog } = await mountMenu()
    const swatches = [...dialog()!.querySelectorAll<HTMLElement>('[role="radio"][data-accent]')]
    expect(swatches.map((s) => s.dataset.accent)).toEqual(['ember', 'ocean', 'jade', 'iris', 'berry'])
    expect(swatches[0]!.getAttribute('aria-checked')).toBe('true')
    await click(swatches[3]!)
    expect([useTheme().accent.value, document.documentElement.dataset.accent, localStorage.getItem('tt-accent')]).toEqual(['iris', 'iris', 'iris'])
    expect(swatches[3]!.getAttribute('aria-checked')).toBe('true')
    expect(swatches[0]!.getAttribute('aria-checked')).toBe('false')
  })

  it('shows the equipment summary and hands over to the plates editor', async () => {
    const { dialog } = await mountMenu()
    expect(dialog()!.textContent).toContain('Plates and fixed dumbbells you own')
    useTraining().inventory = { handleKg: 2, collarsKg: 0.5, dumbbells: 2, plates: [{ kg: 5, count: 4 }, { kg: 2.5, count: 4 }] }
    await nextTick()
    expect(dialog()!.textContent).toContain('Handle 2 kg · 8 plates')

    vi.useFakeTimers()
    mockFetch()
    buttonWith(dialog()!, 'Equipment')!.click()
    await nextTick()
    vi.advanceTimersByTime(300)
    vi.useRealTimers()
    await flushPromises()
    const titles = [...document.querySelectorAll('[role="dialog"] h2')].map((h) => h.textContent)
    expect(titles).toEqual(['Equipment'])
    // the editor opens on a copy of the store's inventory (once failed: structuredClone of a reactive proxy)
    const sheet = document.querySelector('[role="dialog"]')!
    expect(sheet.textContent).not.toContain('Could not load')
    expect(sheet.querySelector<HTMLInputElement>('input[type="number"]')?.value).toBe('2')
  })

  it('change password and sign out', async () => {
    let { router, dialog } = await mountMenu()
    vi.useFakeTimers()
    buttonWith(dialog()!, 'Change password')!.click()
    vi.advanceTimersByTime(300)
    vi.useRealTimers()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/password')

    wrapper!.unmount()
    document.body.innerHTML = ''
    ;({ router, dialog } = await mountMenu())
    const calls = mockFetch({ status: 204 })
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    await click(buttonWith(dialog()!, 'Sign out'))
    // the request hashes its body first (crypto.subtle), so one flush isn't always enough
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/login')) // a full load: nothing of this account stays in memory
    expect(calls[0]!.url).toContain('/auth/logout')
    expect(useAuth().me).toBeNull()
    void router
  })

  it('asks before signing out over a workout in progress; cancelling keeps it', async () => {
    const { dialog } = await mountMenu()
    useTraining().active = { workoutId: 'a', startedAt: 1, index: 0, done: {}, restUntil: null, restTotal: 0 }
    const calls = mockFetch({ status: 204 })
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    const ask = vi.fn(() => false)
    vi.stubGlobal('confirm', ask)
    await click(buttonWith(dialog()!, 'Sign out'))
    expect(ask).toHaveBeenCalledWith('You have a workout in progress: signing out discards it.')
    expect([calls.length, replace.mock.calls.length, useAuth().me?.username]).toEqual([0, 0, 'sam'])
    expect(useTraining().active?.workoutId).toBe('a')

    ask.mockReturnValue(true)
    await click(buttonWith(dialog()!, 'Sign out'))
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/login'))
    expect(calls.some((c) => c.url.includes('/auth/logout'))).toBe(true)
  })

  it('shows Users to admins only, and opens it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const plain = await mountMenu()
    expect(plain.dialog()!.textContent).not.toContain('Users')
    wrapper!.unmount()
    document.body.innerHTML = ''
    const { router, dialog } = await mountMenu(true)
    const users = [...dialog()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Users')!
    users.click()
    vi.advanceTimersByTime(300)
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/admin')
  })

  it('admins can try the demo from the menu; others don’t see it', async () => {
    const { dialog } = await mountMenu()
    expect(buttonWith(dialog()!, 'Try the demo')).toBeUndefined()
    wrapper!.unmount()
    document.body.innerHTML = ''
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    vi.useFakeTimers()
    const admin = await mountMenu(true)
    buttonWith(admin.dialog()!, 'Try the demo')!.click()
    await vi.runAllTimersAsync()
    expect(sessionStorage.getItem('tt.demo')).toBe('1')
    expect(replace).toHaveBeenCalledWith('/')
    sessionStorage.clear()
  })

  it('admins can also start the demo empty (no history); others don’t see it', async () => {
    const { dialog } = await mountMenu()
    expect(buttonWith(dialog()!, 'Try the demo, empty')).toBeUndefined()
    wrapper!.unmount()
    document.body.innerHTML = ''
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    vi.useFakeTimers()
    const admin = await mountMenu(true)
    buttonWith(admin.dialog()!, 'Try the demo, empty')!.click()
    await vi.runAllTimersAsync()
    expect(sessionStorage.getItem('tt.demo')).toBe('empty')
    expect(replace).toHaveBeenCalledWith('/')
    sessionStorage.clear()
  })
})
