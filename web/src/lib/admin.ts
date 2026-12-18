/** Account management (admins only): the API calls and how an account reads in the list. */
import { api } from './api'
import { t } from './i18n'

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
interface WithPassword {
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
  if (u.length < 3) return t('username.short')
  if (u.length > 32) return t('username.long')
  if (!/^[a-z0-9]/.test(u)) return t('username.start')
  if (!/^[a-z0-9._-]+$/.test(u)) return t('username.chars')
  return null
}

/** What the account can't have done to it, and why (by `me`, the signed-in admin). */
export function limits(a: Account, me: string) {
  const self = a.username === me
  return {
    self,
    demote: a.builtin ? t('limit.demoteBuiltin') : self ? t('limit.demoteSelf') : null,
    disable: a.builtin ? t('limit.disableBuiltin') : self ? t('limit.disableSelf') : null,
    remove: a.builtin ? t('limit.removeBuiltin') : self ? t('limit.removeSelf') : null,
    reset: a.builtin && !self ? t('limit.resetBuiltin') : null,
  }
}

/** "Signed in today" / "Signed in 3 days ago" / "Never signed in". `now` in seconds. */
export function lastSeen(a: Pick<Account, 'lastLoginAt'>, now = Date.now() / 1000): string {
  if (!a.lastLoginAt) return t('seen.never')
  const days = Math.floor((now - a.lastLoginAt) / 86400)
  if (days <= 0) return t('seen.today')
  if (days === 1) return t('seen.yesterday')
  if (days < 30) return t('seen.days', { n: days })
  const months = Math.floor(days / 30)
  if (months < 12) return t('seen.months', { n: months })
  return t('seen.year')
}
