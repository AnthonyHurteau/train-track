<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { usePreferredReducedMotion } from '@vueuse/core'
import { animate, motion } from 'motion-v'
import { ArrowRight, Sparkles } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import TextField from '@/components/ui/TextField.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import { useAuth } from '@/stores/auth'
import { ApiError } from '@/lib/api'
import { startDemo } from '@/lib/demo'
import { t } from '@/lib/i18n'

const auth = useAuth()
const router = useRouter()
const route = useRoute()
const username = ref('')
const password = ref('')
const error = ref('')
const loading = ref(false)
const form = ref<HTMLFormElement>()
const reduced = usePreferredReducedMotion()

/** A wrong try: the form shakes in place (no remount: focus and the keyboard stay), the cursor back in the password. */
async function refused() {
  password.value = ''
  await nextTick()
  form.value?.querySelector<HTMLInputElement>('input[type=password]')?.focus()
  if (form.value && reduced.value !== 'reduce') animate(form.value, { x: [0, -10, 10, -6, 6, 0] }, { duration: 0.4 })
}

async function submit() {
  error.value = ''
  loading.value = true
  try {
    await auth.login(username.value, password.value)
    const next = typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : '/'
    router.replace(auth.me?.mustChangePassword ? '/password' : next)
  } catch (e) {
    error.value =
      e instanceof ApiError && e.status === 429
        ? t('login.tooMany', { n: Math.ceil((e.retryAfter ?? 900) / 60) })
        : e instanceof ApiError && e.code === 'account_disabled'
          ? t('login.disabled')
          : t('login.wrong')
    void refused()
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="ambient relative grid min-h-dvh place-items-center px-6 py-10">
    <div class="absolute top-5 right-5"><ThemeToggle /></div>

    <motion.div
      class="w-full max-w-sm"
      :initial="{ opacity: 0, y: 24, filter: 'blur(8px)' }"
      :animate="{ opacity: 1, y: 0, filter: 'blur(0px)' }"
      :transition="{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }"
    >
      <div class="mb-10 flex flex-col items-center text-center">
        <motion.div
          class="mb-6 grid size-20 place-items-center rounded-[28px] bg-gradient-accent shadow-glow"
          :initial="{ scale: 0.6, rotate: -20 }"
          :animate="{ scale: 1, rotate: 0 }"
          :transition="{ type: 'spring', stiffness: 260, damping: 16, delay: 0.15 }"
        >
          <svg viewBox="0 0 48 48" class="size-11 text-white" fill="currentColor" aria-hidden="true">
            <rect x="3" y="18" width="6" height="12" rx="2" />
            <rect x="39" y="18" width="6" height="12" rx="2" />
            <rect x="9" y="13" width="6" height="22" rx="2" />
            <rect x="33" y="13" width="6" height="22" rx="2" />
            <rect x="15" y="22" width="18" height="4" rx="2" opacity=".85" />
          </svg>
        </motion.div>
        <h1 class="font-display text-4xl font-bold tracking-tight">Train <span class="text-gradient">Track</span></h1>
        <p class="mt-2 text-fg-muted">{{ t('login.tagline') }}</p>
      </div>

      <form ref="form" class="space-y-3" @submit.prevent="submit">
        <TextField v-model="username" :label="t('login.username')" autocomplete="username" />
        <TextField v-model="password" :label="t('login.password')" type="password" autocomplete="current-password" />
        <p v-if="error" class="px-1 text-sm text-danger" role="alert">{{ error }}</p>
        <Button type="submit" size="lg" class="mt-2 w-full" :loading="loading" :disabled="!username || !password">
          {{ t('login.signIn') }} <ArrowRight class="size-5" />
        </Button>
      </form>

      <div class="mt-8 flex items-center gap-3 text-xs text-fg-muted" aria-hidden="true">
        <span class="h-px flex-1 bg-border" /> {{ t('login.or') }} <span class="h-px flex-1 bg-border" />
      </div>
      <Button variant="secondary" size="lg" class="mt-4 w-full" @click="startDemo()">
        <Sparkles class="size-5 text-accent-ink" /> {{ t('settings.demoTry') }}
      </Button>
      <p class="mt-2 text-center text-xs text-fg-muted">{{ t('login.demoHint') }}</p>
    </motion.div>
  </main>
</template>
