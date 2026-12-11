<script setup lang="ts">
import { computed } from 'vue'
import { motion } from 'motion-v'
import { Play, LogOut, Flame } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import { useAuth } from '@/stores/auth'
import { useRouter } from 'vue-router'

const auth = useAuth()
const router = useRouter()

// Phase 1 placeholder: rotation comes from the API in Phase 2.
const rotation = [
  { key: 'A', name: 'Upper body · Push', focus: 'Chest · Shoulders · Triceps' },
  { key: 'B', name: 'Legs & Core', focus: 'Quads · Glutes · Hamstrings' },
  { key: 'C', name: 'Upper body · Pull', focus: 'Back · Biceps · Rear delts' },
  { key: 'B', name: 'Legs & Core', focus: 'Quads · Glutes · Hamstrings' },
]
const nextUp = computed(() => rotation[0]!)

const greeting = computed(() => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
})

async function logout() {
  await auth.logout()
  router.replace('/login')
}
</script>

<template>
  <main class="ambient mx-auto min-h-dvh max-w-lg px-5 pt-6 pb-safe">
    <header class="mb-8 flex items-center justify-between">
      <div>
        <p class="text-sm text-fg-muted">{{ greeting }}</p>
        <h1 class="font-display text-2xl font-bold capitalize">{{ auth.me?.username }}</h1>
      </div>
      <div class="flex gap-2">
        <ThemeToggle />
        <button
          class="grid size-11 place-items-center rounded-2xl text-fg-muted ring-1 ring-border transition hover:text-fg"
          aria-label="Sign out"
          @click="logout"
        >
          <LogOut class="size-5" />
        </button>
      </div>
    </header>

    <motion.section
      class="relative overflow-hidden rounded-[32px] bg-bg-elev p-6 ring-1 ring-border"
      :initial="{ opacity: 0, y: 30, scale: 0.97 }"
      :animate="{ opacity: 1, y: 0, scale: 1 }"
      :transition="{ type: 'spring', stiffness: 200, damping: 22 }"
    >
      <div class="absolute -top-24 -right-24 size-64 rounded-full bg-gradient-accent opacity-20 blur-3xl" />
      <p class="flex items-center gap-1.5 text-sm font-medium text-accent"><Flame class="size-4" /> Next up</p>
      <div class="mt-3 flex items-end gap-4">
        <span class="font-display text-8xl leading-none font-bold text-gradient">{{ nextUp.key }}</span>
        <div class="pb-2">
          <h2 class="font-display text-2xl font-semibold">{{ nextUp.name }}</h2>
          <p class="text-sm text-fg-muted">{{ nextUp.focus }}</p>
        </div>
      </div>
      <Button size="lg" class="mt-6 w-full"><Play class="size-5 fill-current" /> Start workout</Button>
    </motion.section>

    <section class="mt-8">
      <h3 class="mb-3 text-sm font-medium tracking-wide text-fg-muted uppercase">Rotation</h3>
      <div class="flex gap-3">
        <motion.div
          v-for="(w, i) in rotation"
          :key="i"
          class="flex flex-1 flex-col items-center rounded-2xl py-4 ring-1"
          :class="i === 0 ? 'bg-surface ring-accent/60' : 'ring-border'"
          :initial="{ opacity: 0, y: 12 }"
          :animate="{ opacity: 1, y: 0 }"
          :transition="{ delay: 0.15 + i * 0.06 }"
        >
          <span class="font-display text-2xl font-bold" :class="i === 0 && 'text-gradient'">{{ w.key }}</span>
          <span class="mt-0.5 text-[11px] text-fg-muted">Day {{ i + 1 }}</span>
        </motion.div>
      </div>
    </section>
  </main>
</template>
