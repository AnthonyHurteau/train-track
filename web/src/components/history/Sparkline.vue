<script setup lang="ts">
/**
 * A tiny trend line for a list row: 2px line, soft area, the latest value marked. Decorative: the row's
 * text says the same thing, so it is hidden from screen readers.
 */
import { computed, useId } from 'vue'

const props = withDefaults(defineProps<{ values: number[]; width?: number; height?: number }>(), { width: 76, height: 30 })
const uid = useId()
/** Room for the end marker (r 4 + its 2px ring). */
const PAD = 5

const xy = computed(() => {
  const vs = props.values
  let lo = Math.min(...vs)
  let hi = Math.max(...vs)
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1]
  const w = props.width - 2 * PAD
  const h = props.height - 2 * PAD
  return vs.map((v, i) => ({
    x: PAD + (vs.length > 1 ? (i / (vs.length - 1)) * w : w / 2),
    y: PAD + (1 - (v - lo) / (hi - lo)) * h,
  }))
})
const line = computed(() => xy.value.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(''))
const area = computed(() => `${line.value}L${xy.value.at(-1)!.x.toFixed(1)},${props.height}L${xy.value[0]!.x.toFixed(1)},${props.height}Z`)
const end = computed(() => xy.value.at(-1)!)
</script>

<template>
  <svg v-if="values.length > 1" :width="width" :height="height" class="block shrink-0 overflow-visible" aria-hidden="true">
    <defs>
      <linearGradient :id="`spark-${uid}`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.22" />
        <stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
      </linearGradient>
    </defs>
    <path :d="area" :fill="`url(#spark-${uid})`" class="spark-fade" />
    <path :d="line" pathLength="1" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" class="spark-line" />
    <circle :cx="end.x" :cy="end.y" r="4" fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="2" class="spark-dot" />
  </svg>
</template>

<style scoped>
.spark-line {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: draw 0.9s cubic-bezier(0.22, 1, 0.36, 1) 0.1s forwards;
}
.spark-fade {
  opacity: 0;
  animation: fade 0.6s ease-out 0.35s forwards;
}
.spark-dot {
  transform-box: fill-box;
  transform-origin: center;
  scale: 0;
  animation: pop 0.45s var(--ease-spring) 0.75s forwards;
}
@keyframes draw { to { stroke-dashoffset: 0; } }
@keyframes fade { to { opacity: 1; } }
@keyframes pop { to { scale: 1; } }
@media (prefers-reduced-motion: reduce) {
  .spark-line, .spark-fade, .spark-dot { animation: none; stroke-dashoffset: 0; opacity: 1; scale: 1; }
}
</style>
