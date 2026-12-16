import { describe, expect, it } from 'vitest'
import { lastSeen, limits, usernameProblem, type Account } from './admin'

const acct = (over: Partial<Account> = {}): Account => ({
  username: 'sam', admin: false, builtin: false, disabled: false, mustChangePassword: false, createdAt: 0, ...over,
})

describe('admin helpers', () => {
  it('checks usernames like the API does', () => {
    expect(usernameProblem('')).toBeNull() // nothing typed yet
    for (const ok of ['sam', ' Sam.B ', 'j_doe-2', '007']) expect(usernameProblem(ok), ok).toBeNull()
    expect(usernameProblem('ab')).toMatch(/3/)
    expect(usernameProblem('a'.repeat(33))).toMatch(/32/)
    expect(usernameProblem('-sam')).toMatch(/Start/)
    expect(usernameProblem('sam smith')).toMatch(/only/)
  })

  it('knows what an admin cannot do to the built-in admin or to themselves', () => {
    expect(limits(acct(), 'admin')).toEqual({ self: false, demote: null, disable: null, remove: null, reset: null })
    const builtin = limits(acct({ username: 'admin', builtin: true, admin: true }), 'sam')
    expect(builtin.demote && builtin.disable && builtin.remove && builtin.reset).toBeTruthy()
    expect(limits(acct({ username: 'admin', builtin: true, admin: true }), 'admin').reset).toBeNull()
    const self = limits(acct({ admin: true }), 'sam')
    expect(self.self).toBe(true)
    expect(self.demote && self.disable && self.remove).toBeTruthy()
    expect(self.reset).toBeNull()
  })

  it('says when they last signed in', () => {
    const now = 1_000_000
    expect(lastSeen({ lastLoginAt: null }, now)).toBe('Never signed in')
    expect(lastSeen({ lastLoginAt: now - 3600 }, now)).toBe('Signed in today')
    expect(lastSeen({ lastLoginAt: now - 86400 }, now)).toBe('Signed in yesterday')
    expect(lastSeen({ lastLoginAt: now - 5 * 86400 }, now)).toBe('Signed in 5 days ago')
    expect(lastSeen({ lastLoginAt: now - 65 * 86400 }, now)).toBe('Signed in 2 months ago')
    expect(lastSeen({ lastLoginAt: now - 400 * 86400 }, now)).toBe('Signed in over a year ago')
  })
})
