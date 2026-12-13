import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api, ApiError } from '@/lib/api'

export interface Me {
  username: string
  mustChangePassword: boolean
  /** May manage accounts (the Users screen). */
  admin?: boolean
}

export const useAuth = defineStore('auth', () => {
  const me = ref<Me | null>(null)
  const checked = ref(false)

  async function refresh() {
    try {
      me.value = await api.get<Me>('/auth/me')
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) throw e
      me.value = null
    } finally {
      checked.value = true
    }
  }

  async function login(username: string, password: string) {
    me.value = await api.post<Me>('/auth/login', { username, password })
  }

  async function logout() {
    await api.post('/auth/logout').catch(() => {})
    me.value = null
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    await api.post('/auth/password', { currentPassword, newPassword })
    if (me.value) me.value.mustChangePassword = false
  }

  return { me, checked, refresh, login, logout, changePassword }
})
