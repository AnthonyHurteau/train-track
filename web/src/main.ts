import { createApp, watch } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import './styles/main.css'
import { linkAccount, unlinkAccount } from './lib/theme'
import { useAuth } from './stores/auth'

const pinia = createPinia()
createApp(App).use(pinia).use(router).mount('#app')

// The look follows the account: fetched on sign-in (or on load when signed in), saved on change.
const auth = useAuth(pinia)
watch(
  () => auth.me?.username,
  (user) => (user ? void linkAccount() : unlinkAccount()),
)
