<script setup lang="ts">
/** Tap a muscle to cycle: none → main → helps → none. */
import { MUSCLE_GROUPS, MUSCLE_LABEL } from '@/lib/muscles'
import type { Muscle } from '@/lib/types'
import { cycleMuscle } from '@/lib/exercise-edit'

const model = defineModel<{ main: Muscle[]; helps: Muscle[] }>({ required: true })
const state = (m: Muscle) => (model.value.main.includes(m) ? 'main' : model.value.helps.includes(m) ? 'helps' : 'none')
</script>

<template>
  <div class="space-y-3">
    <div class="flex gap-4 px-1 text-xs text-fg-muted">
      <span class="inline-flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-accent" /> Main</span>
      <span class="inline-flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-accent/30" /> Helps</span>
      <span>Tap to cycle</span>
    </div>
    <div v-for="g in MUSCLE_GROUPS" :key="g.label">
      <p class="mb-1.5 px-1 text-xs font-medium tracking-wide text-fg-muted uppercase">{{ g.label }}</p>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="m in g.muscles"
          :key="m"
          type="button"
          class="rounded-full px-3 py-1.5 text-sm ring-1 transition-all duration-200 active:scale-95"
          :class="{
            'bg-gradient-accent font-medium text-white ring-transparent shadow-glow': state(m) === 'main',
            'bg-accent/15 text-accent-ink ring-accent/30': state(m) === 'helps',
            'bg-surface text-fg-muted ring-border hover:text-fg': state(m) === 'none',
          }"
          :aria-label="`${MUSCLE_LABEL[m]}: ${state(m)}`"
          @click="model = cycleMuscle(model, m)"
        >
          {{ MUSCLE_LABEL[m] }}
        </button>
      </div>
    </div>
  </div>
</template>
