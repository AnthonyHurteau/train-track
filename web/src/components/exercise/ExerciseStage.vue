<script setup lang="ts">
/** The exercise's animation on its card, with the camera toggle. Shared by the exercise page and the workout. */
import { computed, ref, watch } from 'vue'
import Segmented from '@/components/ui/Segmented.vue'
import ExerciseAnimation from '@/components/ExerciseAnimation.vue'
import { animationFor } from '@/animations'
import { DEFAULT_VIEWS, type View } from '@/lib/rig'
import type { Exercise, Tempo } from '@/lib/types'
import { t } from '@/lib/i18n'

const props = defineProps<{ exercise: Exercise; tempo?: Tempo; plates?: number[]; fixedKg?: number; noWeight?: boolean }>()
const animation = computed(() => animationFor(props.exercise))
const views = computed<View[]>(() => animation.value?.views ?? DEFAULT_VIEWS)
const camera = ref<View>('side')
watch(views, (v) => (camera.value = v[0] ?? 'side'), { immediate: true })
</script>

<template>
  <div class="relative overflow-hidden rounded-[28px] bg-bg-elev ring-1 ring-border">
    <div class="absolute inset-0 bg-[radial-gradient(circle_at_50%_120%,var(--glow),transparent_60%)]" />
    <div v-if="animation" class="relative mx-auto max-w-xs px-6 pt-4 pb-4">
      <ExerciseAnimation :key="camera" :spec="animation" :view="camera" :muscles="exercise.muscles" :tempo="tempo" :plates="plates" :fixed-kg="fixedKg" :no-weight="noWeight" />
      <div v-if="views.length > 1" class="mx-auto mt-3 max-w-48">
        <Segmented v-model="camera" :label="t('stage.camera')" :options="views.map((v) => ({ value: v, label: t(`view.${v}`) }))" />
      </div>
    </div>
    <div v-else class="relative grid aspect-[16/10] place-items-center">
      <p class="text-sm text-fg-muted">{{ t('stage.soon') }}</p>
    </div>
  </div>
</template>
