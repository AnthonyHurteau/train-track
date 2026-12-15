import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api, ApiError } from '@/lib/api'
import { ACTIVE_KEY } from '@/lib/session'
import { clearAlarm, forgetDevice } from '@/lib/rest-alerts'
import { endDemo, isDemo } from '@/lib/demo'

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

  /**
   * Signs out and starts the app over at /login: a full page load, so nothing of this account stays in
   * memory (library, logs, inventory) for whoever signs in next on the device. The unfinished workout
   * in localStorage goes too, or it could be saved into the next account (leaving the demo: only the demo's).
   */
  async function logout() {
    const demo = isDemo() // before the sign-out call: in the demo, that call ends it
    // while still signed in: no alert for a rest under way, and this device stops getting this account's
    await clearAlarm()
    await forgetDevice().catch(() => {})
    await api.post('/auth/logout').catch(() => {})
    me.value = null
    // leaving the demo: only its own data goes (here too, in case its backend couldn't load); a real
    // account's unfinished workout in localStorage stays
    if (demo) endDemo()
    else localStorage.removeItem(ACTIVE_KEY)
    window.location.replace('/login')
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    await api.post('/auth/password', { currentPassword, newPassword })
    if (me.value) me.value.mustChangePassword = false
  }

  return { me, checked, refresh, login, logout, changePassword }
})
