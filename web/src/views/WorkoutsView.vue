<script setup lang="ts">
import { ref } from 'vue'
import { motion } from 'motion-v'
import { ChevronRight, Clock, Plus, Repeat } from 'lucide-vue-next'
import { MAX_ROTATIONS } from '@/lib/rotations'
import KeyBadge from '@/components/KeyBadge.vue'
import RotationSheet from '@/components/editor/RotationSheet.vue'
import { useLibrary } from '@/stores/library'
import { estimateWorkoutMin, summarizeBlocks } from '@/lib/format'
import { t } from '@/lib/i18n'
import { shownWorkout, workoutName } from '@/lib/workout-text'
import UserMenu from '@/components/UserMenu.vue'

const lib = useLibrary()
const rotationOpen = ref(false)
/** The rotation the sheet edits; null = a new one. */
const editing = ref<string | null>(null)
const inRotation = (id: string) => lib.rotation.order.includes(id)
function openRotation(id: string | null) {
  editing.value = id
  rotationOpen.value = true
}
</script>

<template>
  <main class="mx-auto max-w-lg px-5 pt-6 pb-32">
    <header class="mb-6 flex items-center justify-between">
      <h1 class="font-display text-3xl font-bold tracking-tight">{{ t('nav.workouts') }}</h1>
      <div class="flex gap-2">
        <RouterLink
          to="/workouts/new"
          class="grid size-11 place-items-center rounded-2xl bg-surface text-fg ring-1 ring-border transition hover:ring-accent/50 active:scale-95"
          :aria-label="t('workouts.new')"
        >
          <Plus class="size-5" />
        </RouterLink>
        <UserMenu />
      </div>
    </header>

    <section class="mb-8" aria-labelledby="rotations-title">
      <div class="mb-3 flex items-center justify-between">
        <h2 id="rotations-title" class="text-sm font-medium tracking-wide text-fg-muted uppercase">
          {{ lib.rotations.rotations.length > 1 ? t('workouts.rotations') : t('home.rotation') }}
        </h2>
        <button
          v-if="lib.rotations.rotations.length && lib.rotations.rotations.length < MAX_ROTATIONS"
          class="inline-flex items-center gap-1 text-sm font-medium text-accent-ink transition active:scale-95"
          @click="openRotation(null)"
        >
          <Plus class="size-4" /> {{ t('rotation.new') }}
        </button>
      </div>
      <ul class="space-y-3">
        <li v-for="r in lib.rotations.rotations" :key="r.id">
          <button
            class="group flex w-full items-center gap-4 rounded-[28px] bg-bg-elev p-4 text-left ring-1 transition hover:ring-accent/40"
            :class="r.id === lib.rotations.active && lib.rotations.rotations.length > 1 ? 'ring-accent/50' : 'ring-border'"
            @click="openRotation(r.id)"
          >
            <span class="grid size-12 shrink-0 place-items-center rounded-2xl bg-surface text-accent-ink ring-1 ring-border"><Repeat class="size-5" /></span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-2 text-sm text-fg-muted">
                <span class="truncate">{{ r.name }}</span>
                <span v-if="r.id === lib.rotations.active && lib.rotations.rotations.length > 1" class="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent-ink">{{ t('workouts.active') }}</span>
              </span>
              <span class="flex flex-wrap items-center gap-x-1.5 font-display text-xl font-semibold">
                <template v-for="(id, i) in r.order" :key="i">
                  <span v-if="i" class="text-sm text-fg-muted">→</span>
                  <span :class="i === r.pointer && 'text-gradient'">{{ lib.workoutById.get(id)?.key }}<span v-if="i === r.pointer" class="sr-only"> ({{ t('home.nextUp') }})</span></span>
                </template>
              </span>
            </span>
            <ChevronRight class="size-5 shrink-0 text-fg-muted transition group-hover:translate-x-0.5" />
          </button>
        </li>
        <li v-if="!lib.rotations.rotations.length">
          <button
            class="group flex w-full items-center gap-4 rounded-[28px] bg-bg-elev p-4 text-left ring-1 ring-border transition hover:ring-accent/40"
            @click="openRotation(null)"
          >
            <span class="grid size-12 place-items-center rounded-2xl bg-surface text-accent-ink ring-1 ring-border"><Repeat class="size-5" /></span>
            <span class="flex-1">
              <span class="block text-sm text-fg-muted">{{ t('home.rotation') }}</span>
              <span class="block text-base text-fg-muted">{{ t('workouts.notSet') }}</span>
            </span>
            <ChevronRight class="size-5 text-fg-muted transition group-hover:translate-x-0.5" />
          </button>
        </li>
      </ul>
    </section>

    <ul class="space-y-3">
      <motion.li
        v-for="(w, i) in lib.workouts"
        :key="w.id"
        :initial="{ opacity: 0, y: 16 }"
        :animate="{ opacity: 1, y: 0 }"
        :transition="{ delay: i * 0.05, type: 'spring', stiffness: 260, damping: 26 }"
      >
        <RouterLink
          :to="`/workouts/${w.id}`"
          class="group flex items-center gap-4 rounded-[28px] bg-bg-elev p-4 ring-1 ring-border transition hover:ring-accent/40 active:scale-[0.99]"
        >
          <KeyBadge :letter="w.key" :muted="!inRotation(w.id)" />
          <div class="min-w-0 flex-1">
            <h2 class="truncate font-display text-lg font-semibold">{{ workoutName(w) }}</h2>
            <p class="truncate text-sm text-fg-muted">{{ shownWorkout(w).focus }}</p>
            <p class="mt-1.5 flex items-center gap-3 text-xs text-fg-muted">
              <span class="inline-flex items-center gap-1"><Clock class="size-3" /> ≈ {{ t('unit.min', { n: estimateWorkoutMin(w, lib.exerciseById) }) }}</span>
              <span>{{ summarizeBlocks(w) }}</span>
              <span v-if="w.status === 'draft'" class="rounded-full bg-accent/15 px-2 py-0.5 font-medium text-accent-ink">{{ t('status.draft') }}</span>
            </p>
          </div>
          <ChevronRight class="size-5 text-fg-muted transition group-hover:translate-x-0.5" />
        </RouterLink>
      </motion.li>
    </ul>

    <RotationSheet v-model:open="rotationOpen" :rotation-id="editing" />
  </main>
</template>
