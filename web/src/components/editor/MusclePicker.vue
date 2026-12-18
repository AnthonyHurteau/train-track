<script setup lang="ts">
/** Tap a muscle to cycle: none → main → helps → none. */
import { groupLabel, MUSCLE_GROUPS, muscleLabel } from '@/lib/muscles'
import { t } from '@/lib/i18n'
import type { Muscle } from '@/lib/types'
import { cycleMuscle } from '@/lib/exercise-edit'

const model = defineModel<{ main: Muscle[]; helps: Muscle[] }>({ required: true })
const state = (m: Muscle) => (model.value.main.includes(m) ? 'main' : model.value.helps.includes(m) ? 'helps' : 'none')
</script>

<template>
  <div class="space-y-3">
    <div class="flex gap-4 px-1 text-xs text-fg-muted">
      <span class="inline-flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-accent" /> {{ t('muscles.main') }}</span>
      <span class="inline-flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-accent/30" /> {{ t('muscles.helps') }}</span>
      <span>{{ t('muscles.tapToCycle') }}</span>
    </div>
    <div v-for="g in MUSCLE_GROUPS" :key="g.id">
      <p class="mb-1.5 px-1 text-xs font-medium tracking-wide text-fg-muted uppercase">{{ groupLabel(g.id) }}</p>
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
          :aria-label="`${muscleLabel(m)}: ${t(`muscles.state.${state(m)}`)}`"
          @click="model = cycleMuscle(model, m)"
        >
          {{ muscleLabel(m) }}
        </button>
      </div>
    </div>
  </div>
</template>
