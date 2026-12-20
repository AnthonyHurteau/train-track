import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuth } from './auth'
import { mockFetch } from '@/__tests__/helpers'
import { ACTIVE_KEY } from '@/lib/session'

const ME = { username: 'admin', mustChangePassword: true }

describe('auth store', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('refresh loads the user', async () => {
    mockFetch({ status: 200, body: ME })
    const auth = useAuth()
    expect(auth.checked).toBe(false)
    await auth.refresh()
    expect(auth.me).toEqual(ME)
    expect(auth.checked).toBe(true)
  })

  it('refresh treats 401 as signed out', async () => {
    mockFetch({ status: 401, body: { error: 'unauthorized' } })
    const auth = useAuth()
    auth.me = ME
    await auth.refresh()
    expect(auth.me).toBeNull()
    expect(auth.checked).toBe(true)
  })

  it('refresh rethrows other errors but still marks checked', async () => {
    mockFetch({ status: 500, body: { error: 'internal' } })
    const auth = useAuth()
    await expect(auth.refresh()).rejects.toMatchObject({ status: 500 })
    expect(auth.checked).toBe(true)
  })

  it('login posts credentials and stores the user', async () => {
    const calls = mockFetch({ status: 200, body: ME })
    const auth = useAuth()
    await auth.login('admin', 'pw')
    expect(calls[0]!.url).toBe('/api/auth/login')
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ username: 'admin', password: 'pw' })
    expect(auth.me).toEqual(ME)
  })

  it('failed login leaves the user unset', async () => {
    mockFetch({ status: 401, body: { error: 'unauthorized' } })
    const auth = useAuth()
    await expect(auth.login('admin', 'bad')).rejects.toMatchObject({ status: 401 })
    expect(auth.me).toBeNull()
  })

  it('logout clears the user even if the request fails', async () => {
    mockFetch({ status: 500 })
    vi.stubGlobal('location', { ...window.location, replace: vi.fn() })
    const auth = useAuth()
    auth.me = ME
    await auth.logout()
    expect(auth.me).toBeNull()
  })

  it('a sign-out that fails (offline, 5xx) signs nobody back in: the next loads retry it first', async () => {
    mockFetch({ status: 503 })
    vi.stubGlobal('location', { ...window.location, replace: vi.fn() })
    await Object.assign(useAuth(), { me: ME }).logout()

    // the next load, still offline: signed out, and the server's session (its cookie) never trusted
    setActivePinia(createPinia())
    let calls = mockFetch({ status: 503 })
    await useAuth().refresh()
    expect([useAuth().me, useAuth().checked, calls.map((c) => c.url)]).toEqual([null, true, ['/api/auth/logout']])

    // online: the sign-out goes through, still signed out
    setActivePinia(createPinia())
    calls = mockFetch({ status: 204 })
    await useAuth().refresh()
    expect([useAuth().me, calls.map((c) => c.url)]).toEqual([null, ['/api/auth/logout']])

    // and from then on as usual
    setActivePinia(createPinia())
    calls = mockFetch({ status: 200, body: ME })
    await useAuth().refresh()
    expect([useAuth().me, calls.map((c) => c.url)]).toEqual([ME, ['/api/auth/me']])
  })

  it('a pending sign-out ends with a 401 too (the session was gone), or with a new sign-in', async () => {
    mockFetch({ status: 503 })
    vi.stubGlobal('location', { ...window.location, replace: vi.fn() })
    await Object.assign(useAuth(), { me: ME }).logout()
    setActivePinia(createPinia())
    mockFetch({ status: 401, body: { error: 'unauthorized' } })
    await useAuth().refresh()
    setActivePinia(createPinia())
    let calls = mockFetch({ status: 200, body: ME })
    await useAuth().refresh()
    expect(calls.map((c) => c.url)).toEqual(['/api/auth/me'])

    // failed again, then someone signs in: their session isn't the one to end
    await useAuth().logout()
    setActivePinia(createPinia())
    mockFetch({ status: 200, body: ME })
    await useAuth().login('admin', 'pw')
    calls = mockFetch({ status: 200, body: ME })
    await useAuth().refresh()
    expect([useAuth().me, calls.map((c) => c.url)]).toEqual([ME, ['/api/auth/me']])
  })

  it('logout drops the unfinished workout and starts the app over at /login', async () => {
    mockFetch({ status: 204 })
    const replace = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace })
    localStorage.setItem(ACTIVE_KEY, JSON.stringify({ workoutId: 'w1', index: 2, user: 'admin' }))
    localStorage.setItem('tt-theme', 'dark')
    const auth = useAuth()
    auth.me = ME
    await auth.logout()
    expect(localStorage.getItem(ACTIVE_KEY)).toBeNull()
    expect(localStorage.getItem('tt-theme')).toBe('dark') // the device's look stays
    expect(replace).toHaveBeenCalledExactlyOnceWith('/login')
  })

  it('changePassword clears mustChangePassword', async () => {
    const calls = mockFetch({ status: 204 })
    const auth = useAuth()
    auth.me = { ...ME }
    await auth.changePassword('old', 'new-password-123')
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ currentPassword: 'old', newPassword: 'new-password-123' })
    expect(auth.me!.mustChangePassword).toBe(false)
  })

  it('changePassword failure keeps the flag', async () => {
    mockFetch({ status: 400, body: { error: 'bad_request', message: 'current password is wrong' } })
    const auth = useAuth()
    auth.me = { ...ME }
    await expect(auth.changePassword('bad', 'new-password-123')).rejects.toThrow('current password is wrong')
    expect(auth.me!.mustChangePassword).toBe(true)
  })
})
