<script setup lang="ts">
/**
 * The user menu: the one place for settings. An avatar button (Home header) opens a sheet with the
 * look (theme mode, accent palette), the equipment (plates editor) and the account.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { RadioGroupIndicator, RadioGroupItem, RadioGroupRoot } from 'reka-ui'
import { motion } from 'motion-v'
import { BellRing, Check, ChevronRight, Dumbbell, KeyRound, LogOut, Monitor, Moon, Sparkles, SquareDashed, Sun, Users } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Segmented from '@/components/ui/Segmented.vue'
import EquipmentSheet from '@/components/EquipmentSheet.vue'
import Switch from '@/components/ui/Switch.vue'
import Stepper from '@/components/ui/Stepper.vue'
import { defaultGoal, setWeeklyGoal, weeklyGoal } from '@/lib/goal'
import { useLibrary } from '@/stores/library'
import { alertStatus, disableAlerts, enableAlerts, type AlertStatus } from '@/lib/rest-alerts'
import { locale, setLanguage, t, type Locale } from '@/lib/i18n'
import { ACCENTS, useTheme, type AccentId, type ThemeMode } from '@/lib/theme'
import { formatKg } from '@/lib/plates'
import { isDemo, startDemo } from '@/lib/demo'
import { useAuth } from '@/stores/auth'
import { useTraining } from '@/stores/training'

const open = ref(false)
/** In the demo: no rest alerts, no password; signing out leaves the demo. */
const demo = isDemo()
const lib = useLibrary()
/** Days a week, for Today's "this week" (the rotation's length until set). */
const goal = computed({
  get: () => weeklyGoal.value ?? defaultGoal(lib.rotation.order.length),
  set: (n: number) => void setWeeklyGoal(n),
})
const platesOpen = ref(false)
const auth = useAuth()
const training = useTraining()
const router = useRouter()
const theme = useTheme()

const name = computed(() => auth.me?.username ?? '')
const initial = computed(() => name.value.charAt(0).toUpperCase() || '?')

const modes: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]
const mode = computed({ get: () => theme.mode.value, set: theme.setMode })
/** Each language named in itself (and marked so, for screen readers). */
const languages: { value: Locale; label: string; lang: Locale }[] = [
  { value: 'en', label: 'English', lang: 'en' },
  { value: 'fr', label: 'Français', lang: 'fr' },
]
const language = computed({ get: () => locale.value, set: (l: Locale) => void setLanguage(l) })
const accent = computed({ get: () => theme.accent.value, set: (a: AccentId) => theme.setAccent(a) })

/** "Handle 2 kg · 12 plates", once the inventory is loaded (it is after a session or a visit to the editor). */
const equipment = computed(() => {
  const inv = training.inventory
  if (!inv) return 'Plates and fixed dumbbells you own'
  const plates = inv.plates.reduce((n, p) => n + p.count, 0)
  const fixed = (inv.fixed ?? []).reduce((n, f) => n + f.count, 0)
  return `Handle ${formatKg(inv.handleKg)} kg · ${plates} plate${plates === 1 ? '' : 's'}` + (fixed ? ` · ${fixed} fixed` : '')
})

/** Rest alerts on this device: looked up each time the menu opens (permission can change outside the app). */
const alerts = ref<AlertStatus | null>(null)
const alertsBusy = ref(false)
const alertsNote = ref<HTMLElement>()
const alertsError = ref('')
watch(open, async (o) => {
  if (!o) return
  alertsError.value = ''
  alerts.value = await alertStatus().catch(() => 'unavailable' as const)
})
const alertsOn = computed({
  get: () => alerts.value === 'on',
  set: async (on: boolean) => {
    alertsBusy.value = true
    alertsError.value = ''
    try {
      alerts.value = on ? await enableAlerts(name.value) : await disableAlerts()
      if (on && alerts.value === 'off') alertsError.value = 'Notifications weren’t allowed.'
      // the switch gave way to a note (blocked, not installed…): focus goes there, not to the page
      if (alerts.value !== 'on' && alerts.value !== 'off') void nextTick(() => alertsNote.value?.focus())
    } catch {
      alertsError.value = 'Couldn’t turn them on. Try again.'
    } finally {
      alertsBusy.value = false
    }
  },
})
const ALERT_TEXT: Record<AlertStatus, string> = {
  on: 'A notification when a rest is over, even with the phone locked',
  off: 'A notification when a rest is over, even with the phone locked',
  install: 'Add the app to your Home Screen first (Share, then Add to Home Screen), and open it from there',
  denied: 'Notifications are blocked for this app: allow them in your phone’s settings',
  unsupported: 'This browser can’t show them',
  unavailable: 'Not available here yet',
}

/** Hand over to another sheet once this one has slid away, so they don't stack. */
function then(go: () => void) {
  open.value = false
  setTimeout(go, 220)
}
const editPlates = () => then(() => (platesOpen.value = true))
const changePassword = () => then(() => router.push('/password'))
const manageUsers = () => then(() => router.push('/admin'))
/**
 * Admins (handy for local testing): the demo in this tab, over the real sign-in, which it leaves alone.
 * Leave demo comes back here: still signed in, /login sends on to Today.
 */
const tryDemo = () => then(() => startDemo())
/** The demo with no history: how the app looks to a new account (its empty states). */
const tryEmptyDemo = () => then(() => startDemo({ empty: true }))

async function logout() {
  open.value = false
  await auth.logout() // reloads the app at /login
}
</script>

<template>
  <button
    class="group relative grid size-11 place-items-center rounded-2xl ring-1 ring-border transition hover:ring-accent/50 active:scale-95"
    aria-label="Settings"
    aria-haspopup="dialog"
    :aria-expanded="open"
    @click="open = true"
  >
    <span class="grid size-8 place-items-center rounded-xl bg-gradient-accent font-display text-sm font-bold text-white shadow-glow transition group-hover:brightness-110">
      {{ initial }}
    </span>
  </button>

  <Sheet v-model:open="open" title="Settings">
    <div class="space-y-7 pb-5">
      <div class="flex items-center gap-3">
        <span class="grid size-12 place-items-center rounded-2xl bg-gradient-accent font-display text-xl font-bold text-white shadow-glow">
          {{ initial }}
        </span>
        <div class="min-w-0">
          <p class="truncate font-display text-lg font-semibold capitalize">{{ name }}</p>
          <p class="text-sm text-fg-muted">{{ demo ? 'Nothing leaves this browser' : auth.me?.admin ? 'Admin' : 'Signed in' }}</p>
        </div>
      </div>

      <section aria-labelledby="menu-look">
        <h3 id="menu-look" class="mb-2.5 text-xs font-medium tracking-wide text-fg-muted uppercase">Appearance</h3>
        <Segmented v-model="mode" :options="modes" label="Theme" />
        <RadioGroupRoot
          v-model="accent"
          aria-label="Accent colour"
          orientation="horizontal"
          class="mt-3 grid grid-cols-5 gap-2 rounded-2xl bg-surface p-2 ring-1 ring-border"
        >
          <RadioGroupItem
            v-for="a in ACCENTS"
            :key="a.id"
            :value="a.id"
            :data-accent="a.id"
            class="group flex flex-col items-center gap-1.5 rounded-xl py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span class="relative grid size-10 place-items-center">
              <motion.span
                v-if="accent === a.id"
                layout-id="accent-ring"
                class="absolute -inset-1 rounded-full ring-2 ring-accent"
                :transition="{ type: 'spring', stiffness: 480, damping: 34 }"
              />
              <span class="size-10 rounded-full bg-gradient-accent shadow-glow transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-105 group-active:scale-95" />
              <RadioGroupIndicator force-mount class="absolute grid place-items-center text-white">
                <motion.span
                  v-if="accent === a.id"
                  :initial="{ scale: 0.3, opacity: 0 }"
                  :animate="{ scale: 1, opacity: 1 }"
                  :transition="{ type: 'spring', stiffness: 600, damping: 26 }"
                >
                  <Check class="size-5 drop-shadow-sm" stroke-width="3" />
                </motion.span>
              </RadioGroupIndicator>
            </span>
            <span
              class="text-[11px] font-medium transition-colors"
              :class="accent === a.id ? 'text-fg' : 'text-fg-muted group-hover:text-fg'"
            >{{ a.label }}</span>
          </RadioGroupItem>
        </RadioGroupRoot>
      </section>

      <section aria-labelledby="menu-language">
        <h3 id="menu-language" class="mb-2.5 text-xs font-medium tracking-wide text-fg-muted uppercase">{{ t('settings.language') }}</h3>
        <Segmented v-model="language" :options="languages" :label="t('settings.language')" />
      </section>

      <section aria-labelledby="menu-goal">
        <h3 id="menu-goal" class="mb-2.5 text-xs font-medium tracking-wide text-fg-muted uppercase">Weekly goal</h3>
        <Stepper v-model="goal" label="Days a week" :min="1" :max="7" />
      </section>

      <section aria-labelledby="menu-gear">
        <h3 id="menu-gear" class="mb-2.5 text-xs font-medium tracking-wide text-fg-muted uppercase">Equipment</h3>
        <button
          class="group flex w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left ring-1 ring-border transition hover:ring-accent/50"
          @click="editPlates"
        >
          <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-bg-elev text-accent-ink ring-1 ring-border"><Dumbbell class="size-5" /></span>
          <span class="min-w-0 flex-1">
            <span class="block font-medium">Equipment</span>
            <span class="block truncate text-sm text-fg-muted">{{ equipment }}</span>
          </span>
          <ChevronRight class="size-5 text-fg-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
        </button>
      </section>

      <section v-if="!demo" aria-labelledby="menu-alerts">
        <h3 id="menu-alerts" class="mb-2.5 text-xs font-medium tracking-wide text-fg-muted uppercase">Rest alerts</h3>
        <Switch v-if="alerts === 'on' || alerts === 'off'" v-model="alertsOn" label="Rest’s over" :hint="ALERT_TEXT[alerts]" :disabled="alertsBusy" />
        <p v-else-if="alerts" ref="alertsNote" tabindex="-1" class="flex items-start gap-3 outline-none rounded-2xl bg-surface p-3 text-sm text-fg-muted ring-1 ring-border">
          <BellRing class="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {{ ALERT_TEXT[alerts] }}
        </p>
        <p v-if="alertsError" class="mt-2 text-sm text-danger" role="alert">{{ alertsError }}</p>
      </section>

      <section aria-labelledby="menu-account">
        <h3 id="menu-account" class="mb-2.5 text-xs font-medium tracking-wide text-fg-muted uppercase">Account</h3>
        <div class="divide-y divide-border overflow-hidden rounded-2xl bg-surface ring-1 ring-border">
          <button v-if="auth.me?.admin && !demo" class="group flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-bg-elev" @click="tryDemo">
            <Sparkles class="size-5 text-fg-muted" />
            <span class="flex-1 font-medium">Try the demo</span>
            <ChevronRight class="size-5 text-fg-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
          </button>
          <button v-if="auth.me?.admin && !demo" class="group flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-bg-elev" @click="tryEmptyDemo">
            <SquareDashed class="size-5 text-fg-muted" />
            <span class="flex-1">
              <span class="block font-medium">Try the demo, empty</span>
              <span class="block text-xs text-fg-muted">No history, as a new account sees it</span>
            </span>
            <ChevronRight class="size-5 text-fg-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
          </button>
          <button v-if="auth.me?.admin" class="group flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-bg-elev" @click="manageUsers">
            <Users class="size-5 text-fg-muted" />
            <span class="flex-1 font-medium">Users</span>
            <ChevronRight class="size-5 text-fg-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
          </button>
          <button v-if="!demo" class="group flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-bg-elev" @click="changePassword">
            <KeyRound class="size-5 text-fg-muted" />
            <span class="flex-1 font-medium">Change password</span>
            <ChevronRight class="size-5 text-fg-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
          </button>
          <button class="flex w-full items-center gap-3 px-4 py-3.5 text-left text-danger transition hover:bg-bg-elev" @click="logout">
            <LogOut class="size-5" />
            <span class="flex-1 font-medium">{{ demo ? 'Leave demo' : 'Sign out' }}</span>
          </button>
        </div>
      </section>
    </div>
  </Sheet>
  <EquipmentSheet v-model:open="platesOpen" />
</template>
