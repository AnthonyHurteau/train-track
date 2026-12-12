<script setup lang="ts">
import { ref } from 'vue'
import { motion } from 'motion-v'
import { ChevronRight, Clock, Plus, Repeat } from 'lucide-vue-next'
import KeyBadge from '@/components/KeyBadge.vue'
import RotationSheet from '@/components/editor/RotationSheet.vue'
import { useLibrary } from '@/stores/library'
import { estimateWorkoutMin, summarizeBlocks } from '@/lib/format'
import UserMenu from '@/components/UserMenu.vue'

const lib = useLibrary()
const rotationOpen = ref(false)
const inRotation = (id: string) => lib.rotation.order.includes(id)
</script>

<template>
  <main class="mx-auto max-w-lg px-5 pt-6 pb-32">
    <header class="mb-6 flex items-center justify-between">
      <h1 class="font-display text-3xl font-bold tracking-tight">Workouts</h1>
      <div class="flex gap-2">
        <RouterLink
          to="/workouts/new"
          class="grid size-11 place-items-center rounded-2xl bg-surface text-fg ring-1 ring-border transition hover:ring-accent/50 active:scale-95"
          aria-label="New workout"
        >
          <Plus class="size-5" />
        </RouterLink>
        <UserMenu />
      </div>
    </header>

    <button
      class="group mb-6 flex w-full items-center gap-4 rounded-[28px] bg-bg-elev p-4 text-left ring-1 ring-border transition hover:ring-accent/40"
      @click="rotationOpen = true"
    >
      <span class="grid size-12 place-items-center rounded-2xl bg-surface text-accent ring-1 ring-border"><Repeat class="size-5" /></span>
      <span class="min-w-0 flex-1">
        <span class="block text-sm text-fg-muted">Rotation</span>
        <span class="flex items-center gap-1.5 font-display text-xl font-semibold">
          <template v-for="(id, i) in lib.rotation.order" :key="i">
            <span v-if="i" class="text-sm text-fg-muted">→</span>
            <span :class="i === lib.rotation.pointer && 'text-gradient'">{{ lib.workoutById.get(id)?.key }}</span>
          </template>
          <span v-if="!lib.rotation.order.length" class="text-base font-normal text-fg-muted">Not set</span>
        </span>
      </span>
      <ChevronRight class="size-5 text-fg-muted transition group-hover:translate-x-0.5" />
    </button>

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
            <h2 class="truncate font-display text-lg font-semibold">{{ w.name }}</h2>
            <p class="truncate text-sm text-fg-muted">{{ w.focus }}</p>
            <p class="mt-1.5 flex items-center gap-3 text-xs text-fg-muted">
              <span class="inline-flex items-center gap-1"><Clock class="size-3" /> ≈ {{ estimateWorkoutMin(w, lib.exerciseById) }} min</span>
              <span>{{ summarizeBlocks(w) }}</span>
              <span v-if="w.status === 'draft'" class="rounded-full bg-accent/15 px-2 py-0.5 font-medium text-accent">Draft</span>
            </p>
          </div>
          <ChevronRight class="size-5 text-fg-muted transition group-hover:translate-x-0.5" />
        </RouterLink>
      </motion.li>
    </ul>

    <RotationSheet v-model:open="rotationOpen" />
  </main>
</template>
