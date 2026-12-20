import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api, ApiError } from '@/lib/api'
import { ACTIVE_KEY } from '@/lib/session'
import { clearAlarm, forgetDevice } from '@/lib/rest-alerts'
import { flushGoal } from '@/lib/goal'
import { endDemo, isDemo } from '@/lib/demo'

interface Me {
  username: string
  mustChangePassword: boolean
  /** May manage accounts (the Users screen). */
  admin?: boolean
}

/** Who was last signed in on this device: an app opened offline (or the API failing) carries on as them. */
const ME_KEY = 'tt-me'
const cached = (): Me | null => {
  try {
    const m = JSON.parse(localStorage.getItem(ME_KEY) ?? 'null')
    return m && typeof m.username === 'string' ? m : null
  } catch {
    return null
  }
}
/** Not in the demo: its user must never stand in for the real account's. */
const remember = (m: Me | null) => {
  if (isDemo()) return
  if (m) localStorage.setItem(ME_KEY, JSON.stringify(m))
  else localStorage.removeItem(ME_KEY)
}

/**
 * A sign-out the server never got (offline, the API failing): its session (an HttpOnly cookie, only the server
 * can end it) still stands, and would sign the account back in at the next load (a shared device). Until a
 * sign-out goes through, each load sends it again and trusts nobody.
 */
const SIGNED_OUT_KEY = 'tt-signed-out'

const signedOut = () => localStorage.removeItem(SIGNED_OUT_KEY)

export const useAuth = defineStore('auth', () => {
  const me = ref<Me | null>(null)
  const checked = ref(false)

  /**
   * Who is signed in. A 401 is signed out; any other failure (offline, the API throttled or down) keeps the
   * user last seen here, so a workout in progress can go on (the server still checks every call).
   */
  async function refresh() {
    if (!isDemo() && localStorage.getItem(SIGNED_OUT_KEY)) {
      // ended now (a 401: it already was), else signed out here all the same, and asked again next load
      await api.post('/auth/logout').then(signedOut, (e) => (e instanceof ApiError && e.status === 401 ? signedOut() : undefined))
      me.value = null
      checked.value = true
      return
    }
    try {
      me.value = await api.get<Me>('/auth/me')
      remember(me.value)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        me.value = null
        remember(null)
      } else {
        me.value = isDemo() ? null : cached()
        if (!me.value) throw e
      }
    } finally {
      checked.value = true
    }
  }

  async function login(username: string, password: string) {
    me.value = await api.post<Me>('/auth/login', { username, password })
    signedOut() // a new session: not the one to end
    remember(me.value)
  }

  /** The session ended under us (a 401 mid-use): signed out here, the workout in progress kept for later. */
  function lost() {
    me.value = null
    remember(null)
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
    await flushGoal().catch(() => {}) // a goal step just made, saved before the session ends
    await forgetDevice().catch(() => {})
    // failed (offline, 5xx): the server's session stands, ended at the next load (`refresh`); not in the demo
    await api.post('/auth/logout').then(signedOut, () => void (demo || localStorage.setItem(SIGNED_OUT_KEY, '1')))
    me.value = null
    remember(null)
    // leaving the demo: only its own data goes (here too, in case its backend couldn't load); a real
    // account's unfinished workout in localStorage stays
    if (demo) endDemo()
    else localStorage.removeItem(ACTIVE_KEY)
    window.location.replace('/login')
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    await api.post('/auth/password', { currentPassword, newPassword })
    if (me.value) me.value.mustChangePassword = false
    remember(me.value)
  }

  return { me, checked, refresh, login, logout, changePassword, lost }
})
