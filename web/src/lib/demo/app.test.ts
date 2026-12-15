/**
 * The whole app in demo mode: every screen, a session from start to finish, the look, leaving. Any
 * network request fails the test (fetch, beacons, XHR, sockets): the demo never leaves the browser.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { DEMO_KEY, DEMO_STATE_KEY } from '../demo'
import { ACTIVE_KEY } from '../session'
import { ACCENT_KEY, THEME_KEY } from '../theme'

const network: string[] = []
const refuse = (what: string) => (...args: unknown[]) => {
  network.push(`${what} ${String(args[0])}`)
  throw new Error(`network request in the demo: ${what} ${String(args[0])}`)
}

let wrapper: VueWrapper | undefined
beforeEach(() => {
  network.length = 0
  sessionStorage.clear()
  localStorage.clear()
  sessionStorage.setItem(DEMO_KEY, '1')
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn(refuse('fetch')))
  vi.stubGlobal('XMLHttpRequest', vi.fn(refuse('XMLHttpRequest')))
  vi.stubGlobal('WebSocket', vi.fn(refuse('WebSocket')))
  vi.stubGlobal('EventSource', vi.fn(refuse('EventSource')))
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: vi.fn(refuse('sendBeacon')) })
  window.history.replaceState({}, '', '/')
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
  expect(network).toEqual([])
})

async function boot() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const { router } = await import('@/router')
  const { default: App } = await import('@/App.vue')
  wrapper = mount(App, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await router.push('/')
  await settle()
  return { router, pinia }
}
async function settle() {
  for (let i = 0; i < 5; i++) {
    await flushPromises()
    await vi.dynamicImportSettled()
    await nextTick()
  }
}

describe('demo mode, end to end', () => {
  it('every screen loads from the demo, with its history; no request leaves the browser', async () => {
    const { router } = await boot()
    expect(router.currentRoute.value.path).toBe('/')
    expect(document.body.textContent).toContain('Demo')
    expect(document.querySelector('[data-testid="demo-badge"]')?.textContent).toBe('Demo')
    for (const path of ['/workouts', '/workouts/a', '/exercises', '/exercises/goblet-squat', '/history']) {
      await router.push(path)
      await settle()
      expect(router.currentRoute.value.path).toBe(path)
    }
    expect(document.body.textContent).toMatch(/Upper body|Legs|Pull/)
    // no password page in the demo
    await router.push('/password')
    await settle()
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('a session from start to finish: saved, the rotation moves on, it survives a reload', async () => {
    await boot()
    const { useLibrary } = await import('@/stores/library')
    const { useTraining } = await import('@/stores/training')
    const lib = useLibrary()
    const training = useTraining()
    await training.loadLogs()
    const before = training.logs.length
    const due = lib.nextWorkout!
    const pointer = lib.rotation.pointer
    training.start(due.id)
    for (const s of training.steps) training.logSet(s.target.durationSec !== undefined ? { round: s.round, durationSec: s.target.durationSec } : { round: s.round, reps: 10, difficulty: 3 })
    const saved = await training.finish()
    expect(saved?.workoutId).toBe(due.id)
    expect(training.logs).toHaveLength(before + 1)
    expect(lib.rotation.pointer).toBe((pointer + 1) % lib.rotation.order.length)

    // a reload: the in-memory demo is gone (the instance lib/api loaded); it carries on from sessionStorage
    ;(await import('./server')).resetDemoServer()
    const { api } = await import('@/lib/api')
    const logs = await api.get<{ id: string }[]>('/logs?limit=200')
    expect(logs[0]!.id).toBe(saved!.id)
  })

  it('the look is kept in the demo, rest alerts stay off and never touch this device', async () => {
    await boot()
    const theme = await import('@/lib/theme')
    await theme.linkAccount()
    theme.useTheme().setMode('dark')
    await settle()
    const { api } = await import('@/lib/api')
    expect(await api.get('/preferences')).toMatchObject({ theme: 'dark' })
    const alerts = await import('@/lib/rest-alerts')
    expect(await alerts.alertStatus()).toBe('unavailable')
    expect(await alerts.enableAlerts('demo')).toBe('unavailable')
    await alerts.refreshSubscription('demo')
    await alerts.forgetDevice()
  })

  it("a real account's unfinished workout is never touched by the demo", async () => {
    const real = JSON.stringify({ workoutId: 'a', startedAt: 1, index: 2, done: {}, restUntil: null, restTotal: 0, user: 'alice' })
    localStorage.setItem(ACTIVE_KEY, real)
    await boot()
    const { useTraining } = await import('@/stores/training')
    const training = useTraining()
    expect(training.active).toBeNull()
    training.start('b')
    await settle()
    expect(JSON.parse(sessionStorage.getItem(ACTIVE_KEY)!).workoutId).toBe('b') // the demo's, in this tab
    expect(localStorage.getItem(ACTIVE_KEY)).toBe(real)
    vi.stubGlobal('location', { ...window.location, replace: vi.fn() })
    const { useAuth } = await import('@/stores/auth')
    await useAuth().logout()
    expect(localStorage.getItem(ACTIVE_KEY)).toBe(real)
    expect(sessionStorage.getItem(ACTIVE_KEY)).toBeNull()
  })

  it("leaving puts the device's look back; leaving works even if the demo's backend can't load", async () => {
    localStorage.setItem(THEME_KEY, 'light')
    localStorage.removeItem(ACCENT_KEY)
    sessionStorage.clear()
    vi.stubGlobal('location', { ...window.location, replace: vi.fn() })
    ;(await import('../demo')).startDemo()
    localStorage.setItem(THEME_KEY, 'dark') // changed in the demo
    localStorage.setItem(ACCENT_KEY, 'jade')
    vi.doMock('./server', () => {
      throw new Error('chunk failed to load')
    })
    const { useAuth } = await import('@/stores/auth')
    await useAuth().logout()
    vi.doUnmock('./server')
    expect(sessionStorage.getItem(DEMO_KEY)).toBeNull()
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    expect(localStorage.getItem(ACCENT_KEY)).toBeNull()
  })

  it('leaving the demo wipes it and goes back to sign-in', async () => {
    await boot()
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    const { useAuth } = await import('@/stores/auth')
    await useAuth().logout()
    expect(replace).toHaveBeenCalledWith('/login')
    expect(sessionStorage.getItem(DEMO_KEY)).toBeNull()
    expect(sessionStorage.getItem(DEMO_STATE_KEY)).toBeNull()
    const { isDemo } = await import('../demo')
    expect(isDemo()).toBe(false)
  })
})
