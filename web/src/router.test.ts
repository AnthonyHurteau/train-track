import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { mockFetch } from '@/__tests__/helpers'

const Stub = defineComponent({ render: () => null })
vi.mock('@/views/LoginView.vue', () => ({ default: Stub }))
vi.mock('@/views/PasswordView.vue', () => ({ default: Stub }))
vi.mock('@/views/HomeView.vue', () => ({ default: Stub }))
vi.mock('@/views/WorkoutsView.vue', () => ({ default: Stub }))
vi.mock('@/views/WorkoutView.vue', () => ({ default: Stub }))
vi.mock('@/views/ExercisesView.vue', () => ({ default: Stub }))
vi.mock('@/views/ExerciseView.vue', () => ({ default: Stub }))
vi.mock('@/layouts/AppShell.vue', () => ({ default: Stub }))
vi.mock('@/views/AdminView.vue', () => ({ default: Stub }))

/** A fresh router + store per test; the first navigation triggers the auth check. */
async function setup(me: { status: number; body?: unknown }) {
  vi.resetModules()
  setActivePinia(createPinia())
  const calls = mockFetch(me)
  window.history.replaceState({}, '', '/')
  const { router } = await import('./router')
  return { router, calls }
}

const SIGNED_IN = { status: 200, body: { username: 'admin', mustChangePassword: false } }
const MUST_CHANGE = { status: 200, body: { username: 'admin', mustChangePassword: true } }
const SIGNED_OUT = { status: 401, body: { error: 'unauthorized' } }

describe('router guards', () => {
  beforeEach(() => vi.clearAllMocks())

  it('the Users screen is for admins only', async () => {
    const { router } = await setup(SIGNED_IN)
    await router.push('/admin')
    expect(router.currentRoute.value.path).toBe('/')
    const admin = await setup({ status: 200, body: { username: 'admin', mustChangePassword: false, admin: true } })
    await admin.router.push('/admin')
    expect(admin.router.currentRoute.value.path).toBe('/admin')
  })

  it('signed out: protected pages redirect to login with next', async () => {
    const { router } = await setup(SIGNED_OUT)
    await router.push('/password')
    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query).toEqual({ next: '/password' })
  })

  it('signed out: home redirects to login without next', async () => {
    const { router } = await setup(SIGNED_OUT)
    await router.push('/')
    expect(router.currentRoute.value.fullPath).toBe('/login')
  })

  it('signed out: login page is reachable', async () => {
    const { router } = await setup(SIGNED_OUT)
    await router.push('/login')
    expect(router.currentRoute.value.path).toBe('/login')
  })

  it('signed in: login page bounces home', async () => {
    const { router } = await setup(SIGNED_IN)
    await router.push('/login')
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('must change password: everything goes to /password', async () => {
    const { router } = await setup(MUST_CHANGE)
    await router.push('/')
    expect(router.currentRoute.value.path).toBe('/password')
    await router.push('/password')
    expect(router.currentRoute.value.path).toBe('/password')
  })

  it('signed in: library pages resolve, with tabs hidden on detail pages', async () => {
    const { router } = await setup(SIGNED_IN)
    await router.push('/workouts/a')
    expect(router.currentRoute.value.params).toEqual({ id: 'a' })
    expect(router.currentRoute.value.meta.hideTabs).toBe(true)
    await router.push('/exercises')
    expect(router.currentRoute.value.path).toBe('/exercises')
    expect(router.currentRoute.value.meta.hideTabs).toBeUndefined()
  })

  it('signed out: deep links remember where to go', async () => {
    const { router } = await setup(SIGNED_OUT)
    await router.push('/workouts/b')
    expect(router.currentRoute.value.query).toEqual({ next: '/workouts/b' })
  })

  it('unknown paths redirect home', async () => {
    const { router } = await setup(SIGNED_IN)
    await router.push('/does/not/exist')
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('checks the session once, not on every navigation', async () => {
    const { router, calls } = await setup(SIGNED_IN)
    await router.push('/')
    await router.push('/password')
    await router.push('/')
    expect(calls.filter((c) => c.url === '/api/auth/me')).toHaveLength(1)
  })

  it('a failure during the check (offline, 5xx): signed out if nobody was seen here, else carries on as them', async () => {
    localStorage.removeItem('tt-me')
    const { router } = await setup({ status: 500 })
    await router.push('/')
    expect(router.currentRoute.value.path).toBe('/login')

    localStorage.setItem('tt-me', JSON.stringify({ username: 'sam', mustChangePassword: false }))
    const again = await setup({ status: 500 })
    await again.router.push('/session')
    expect(again.router.currentRoute.value.path).toBe('/session')
    localStorage.removeItem('tt-me')
  })
})
