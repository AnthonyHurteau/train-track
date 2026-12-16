import { createApp, watch } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import './styles/main.css'
import { linkAccount, unlinkAccount } from './lib/theme'
import { useAuth } from './stores/auth'
import { registerServiceWorker } from './lib/pwa'
import { refreshSubscription } from './lib/rest-alerts'
import { onUnauthorized } from './lib/api'

const pinia = createPinia()
createApp(App).use(pinia).use(router).mount('#app')
const auth = useAuth(pinia)

// The session ended mid-use (revoked by a password change elsewhere, the account disabled, expired): back to
// sign-in, then where it was. The workout in progress stays on the device.
onUnauthorized(() => {
  if (!auth.me) return
  auth.lost()
  const at = router.currentRoute.value.fullPath
  void router.replace({ path: '/login', query: at !== '/' ? { next: at } : {} })
})

// The look follows the account: fetched on sign-in (or on load when signed in), saved on change.
watch(
  () => auth.me?.username,
  (user) => (user ? void linkAccount() : unlinkAccount()),
)
// Rest alerts: remind the server of this device's subscription (it drops ones a push service calls gone).
watch(
  () => auth.me?.username,
  (user) => user && void refreshSubscription(user).catch(() => {}),
)

// Another account signing in in this tab without a sign-out first (an expired session, say): start the
// app over, so nothing loaded for the previous one carries across (sign-out itself reloads, see auth).
let lastUser: string | undefined
watch(
  () => auth.me?.username,
  (user) => {
    if (!user) return
    if (lastUser && user !== lastUser) window.location.reload()
    lastUser = user
  },
)

// Installable app + offline shell (production builds only: in dev Vite serves fresh modules).
if (import.meta.env.PROD) window.addEventListener('load', () => void registerServiceWorker().catch(() => {}))
