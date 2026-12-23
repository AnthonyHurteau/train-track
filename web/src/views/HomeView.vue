<script setup lang="ts">
import { radioKey, radioTab } from '@/lib/radio'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { motion } from 'motion-v'
import { ChevronRight, Clock, Flame, Play, Plus, Repeat } from 'lucide-vue-next'
import EmptyState from '@/components/ui/EmptyState.vue'
import { useTraining } from '@/stores/training'
import Button from '@/components/ui/Button.vue'
import UserMenu from '@/components/UserMenu.vue'
import KeyBadge from '@/components/KeyBadge.vue'
import { useAuth } from '@/stores/auth'
import { useLibrary } from '@/stores/library'
import { estimateWorkoutMin } from '@/lib/format'
import { useStartWorkout } from '@/lib/start'
import WeekGoal from '@/components/WeekGoal.vue'
import { defaultGoal, weeklyGoal } from '@/lib/goal'
import { t } from '@/lib/i18n'
import { shownWorkout, workoutName } from '@/lib/workout-text'

const auth = useAuth()
const lib = useLibrary()
const router = useRouter()

const next = computed(() => lib.nextWorkout)
const minutes = computed(() => (next.value ? estimateWorkoutMin(next.value, lib.exerciseById) : 0))
const exerciseCount = computed(() => {
  const ids = new Set(next.value?.blocks.flatMap((b) => b.items.map((i) => i.exerciseId)))
  return ids.size
})
const addons = computed(() => next.value?.addons.map((id) => lib.workoutById.get(id)).filter((w) => !!w) ?? [])
const rotation = computed(() => lib.rotation.order.map((id) => lib.workoutById.get(id)))
const switchError = ref('')
let switches = 0
async function switchRotation(id: string) {
  const n = ++switches
  switchError.value = ''
  try {
    await lib.setActiveRotation(id)
  } catch {
    // a switch made since supersedes this one: its own outcome is what's shown
    if (n === switches) switchError.value = t('home.switchFailed')
  }
}

const greeting = computed(() => {
  const h = new Date().getHours()
  return t(h < 12 ? 'home.morning' : h < 18 ? 'home.afternoon' : 'home.evening')
})

const training = useTraining()
const { starting, start } = useStartWorkout()
const resume = computed(() => (training.active && !starting.value ? training.workout : undefined))

/** The week against the goal (set in the menu; else the rotation's length): once the history is in. */
const goal = computed(() => weeklyGoal.value ?? defaultGoal(lib.rotation.order.length))
onMounted(() => training.loadLogs().catch(() => {}))
</script>

<template>
  <main class="mx-auto max-w-lg px-5 pt-6 pb-32">
    <header class="mb-8 flex items-center justify-between">
      <div>
        <p class="text-sm text-fg-muted">{{ greeting }}</p>
        <h1 class="font-display text-2xl font-bold capitalize">{{ auth.me?.username }}</h1>
      </div>
      <UserMenu />
    </header>

    <motion.button
      v-if="resume"
      class="mb-4 flex w-full items-center gap-3 rounded-3xl bg-gradient-accent p-4 text-left text-white shadow-glow"
      :initial="{ opacity: 0, y: -10 }"
      :animate="{ opacity: 1, y: 0 }"
      @click="router.push('/session')"
    >
      <span class="relative grid size-10 place-items-center rounded-2xl bg-white/20"><Play class="size-5 fill-current" /></span>
      <span class="flex-1">
        <span class="block font-semibold">{{ t('home.resume', { key: resume.key, name: workoutName(resume) }) }}</span>
        <span class="block text-sm opacity-85">{{ t('home.setsDone', { n: training.active!.index, total: training.steps.length }) }}</span>
      </span>
      <ChevronRight class="size-5" />
    </motion.button>

    <motion.section
      v-if="next"
      class="relative overflow-hidden rounded-[32px] bg-bg-elev p-6 ring-1 ring-border"
      :initial="{ opacity: 0, y: 30, scale: 0.97 }"
      :animate="{ opacity: 1, y: 0, scale: 1 }"
      :transition="{ type: 'spring', stiffness: 200, damping: 22 }"
    >
      <div class="absolute -top-24 -right-24 size-64 rounded-full bg-gradient-accent opacity-20 blur-3xl" />
      <p class="flex items-center gap-1.5 text-sm font-medium text-accent-ink"><Flame class="size-4" /> {{ t('home.nextUp') }}</p>
      <RouterLink :to="`/workouts/${next.id}`" class="group mt-3 flex items-end gap-4">
        <span class="font-display text-8xl leading-none font-bold text-gradient">{{ next.key }}</span>
        <div class="min-w-0 flex-1 pb-2">
          <h2 class="font-display text-2xl font-semibold">{{ workoutName(next) }}</h2>
          <p class="truncate text-sm text-fg-muted">{{ shownWorkout(next).focus }}</p>
        </div>
        <ChevronRight class="mb-3 size-5 text-fg-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
      </RouterLink>
      <div class="mt-5 flex flex-wrap gap-2 text-sm text-fg-muted">
        <span class="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 ring-1 ring-border">
          <Clock class="size-3.5" /> ≈ {{ t('unit.min', { n: minutes }) }}
        </span>
        <span class="rounded-full bg-surface px-3 py-1 ring-1 ring-border">{{ t('home.exercises', { n: exerciseCount }) }}</span>
        <span v-for="a in addons" :key="a.id" class="inline-flex items-center gap-1 rounded-full bg-surface px-3 py-1 ring-1 ring-border">
          <Plus class="size-3.5" /> {{ workoutName(a) }}
        </span>
      </div>
      <Button size="lg" class="mt-6 w-full" @click="start(next.id)"><Play class="size-5 fill-current" /> {{ t('home.start') }}</Button>
    </motion.section>

    <section v-else class="rounded-[32px] bg-bg-elev ring-1 ring-border">
      <EmptyState :icon="Repeat" :title="t('home.emptyTitle')" :body="t('home.emptyBody')">
        <RouterLink to="/workouts" class="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-surface font-semibold ring-1 ring-border transition hover:ring-accent/50 active:scale-[0.97]">
          {{ t('home.setUp') }} <ChevronRight class="size-4" aria-hidden="true" />
        </RouterLink>
      </EmptyState>
    </section>

    <WeekGoal v-if="training.logsLoaded" class="mt-4" :logs="training.logs" :goal="goal" />

    <section v-if="rotation.length" class="mt-8">
      <div class="mb-3 flex items-baseline justify-between">
        <h3 class="text-sm font-medium tracking-wide text-fg-muted uppercase">{{ t('home.rotation') }}</h3>
        <RouterLink to="/workouts" class="text-sm font-medium text-accent-ink">{{ t('action.edit') }}</RouterLink>
      </div>
      <div v-if="lib.rotations.rotations.length > 1" class="-mx-5 mb-3 flex gap-2 overflow-x-auto px-5 pb-1" role="radiogroup" :aria-label="t('home.activeRotation')" @keydown="radioKey($event, () => {}, { manual: true })">
        <button
          v-for="(r, i) in lib.rotations.rotations"
          :key="r.id"
          role="radio"
          :aria-checked="r.id === lib.rotations.active"
          :tabindex="radioTab(i, lib.rotations.rotations.findIndex((x) => x.id === lib.rotations.active))"
          class="shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition active:scale-95"
          :class="r.id === lib.rotations.active ? 'bg-gradient-accent text-white ring-transparent' : 'bg-surface text-fg-muted ring-border hover:text-fg'"
          @click="switchRotation(r.id)"
        >
          {{ r.name }}
        </button>
      </div>
      <p v-if="switchError" class="mb-3 text-sm text-danger" role="alert">{{ switchError }}</p>
      <div class="flex gap-3">
        <motion.div
          v-for="(w, i) in rotation"
          :key="`${lib.rotation.id}-${i}`"
          class="flex flex-1 flex-col items-center rounded-2xl py-4 ring-1"
          :class="i === lib.rotation.pointer ? 'bg-surface ring-accent/60' : 'ring-border'"
          :initial="{ opacity: 0, y: 12 }"
          :animate="{ opacity: 1, y: 0 }"
          :transition="{ delay: 0.15 + i * 0.06 }"
        >
          <span class="font-display text-2xl font-bold" :class="i === lib.rotation.pointer && 'text-gradient'">{{ w?.key ?? '?' }}</span>
          <span class="mt-0.5 text-[11px] text-fg-muted">{{ t('home.day', { n: i + 1 }) }}</span>
          <!-- the colour marks the next one; this says it -->
          <span v-if="i === lib.rotation.pointer" class="sr-only">{{ t('home.nextUp') }}</span>
        </motion.div>
      </div>
    </section>
  </main>
</template>
