<script setup lang="ts">
/** How to do the exercise: animation at the workout's tempo, description, cues, muscles. */
import { t } from '@/lib/i18n'
import MuscleMap from '@/components/MuscleMap.vue'
import MuscleChips from '@/components/MuscleChips.vue'
import ExerciseStage from './ExerciseStage.vue'
import type { Exercise, Tempo } from '@/lib/types'
import { shownCues, shownDescription } from '@/lib/exercise-text'

/** `level`: the heading level of its section titles (3 under a sheet's title, 2 right under a page's h1). */
withDefaults(defineProps<{ exercise: Exercise; tempo?: Tempo; plates?: number[]; fixedKg?: number; noWeight?: boolean; level?: 2 | 3 }>(), { level: 3 })
</script>

<template>
  <div class="space-y-5">
    <ExerciseStage :exercise="exercise" :tempo="tempo" :plates="plates" :fixed-kg="fixedKg" :no-weight="noWeight" />
    <p v-if="shownDescription(exercise)" class="leading-relaxed">{{ shownDescription(exercise) }}</p>
    <ul v-if="shownCues(exercise).length" class="space-y-2">
      <li v-for="c in shownCues(exercise)" :key="c" class="flex gap-3 rounded-2xl bg-surface px-4 py-3 text-sm ring-1 ring-border">
        <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-gradient-accent" />{{ c }}
      </li>
    </ul>
    <section>
      <component :is="`h${level}`" class="mb-2 text-sm font-medium tracking-wide text-fg-muted uppercase">{{ t('muscles') }}</component>
      <div class="rounded-[24px] bg-surface p-4 ring-1 ring-border">
        <MuscleMap :main="exercise.muscles.main" :helps="exercise.muscles.helps" />
      </div>
      <MuscleChips :main="exercise.muscles.main" :helps="exercise.muscles.helps" size="md" class="mt-3" />
    </section>
  </div>
</template>
