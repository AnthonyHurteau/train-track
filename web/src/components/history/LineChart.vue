<script setup lang="ts">
/**
 * One series over time: 2px line, soft area, ≥8px markers, recessive grid,
 * crosshair + tooltip on hover/touch, and a screen-reader table.
 */
import { computed, ref, useId } from 'vue'
import { date as fmtDate, num, t } from '@/lib/i18n'
import { useElementSize } from '@vueuse/core'

export interface ChartPoint {
  t: number
  value: number
  label: string
}
const props = withDefaults(defineProps<{
    points: ChartPoint[]
    unit: string
    title: string
    height?: number
    format?: (v: number) => string
    /** The least between two ticks: 1 for reps, 5 for seconds (closer ones would read the same). */
    minStep?: number
    /** `format` says the unit itself (0:45). */
    unitless?: boolean
  }>(), {
  height: 200,
  minStep: 0,
  format: (v: number) => num(Math.round(v * 100) / 100),
})

/** For the area gradient's id (the title has spaces: no good in `url(#…)`). */
const uid = useId()
const box = ref<HTMLElement>()
const { width } = useElementSize(box)
const PAD = { l: 34, r: 12, t: 14, b: 26 }
const W = computed(() => Math.max(200, width.value))
const H = computed(() => props.height)

/** Rounded y ticks, 3–5 of them, from 0 when the data is near it. */
const yTicks = computed(() => {
  const vs = props.points.map((p) => p.value)
  let lo = Math.min(...vs)
  let hi = Math.max(...vs)
  if (lo === hi) [lo, hi] = [Math.max(0, lo - 1), hi + 1]
  const span = hi - lo
  const raw = span / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(props.minStep, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!)
  const start = Math.floor(lo / step) * step
  const end = Math.ceil(hi / step) * step
  const ticks: number[] = []
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v * 1000) / 1000)
  return ticks
})
const yMin = computed(() => yTicks.value[0]!)
const yMax = computed(() => yTicks.value.at(-1)!)
const tMin = computed(() => props.points[0]?.t ?? 0)
const tMax = computed(() => props.points.at(-1)?.t ?? 1)
const x = (t: number) => (tMax.value === tMin.value ? (PAD.l + W.value - PAD.r) / 2 : PAD.l + ((t - tMin.value) / (tMax.value - tMin.value)) * (W.value - PAD.l - PAD.r))
const y = (v: number) => PAD.t + (1 - (v - yMin.value) / (yMax.value - yMin.value || 1)) * (H.value - PAD.t - PAD.b)

const xy = computed(() => props.points.map((p) => ({ ...p, x: x(p.t), y: y(p.value) })))
const line = computed(() => xy.value.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(''))
const area = computed(() =>
  xy.value.length > 1 ? `${line.value}L${xy.value.at(-1)!.x},${H.value - PAD.b}L${xy.value[0]!.x},${H.value - PAD.b}Z` : '',
)
const date = (at: number, long = false) =>
  fmtDate(at * 1000, long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' })

const hover = ref<number | null>(null)
function move(e: PointerEvent) {
  const r = (e.currentTarget as SVGElement).getBoundingClientRect()
  const px = e.clientX - r.left
  let best = 0
  xy.value.forEach((p, i) => (Math.abs(p.x - px) < Math.abs(xy.value[best]!.x - px) ? (best = i) : 0))
  hover.value = xy.value.length ? best : null
}
const tip = computed(() => (hover.value === null ? null : xy.value[hover.value]))
const tipLeft = computed(() => (tip.value ? Math.min(Math.max(tip.value.x, 70), W.value - 70) : 0))
const lastIdx = computed(() => xy.value.length - 1)
/** The best value; on a tie, the latest session to reach it. */
const peak = computed(() => xy.value.reduce((b, p, i) => (p.value >= xy.value[b]!.value ? i : b), 0))
</script>

<template>
  <figure ref="box" class="relative select-none">
    <svg
      :width="W" :height="H" class="block touch-pan-y overflow-visible" role="img" :aria-label="title"
      @pointermove="move" @pointerdown="move" @pointerleave="hover = null"
    >
      <defs>
        <linearGradient :id="`area-${uid}`" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28" />
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
        </linearGradient>
      </defs>
      <g class="text-[10px]" fill="var(--fg-muted)">
        <template v-for="v in yTicks" :key="v">
          <line :x1="PAD.l" :x2="W - PAD.r" :y1="y(v)" :y2="y(v)" stroke="var(--border)" stroke-width="1" :stroke-dasharray="v === yMin ? '' : '2 4'" />
          <text :x="PAD.l - 8" :y="y(v) + 3" text-anchor="end" class="tabular">{{ format(v) }}</text>
        </template>
        <text :x="xy[0]?.x" :y="H - 6" :text-anchor="xy.length > 1 ? 'start' : 'middle'">{{ xy[0] && date(xy[0].t) }}</text>
        <text v-if="xy.length > 1" :x="xy[lastIdx]!.x" :y="H - 6" text-anchor="end">{{ date(xy[lastIdx]!.t) }}</text>
      </g>
      <path v-if="area" :d="area" :fill="`url(#area-${uid})`" />
      <!-- pathLength 1: the dash covers a line of any length (a fixed 2000 cut long ones short) -->
      <path :d="line" pathLength="1" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" class="chart-line" />
      <line v-if="tip" :x1="tip.x" :x2="tip.x" :y1="PAD.t" :y2="H - PAD.b" stroke="var(--fg-muted)" stroke-width="1" stroke-dasharray="3 3" />
      <circle
        v-for="(p, i) in xy" :key="p.t" :cx="p.x" :cy="p.y" :r="hover === i ? 6 : 4"
        fill="var(--accent)" stroke="var(--bg-elev)" stroke-width="2" class="transition-[r] duration-150"
      />
      <!-- Selective direct label: the peak. -->
      <text v-if="hover === null && xy.length > 1" :x="xy[peak]!.x" :y="xy[peak]!.y - 10" text-anchor="middle" class="tabular text-[11px] font-semibold" fill="var(--fg)">
        {{ format(xy[peak]!.value) }}{{ unitless ? '' : ` ${unit}` }}
      </text>
    </svg>
    <div
      v-if="tip"
      class="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-xl bg-fg px-3 py-1.5 text-xs whitespace-nowrap text-bg shadow-lg"
      :style="{ left: `${tipLeft}px` }"
    >
      <span class="font-semibold">{{ tip.label }}</span> · {{ date(tip.t, true) }}
    </div>
    <table class="sr-only">
      <caption>{{ title }}</caption>
      <thead><tr><th>{{ t('chart.date') }}</th><th>{{ unit }}</th></tr></thead>
      <tbody><tr v-for="p in points" :key="p.t"><td>{{ date(p.t, true) }}</td><td>{{ p.label }}</td></tr></tbody>
    </table>
  </figure>
</template>

<style scoped>
.chart-line {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: draw 1.1s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
@keyframes draw {
  to { stroke-dashoffset: 0; }
}
/* reduced motion: the line is there whole and fades in (no drawing along) */
@media (prefers-reduced-motion: reduce) {
  .chart-line { stroke-dasharray: none; stroke-dashoffset: 0; animation: chart-fade 0.4s ease-out both !important; }
}
@keyframes chart-fade {
  from { opacity: 0; }
}
</style>
