<script setup lang="ts">
/**
 * Users (admins only): every account, and what an admin can do to one. New accounts and password resets
 * show a generated password once; the user sets their own at the next sign-in.
 */
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { AnimatePresence, motion } from 'motion-v'
import { Check, ChevronLeft, ChevronRight, Copy, KeyRound, Plus, ShieldCheck, Trash2, UserX } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import Sheet from '@/components/ui/Sheet.vue'
import Switch from '@/components/ui/Switch.vue'
import TextField from '@/components/ui/TextField.vue'
import { ApiError } from '@/lib/api'
import { adminApi, lastSeen, limits, usernameProblem, type Account } from '@/lib/admin'
import { t } from '@/lib/i18n'
import { useAuth } from '@/stores/auth'

const router = useRouter()
const auth = useAuth()
const me = computed(() => auth.me?.username ?? '')

const users = ref<Account[]>([])
const loading = ref(true)
const loadError = ref('')
async function load() {
  loadError.value = ''
  try {
    users.value = await adminApi.list()
  } catch (e) {
    loadError.value = e instanceof ApiError ? e.message : t('admin.loadFailed')
  } finally {
    loading.value = false
  }
}
onMounted(load)
function put(a: Account) {
  const i = users.value.findIndex((u) => u.username === a.username)
  if (i >= 0) users.value[i] = a
  else users.value = [...users.value, a].sort((x, y) => x.username.localeCompare(y.username))
}
const message = (e: unknown) => (e instanceof ApiError ? e.message.charAt(0).toUpperCase() + e.message.slice(1) : t('error.generic'))

// ── The generated password, shown once (after creating or resetting) ─────────────────────────────
const shown = ref<{ username: string; password: string; created: boolean } | null>(null)
const copied = ref(false)
async function copy() {
  if (!shown.value) return
  try {
    await navigator.clipboard.writeText(shown.value.password)
    copied.value = true
    setTimeout(() => (copied.value = false), 1600)
  } catch {
    /* the password stays on screen to copy by hand */
  }
}

// ── Add ─────────────────────────────────────────────────────────────────────────────────────────
const addOpen = ref(false)
const newName = ref('')
const newAdmin = ref(false)
const adding = ref(false)
const addError = ref('')
const nameProblem = computed(() => usernameProblem(newName.value))
function openAdd() {
  newName.value = ''
  newAdmin.value = false
  addError.value = ''
  shown.value = null
  addOpen.value = true
}
async function add() {
  addError.value = ''
  if (!newName.value.trim() || nameProblem.value) return (addError.value = nameProblem.value ?? t('admin.pickName'))
  adding.value = true
  try {
    const r = await adminApi.create(newName.value, newAdmin.value)
    put(r.user)
    shown.value = { username: r.user.username, password: r.password, created: true }
  } catch (e) {
    addError.value = message(e)
  } finally {
    adding.value = false
  }
}

// ── One account ─────────────────────────────────────────────────────────────────────────────────
const current = ref<Account | null>(null)
const userOpen = ref(false)
const confirmDelete = ref(false)
const busy = ref<'reset' | 'admin' | 'disabled' | 'delete' | null>(null)
const userError = ref('')
const lim = computed(() => (current.value ? limits(current.value, me.value) : null))
function openUser(a: Account) {
  current.value = a
  confirmDelete.value = false
  userError.value = ''
  shown.value = null
  userOpen.value = true
}
async function run(kind: NonNullable<typeof busy.value>, go: () => Promise<void>) {
  userError.value = ''
  busy.value = kind
  try {
    await go()
  } catch (e) {
    userError.value = message(e)
  } finally {
    busy.value = null
  }
}
const resetPassword = () =>
  run('reset', async () => {
    const r = await adminApi.resetPassword(current.value!.username)
    put(r.user)
    current.value = r.user
    shown.value = { username: r.user.username, password: r.password, created: false }
  })
const setFlag = (flag: 'admin' | 'disabled', value: boolean) =>
  run(flag, async () => {
    const a = await adminApi.update(current.value!.username, { [flag]: value })
    put(a)
    current.value = a
  })
const isAdmin = computed({ get: () => current.value?.admin ?? false, set: (v) => void setFlag('admin', v) })
const canSignIn = computed({ get: () => !(current.value?.disabled ?? false), set: (v) => void setFlag('disabled', !v) })
const remove = () =>
  run('delete', async () => {
    const name = current.value!.username
    await adminApi.remove(name)
    users.value = users.value.filter((u) => u.username !== name)
    userOpen.value = false
  })

const initial = (a: Account) => a.username.charAt(0).toUpperCase()
const back = () => (window.history.state?.back ? router.back() : router.replace('/'))
</script>

<template>
  <main class="mx-auto max-w-lg px-5 pt-6 pb-24">
    <header class="mb-6 flex items-center gap-2">
      <button class="-ml-2 grid size-11 place-items-center rounded-2xl text-fg-muted transition hover:bg-surface hover:text-fg" :aria-label="t('action.back')" @click="back">
        <ChevronLeft class="size-6" />
      </button>
      <h1 class="flex-1 font-display text-3xl font-bold tracking-tight">{{ t('settings.users') }}</h1>
      <button
        class="grid size-11 place-items-center rounded-2xl bg-gradient-accent text-white shadow-glow transition hover:brightness-110 active:scale-95"
        :aria-label="t('admin.add')"
        @click="openAdd"
      >
        <Plus class="size-5" />
      </button>
    </header>

    <div v-if="loading" class="space-y-2" aria-busy="true">
      <div v-for="i in 3" :key="i" class="h-[72px] animate-pulse rounded-2xl bg-surface ring-1 ring-border" />
    </div>
    <div v-else-if="loadError" class="rounded-2xl bg-surface p-5 text-center ring-1 ring-border">
      <p class="text-fg-muted">{{ loadError }}</p>
      <Button variant="secondary" class="mt-4" @click="load">{{ t('action.tryAgain') }}</Button>
    </div>
    <ul v-else class="space-y-2">
      <motion.li
        v-for="(a, i) in users"
        :key="a.username"
        :initial="{ opacity: 0, y: 8 }"
        :animate="{ opacity: 1, y: 0 }"
        :transition="{ delay: Math.min(i, 8) * 0.03, type: 'spring', stiffness: 380, damping: 32 }"
      >
        <button
          class="group flex w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left ring-1 ring-border transition hover:ring-accent/50 active:scale-[0.99]"
          :class="a.disabled && 'opacity-60'"
          :data-user="a.username"
          @click="openUser(a)"
        >
          <span
            class="grid size-11 shrink-0 place-items-center rounded-xl font-display font-bold"
            :class="a.disabled ? 'bg-bg-elev text-fg-muted ring-1 ring-border' : 'bg-gradient-accent text-white shadow-glow'"
          >{{ initial(a) }}</span>
          <span class="min-w-0 flex-1">
            <span class="flex items-center gap-1.5">
              <span class="truncate font-medium">{{ a.username }}</span>
              <span v-if="a.username === me" class="rounded-full bg-bg-elev px-2 py-0.5 text-[11px] font-medium text-fg-muted ring-1 ring-border">{{ t('admin.you') }}</span>
              <span v-if="a.admin" class="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent-ink">{{ t('settings.admin') }}</span>
              <span v-if="a.disabled" class="rounded-full bg-danger/15 px-2 py-0.5 text-[11px] font-semibold text-danger">{{ t('admin.disabled') }}</span>
            </span>
            <span class="block truncate text-sm text-fg-muted">
              {{ lastSeen(a) }}<template v-if="a.mustChangePassword && a.lastLoginAt"> · {{ t('admin.wasReset') }}</template>
            </span>
          </span>
          <ChevronRight class="size-5 shrink-0 text-fg-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
        </button>
      </motion.li>
    </ul>

    <!-- Add a user, then its one-time password -->
    <Sheet v-model:open="addOpen" :title="shown ? t('admin.created') : t('admin.add')" :description="shown ? undefined : t('admin.addBody')">
      <AnimatePresence mode="wait">
        <motion.div v-if="shown" key="pw" :initial="{ opacity: 0, y: 8 }" :animate="{ opacity: 1, y: 0 }" class="space-y-4 pb-5">
          <p class="text-fg-muted">
            {{ t('admin.give.before') }}<span class="font-medium text-fg">{{ shown.username }}</span>{{ t('admin.give.after') }}
          </p>
          <div class="flex items-center gap-2 rounded-2xl bg-surface p-2 pl-4 ring-1 ring-border">
            <code class="min-w-0 flex-1 font-mono text-[15px] break-all select-all" data-password>{{ shown.password }}</code>
            <Button variant="secondary" size="sm" :aria-label="copied ? t('admin.copied') : t('admin.copyPw')" @click="copy">
              <Check v-if="copied" class="size-4 text-accent-ink" /><Copy v-else class="size-4" />{{ copied ? t('admin.copied') : t('admin.copy') }}
            </Button>
          </div>
          <Button class="w-full" @click="addOpen = false">{{ t('action.done') }}</Button>
        </motion.div>
        <motion.form v-else key="form" class="space-y-3 pb-5" :exit="{ opacity: 0, y: -8 }" @submit.prevent="add">
          <TextField v-model="newName" :label="t('login.username')" autocomplete="off" :error="nameProblem ?? undefined" />
          <Switch v-model="newAdmin" :label="t('settings.admin')" :hint="t('admin.canManageLikeYou')" />
          <p v-if="addError" class="px-1 text-sm text-danger" role="alert">{{ addError }}</p>
          <Button type="submit" class="w-full" :loading="adding" :disabled="!newName.trim() || !!nameProblem">{{ t('admin.create') }}</Button>
        </motion.form>
      </AnimatePresence>
    </Sheet>

    <!-- One account -->
    <Sheet v-if="current" v-model:open="userOpen" :title="current.username" :description="lastSeen(current)">
      <AnimatePresence mode="wait">
        <motion.div v-if="shown" key="pw" :initial="{ opacity: 0, y: 8 }" :animate="{ opacity: 1, y: 0 }" class="space-y-4 pb-5">
          <p class="text-fg-muted">
            {{ t('admin.newPw.before') }}<span class="font-medium text-fg">{{ shown.username }}</span>{{ t('admin.newPw.after') }}
          </p>
          <div class="flex items-center gap-2 rounded-2xl bg-surface p-2 pl-4 ring-1 ring-border">
            <code class="min-w-0 flex-1 font-mono text-[15px] break-all select-all" data-password>{{ shown.password }}</code>
            <Button variant="secondary" size="sm" :aria-label="copied ? t('admin.copied') : t('admin.copyPw')" @click="copy">
              <Check v-if="copied" class="size-4 text-accent-ink" /><Copy v-else class="size-4" />{{ copied ? t('admin.copied') : t('admin.copy') }}
            </Button>
          </div>
          <Button class="w-full" @click="shown = null">{{ t('action.done') }}</Button>
        </motion.div>

        <motion.div v-else-if="confirmDelete" key="del" :initial="{ opacity: 0, y: 8 }" :animate="{ opacity: 1, y: 0 }" class="space-y-4 pb-5">
          <div class="flex gap-3 rounded-2xl bg-danger/10 p-4 ring-1 ring-danger/30">
            <Trash2 class="mt-0.5 size-5 shrink-0 text-danger" />
            <p class="text-sm">
              {{ t('admin.del.before') }}<span class="font-semibold">{{ current.username }}</span>{{ t('admin.del.after') }}
            </p>
          </div>
          <p v-if="userError" class="px-1 text-sm text-danger" role="alert">{{ userError }}</p>
          <div class="grid grid-cols-2 gap-3">
            <Button variant="secondary" @click="confirmDelete = false">{{ t('action.keepShort') }}</Button>
            <Button class="bg-none! bg-danger! text-bg! shadow-none!" :loading="busy === 'delete'" @click="remove">{{ t('action.delete') }}</Button>
          </div>
        </motion.div>

        <motion.div v-else key="main" :initial="{ opacity: 0, y: 8 }" :animate="{ opacity: 1, y: 0 }" class="space-y-3 pb-5">
          <div class="space-y-2">
            <Switch v-model="isAdmin" :label="t('settings.admin')" :hint="lim?.demote && current.admin ? lim.demote : t('admin.canManage')" :disabled="busy === 'admin' || !!(lim?.demote && current.admin)" />
            <Switch v-model="canSignIn" :label="t('admin.canSignIn')" :hint="lim?.disable ?? (current.disabled ? t('admin.disabledHint') : t('admin.disableHint'))" :disabled="busy === 'disabled' || !!lim?.disable" />
          </div>
          <div class="divide-y divide-border overflow-hidden rounded-2xl bg-surface ring-1 ring-border">
            <button
              class="group flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-bg-elev disabled:text-fg-muted disabled:hover:bg-transparent"
              :disabled="!!lim?.reset || busy !== null"
              @click="resetPassword"
            >
              <KeyRound class="size-5 text-fg-muted" />
              <span class="flex-1">
                <span class="block font-medium">{{ t('admin.reset') }}</span>
                <span class="block text-xs text-fg-muted">{{ lim?.reset ?? t('admin.resetHint') }}</span>
              </span>
              <span v-if="busy === 'reset'" class="size-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              <ChevronRight v-else-if="!lim?.reset" class="size-5 text-fg-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
            </button>
            <button
              class="group flex w-full items-center gap-3 px-4 py-3.5 text-left text-danger transition hover:bg-bg-elev disabled:text-fg-muted disabled:hover:bg-transparent"
              :disabled="!!lim?.remove || busy !== null"
              @click="confirmDelete = true"
            >
              <UserX class="size-5" />
              <span class="flex-1">
                <span class="block font-medium">{{ t('admin.delete') }}</span>
                <span class="block text-xs" :class="lim?.remove ? 'text-fg-muted' : 'text-danger/80'">{{ lim?.remove ?? t('admin.deleteHint') }}</span>
              </span>
            </button>
          </div>
          <p v-if="current.builtin" class="flex items-center gap-1.5 px-1 text-xs text-fg-muted"><ShieldCheck class="size-3.5" /> {{ t('admin.builtin') }}</p>
          <p v-if="userError" class="px-1 text-sm text-danger" role="alert">{{ userError }}</p>
        </motion.div>
      </AnimatePresence>
    </Sheet>
  </main>
</template>
