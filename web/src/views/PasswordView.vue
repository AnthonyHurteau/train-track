<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { motion } from 'motion-v'
import { ShieldCheck } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import TextField from '@/components/ui/TextField.vue'
import { useAuth } from '@/stores/auth'
import { ApiError } from '@/lib/api'
import { t } from '@/lib/i18n'

const auth = useAuth()
const router = useRouter()
const current = ref('')
const next = ref('')
const confirm = ref('')
const error = ref('')
const loading = ref(false)

const strength = computed(() => {
  const p = next.value
  let s = 0
  if (p.length >= 12) s++
  if (p.length >= 16) s++
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++
  return s
})
/** Shown once something is typed; an empty confirm still doesn't save. */
const mismatch = computed(() => confirm.value.length > 0 && confirm.value !== next.value)
const confirmed = computed(() => !!next.value && confirm.value === next.value)

/** Back where the user came from (the settings menu), or Home if they landed here directly. */
const cancel = () => (window.history.state?.back ? router.back() : router.replace('/'))

async function submit() {
  error.value = ''
  if (next.value.length < 12) return (error.value = t('password.short'))
  if (!confirmed.value) return
  loading.value = true
  try {
    await auth.changePassword(current.value, next.value)
    router.replace('/')
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : t('error.generic')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="ambient grid min-h-dvh place-items-center px-6 py-10">
    <motion.div class="w-full max-w-sm" :initial="{ opacity: 0, y: 20 }" :animate="{ opacity: 1, y: 0 }">
      <div class="mb-8 flex flex-col items-center text-center">
        <div class="mb-5 grid size-16 place-items-center rounded-3xl bg-surface ring-1 ring-border">
          <ShieldCheck class="size-8 text-accent-ink" />
        </div>
        <h1 class="font-display text-3xl font-bold tracking-tight">{{ t('password.title') }}</h1>
        <p class="mt-2 text-fg-muted">
          {{ auth.me?.mustChangePassword ? t('password.replace') : t('password.long') }}
        </p>
      </div>
      <form class="space-y-3" @submit.prevent="submit">
        <TextField v-model="current" :label="t('password.current')" type="password" autocomplete="current-password" />
        <TextField v-model="next" :label="t('password.new')" type="password" autocomplete="new-password" />
        <div class="flex gap-1.5 px-1" aria-hidden="true">
          <div
            v-for="i in 4"
            :key="i"
            class="h-1.5 flex-1 rounded-full transition-colors duration-300"
            :class="i <= strength ? (strength < 2 ? 'bg-danger' : strength < 4 ? 'bg-amber-400' : 'bg-emerald-500') : 'bg-border'"
          />
        </div>
        <TextField
          v-model="confirm"
          :label="t('password.confirm')"
          type="password"
          autocomplete="new-password"
          :error="mismatch ? t('password.mismatch') : ''"
        />
        <p v-if="error" class="px-1 text-sm text-danger" role="alert">{{ error }}</p>
        <Button type="submit" size="lg" class="mt-2 w-full" :loading="loading" :disabled="!current || !confirmed">
          {{ t('password.save') }}
        </Button>
        <Button v-if="!auth.me?.mustChangePassword" variant="ghost" class="w-full" @click="cancel">{{ t('action.cancel') }}</Button>
      </form>
    </motion.div>
  </main>
</template>
