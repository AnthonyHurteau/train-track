import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { mockFetch } from '@/__tests__/helpers'

const Stub = defineComponent({ render: () => null })
vi.mock('@/views/LoginView.vue', () => ({ default: Stub }))
vi.mock('@/views/PasswordView.vue', () => ({ default: Stub }))
vi.mock('@/views/HomeView.vue', () => ({ default: Stub }))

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

  it('a network failure during the check is treated as signed out', async () => {
    const { router } = await setup({ status: 500 })
    await router.push('/')
    expect(router.currentRoute.value.path).toBe('/login')
  })
})
