/** Account management (admins only): the API calls and how an account reads in the list. */
import { api } from './api'

export interface Account {
  username: string
  admin: boolean
  /** The admin created on first boot: always an admin, never disabled or deleted. */
  builtin: boolean
  disabled: boolean
  mustChangePassword: boolean
  createdAt: number
  lastLoginAt?: number | null
}

/** An account with the generated password, shown once. */
export interface WithPassword {
  user: Account
  password: string
}

export const adminApi = {
  list: () => api.get<Account[]>('/admin/users'),
  create: (username: string, admin: boolean) => api.post<WithPassword>('/admin/users', { username, admin }),
  resetPassword: (username: string) => api.post<WithPassword>(`/admin/users/${encodeURIComponent(username)}/password`),
  update: (username: string, change: { admin?: boolean; disabled?: boolean }) =>
    api.patch<Account>(`/admin/users/${encodeURIComponent(username)}`, change),
  remove: (username: string) => api.del<void>(`/admin/users/${encodeURIComponent(username)}`),
}

/** The same rule as the API: 3 to 32 of a-z, 0-9, `.`, `_`, `-`, starting with a letter or digit. */
export function usernameProblem(raw: string): string | null {
  const u = raw.trim().toLowerCase()
  if (!u) return null
  if (u.length < 3) return 'At least 3 characters.'
  if (u.length > 32) return 'At most 32 characters.'
  if (!/^[a-z0-9]/.test(u)) return 'Start with a letter or a digit.'
  if (!/^[a-z0-9._-]+$/.test(u)) return "Letters, digits, '.', '_' or '-' only."
  return null
}

/** What the account can't have done to it, and why (by `me`, the signed-in admin). */
export function limits(a: Account, me: string) {
  const self = a.username === me
  return {
    self,
    demote: a.builtin ? 'The built-in admin is always an admin.' : self ? "You can't remove your own admin role." : null,
    disable: a.builtin ? "The built-in admin can't be disabled." : self ? "You can't disable your own account." : null,
    remove: a.builtin ? "The built-in admin can't be deleted." : self ? "You can't delete your own account." : null,
    reset: a.builtin && !self ? 'Only the built-in admin can reset its own password.' : null,
  }
}

/** "Signed in today" / "Signed in 3 days ago" / "Never signed in". `now` in seconds. */
export function lastSeen(a: Pick<Account, 'lastLoginAt'>, now = Date.now() / 1000): string {
  if (!a.lastLoginAt) return 'Never signed in'
  const days = Math.floor((now - a.lastLoginAt) / 86400)
  if (days <= 0) return 'Signed in today'
  if (days === 1) return 'Signed in yesterday'
  if (days < 30) return `Signed in ${days} days ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `Signed in ${months} month${months === 1 ? '' : 's'} ago`
  return 'Signed in over a year ago'
}
