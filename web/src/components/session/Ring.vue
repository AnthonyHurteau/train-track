<script setup lang="ts">
/** Circular progress with a gradient stroke and a glowing head. `progress` is 0..1 of time left. */
import { computed, useId } from 'vue'

const props = withDefaults(defineProps<{ progress: number; size?: number; stroke?: number }>(), { size: 240, stroke: 10 })
const id = useId()
const r = computed(() => 60 - props.stroke / 2 - 2)
const c = computed(() => 2 * Math.PI * r.value)
const p = computed(() => Math.min(1, Math.max(0, props.progress)))
const head = computed(() => {
  const a = -Math.PI / 2 + p.value * 2 * Math.PI
  return { x: 60 + r.value * Math.cos(a), y: 60 + r.value * Math.sin(a) }
})
</script>

<template>
  <div class="relative grid place-items-center" :style="{ width: `${size}px`, height: `${size}px` }">
    <!-- overflow-visible: the head's glow reaches past the box at 12, 3, 6 and 9 o'clock. -->
    <svg viewBox="0 0 120 120" class="absolute inset-0 size-full overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient :id="`g${id}`" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="var(--accent)" />
          <stop offset="100%" stop-color="var(--accent-2)" />
        </linearGradient>
        <filter :id="`f${id}`" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.5" />
        </filter>
      </defs>
      <circle cx="60" cy="60" :r="r" fill="none" stroke="var(--border)" :stroke-width="stroke" opacity="0.7" />
      <circle
        cx="60" cy="60" :r="r" fill="none" :stroke="`url(#g${id})`" :stroke-width="stroke" stroke-linecap="round"
        :stroke-dasharray="c" :stroke-dashoffset="c * (1 - p)" transform="rotate(-90 60 60)"
      />
      <g v-if="p > 0.005">
        <circle :cx="head.x" :cy="head.y" :r="stroke * 0.9" fill="var(--accent)" :filter="`url(#f${id})`" opacity="0.8" />
        <circle :cx="head.x" :cy="head.y" :r="stroke * 0.32" fill="white" />
      </g>
    </svg>
    <div class="relative text-center"><slot /></div>
  </div>
</template>
