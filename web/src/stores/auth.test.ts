import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuth } from './auth'
import { mockFetch } from '@/__tests__/helpers'

const ME = { username: 'admin', mustChangePassword: true }

describe('auth store', () => {
  beforeEach(() => setActivePinia(createPinia()))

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
    const auth = useAuth()
    auth.me = ME
    await auth.logout()
    expect(auth.me).toBeNull()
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
