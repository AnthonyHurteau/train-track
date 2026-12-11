<script setup lang="ts">
/** Big-tap numeric stepper. Hold a button to repeat. */
import { computed, onBeforeUnmount } from 'vue'
import { Minus, Plus } from 'lucide-vue-next'

const props = withDefaults(defineProps<{ label: string; min?: number; max?: number; step?: number; suffix?: string }>(), {
  min: 0,
  max: 999,
  step: 1,
  suffix: '',
})
const model = defineModel<number>({ required: true })
const atMin = computed(() => model.value <= props.min)
const atMax = computed(() => model.value >= props.max)

let timer: ReturnType<typeof setTimeout> | undefined
function bump(dir: 1 | -1) {
  model.value = Math.min(props.max, Math.max(props.min, model.value + dir * props.step))
}
function hold(dir: 1 | -1) {
  bump(dir)
  let delay = 380
  const tick = () => {
    bump(dir)
    delay = Math.max(60, delay * 0.8)
    timer = setTimeout(tick, delay)
  }
  timer = setTimeout(tick, delay)
}
function release() {
  clearTimeout(timer)
}
onBeforeUnmount(release)
</script>

<template>
  <div class="flex items-center justify-between gap-3 rounded-2xl bg-surface p-1.5 pl-4 ring-1 ring-border">
    <span class="text-sm font-medium text-fg-muted">{{ label }}</span>
    <div class="flex items-center gap-1">
      <button
        type="button"
        class="grid size-10 place-items-center rounded-xl text-fg transition active:scale-90 disabled:opacity-30"
        :disabled="atMin"
        :aria-label="`Decrease ${label}`"
        @pointerdown.prevent="hold(-1)"
        @pointerup="release"
        @pointerleave="release"
        @keydown.enter.prevent="bump(-1)"
        @keydown.space.prevent="bump(-1)"
      >
        <Minus class="size-4" />
      </button>
      <output class="tabular min-w-14 text-center font-display text-lg font-semibold" aria-live="polite">
        {{ model }}<span v-if="suffix" class="ml-0.5 text-xs font-normal text-fg-muted">{{ suffix }}</span>
      </output>
      <button
        type="button"
        class="grid size-10 place-items-center rounded-xl text-fg transition active:scale-90 disabled:opacity-30"
        :disabled="atMax"
        :aria-label="`Increase ${label}`"
        @pointerdown.prevent="hold(1)"
        @pointerup="release"
        @pointerleave="release"
        @keydown.enter.prevent="bump(1)"
        @keydown.space.prevent="bump(1)"
      >
        <Plus class="size-4" />
      </button>
    </div>
  </div>
</template>
