<script setup lang="ts">
/** 0–5 effort scale on a green → red track. Tap, drag or use the arrow keys. */
import { computed, ref } from 'vue'
import { DIFFICULTY_GRADIENT, difficultyColor as color, difficultyLabel, difficultyTextColor } from '@/lib/difficulty'
import { t } from '@/lib/i18n'

const model = defineModel<number>({ required: true })
const track = ref<HTMLElement>()
const dragging = ref(false)

const pct = computed(() => (model.value / 5) * 100)

function fromPointer(e: PointerEvent) {
  const r = track.value!.getBoundingClientRect()
  model.value = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * 5)
}
function down(e: PointerEvent) {
  dragging.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  fromPointer(e)
}
function key(e: KeyboardEvent) {
  const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0
  if (!d) return
  e.preventDefault()
  model.value = Math.min(5, Math.max(0, model.value + d))
}
</script>

<template>
  <div class="rounded-2xl bg-surface px-4 pt-3 pb-4 ring-1 ring-border">
    <div class="mb-3 flex items-baseline justify-between">
      <span class="text-sm font-medium text-fg-muted">{{ t('difficulty') }}</span>
      <Transition mode="out-in" enter-active-class="motion-fade transition duration-200" enter-from-class="opacity-0 motion-safe:translate-y-1" leave-active-class="motion-fade transition duration-100" leave-to-class="opacity-0">
        <span :key="model" class="font-display text-sm font-semibold" :style="{ color: difficultyTextColor(model) }">
          {{ model }} · {{ difficultyLabel(model) }}
        </span>
      </Transition>
    </div>
    <div
      ref="track"
      role="slider"
      tabindex="0"
      :aria-label="t('difficulty')"
      aria-valuemin="0"
      aria-valuemax="5"
      :aria-valuenow="model"
      :aria-valuetext="difficultyLabel(model)"
      class="relative mx-3 h-8 cursor-pointer touch-none select-none"
      @pointerdown="down"
      @pointermove="dragging && fromPointer($event)"
      @pointerup="dragging = false"
      @pointercancel="dragging = false"
      @keydown="key"
    >
      <div
        class="absolute inset-x-[-12px] top-1/2 h-2.5 -translate-y-1/2 rounded-full opacity-90"
        :style="{ background: DIFFICULTY_GRADIENT }"
      />
      <span
        v-for="i in 6"
        :key="i"
        class="absolute top-1/2 size-1.5 -translate-1/2 rounded-full bg-white/70"
        :style="{ left: `${((i - 1) / 5) * 100}%` }"
      />
      <span
        class="absolute top-1/2 size-8 -translate-1/2 rounded-full bg-white shadow-lg ring-4 transition-[left,box-shadow] duration-300 ease-[var(--ease-spring)]"
        :class="dragging && 'scale-110'"
        :style="{ left: `${pct}%`, '--tw-ring-color': color(model), boxShadow: `0 6px 20px -4px ${color(model)}` }"
      />
    </div>
  </div>
</template>
