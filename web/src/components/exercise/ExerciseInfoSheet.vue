<script setup lang="ts">
/** How to do the exercise, without leaving the workout: animation at the workout's tempo, cues, muscles. */
import Sheet from '@/components/ui/Sheet.vue'
import MuscleMap from '@/components/MuscleMap.vue'
import MuscleChips from '@/components/MuscleChips.vue'
import ExerciseStage from './ExerciseStage.vue'
import type { Exercise, Tempo } from '@/lib/types'

defineProps<{ exercise: Exercise; tempo?: Tempo; plates?: number[]; fixedKg?: number }>()
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <Sheet v-model:open="open" :title="exercise.name" description="How to do it">
    <div class="space-y-5 pb-4">
      <ExerciseStage :exercise="exercise" :tempo="tempo" :plates="plates" :fixed-kg="fixedKg" />
      <p v-if="exercise.description" class="leading-relaxed">{{ exercise.description }}</p>
      <ul v-if="exercise.cues.length" class="space-y-2">
        <li v-for="c in exercise.cues" :key="c" class="flex gap-3 rounded-2xl bg-surface px-4 py-3 text-sm ring-1 ring-border">
          <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-gradient-accent" />{{ c }}
        </li>
      </ul>
      <section>
        <h3 class="mb-2 text-sm font-medium tracking-wide text-fg-muted uppercase">Muscles</h3>
        <div class="rounded-[24px] bg-surface p-4 ring-1 ring-border">
          <MuscleMap :main="exercise.muscles.main" :helps="exercise.muscles.helps" />
        </div>
        <MuscleChips :main="exercise.muscles.main" :helps="exercise.muscles.helps" size="md" class="mt-3" />
      </section>
    </div>
  </Sheet>
</template>
