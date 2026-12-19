<script setup lang="ts">
/**
 * Weekly volume, the last eight weeks: one bar per Monday week (rounded data end on the baseline, a gap
 * between bars, this week in accent, the weeks before in a quiet grey), the week's total up top against the week before, a tooltip
 * per bar on hover/tap, and a screen-reader table. Bodyweight-only training has no kg volume: then the
 * bars count sets.
 */
import { computed, ref } from 'vue'
import { useElementSize } from '@vueuse/core'
import { TrendingDown, TrendingUp } from 'lucide-vue-next'
import type { WeekVolume } from '@/lib/history'
import { date as fmtDate, num, t } from '@/lib/i18n'

const props = withDefaults(defineProps<{ weeks: WeekVolume[]; height?: number }>(), { height: 132 })

const byKg = computed(() => props.weeks.some((w) => w.volumeKg > 0))
const valueOf = (w: WeekVolume) => (byKg.value ? w.volumeKg : w.sets)
const fmt = (v: number) => (byKg.value ? `${num(v, { maximumFractionDigits: 0 })} kg` : t('history.sets', { n: v }))
/** The peak's label: kg past a thousand short, the language's way ("1.2K" / "1,2 k"). */
const short = (v: number) => (byKg.value && v >= 1000 ? num(v, { notation: 'compact', maximumFractionDigits: 1 }) : num(v))

const box = ref<HTMLElement>()
const { width } = useElementSize(box)
const W = computed(() => Math.max(200, width.value))
const PAD = { l: 0, r: 0, t: 18, b: 22 }
const plotH = computed(() => props.height - PAD.t - PAD.b)
const max = computed(() => Math.max(1, ...props.weeks.map(valueOf)))
const slot = computed(() => (W.value - PAD.l - PAD.r) / Math.max(1, props.weeks.length))
const barW = computed(() => Math.max(6, Math.min(28, slot.value * 0.62)))

const bars = computed(() =>
  props.weeks.map((w, i) => {
    const v = valueOf(w)
    const h = v > 0 ? Math.max(4, (v / max.value) * plotH.value) : 0
    const cx = PAD.l + slot.value * (i + 0.5)
    return { w, v, h, cx, x: cx - barW.value / 2, y: PAD.t + plotH.value - h }
  }),
)
/** A bar with its top corners rounded (4px), flat on the baseline. */
function barPath(b: { x: number; y: number; h: number }) {
  const r = Math.min(4, b.h, barW.value / 2)
  const x2 = b.x + barW.value
  const base = b.y + b.h
  return `M${b.x},${base}V${b.y + r}Q${b.x},${b.y} ${b.x + r},${b.y}H${x2 - r}Q${x2},${b.y} ${x2},${b.y + r}V${base}Z`
}

const date = (d: Date) => fmtDate(d, { day: 'numeric', month: 'short' })
const weekLabel = (i: number) => (i === props.weeks.length - 1 ? t('week.title') : i === props.weeks.length - 2 ? t('volume.lastWeek') : t('volume.weekOf', { date: date(props.weeks[i]!.start) }))

const now = computed(() => props.weeks.at(-1))
const prev = computed(() => props.weeks.at(-2))
/** This week against last week, in percent; null when last week was empty. */
const change = computed(() => {
  if (!now.value || !prev.value || !valueOf(prev.value)) return null
  return Math.round(((valueOf(now.value) - valueOf(prev.value)) / valueOf(prev.value)) * 100)
})
const peak = computed(() => bars.value.reduce((b, x, i) => (x.v > bars.value[b]!.v ? i : b), 0))

const hover = ref<number | null>(null)
const tip = computed(() => (hover.value === null ? null : bars.value[hover.value]))
const tipLeft = computed(() => (tip.value ? Math.min(Math.max(tip.value.cx, 70), W.value - 70) : 0))
</script>

<template>
  <div class="rounded-[24px] bg-bg-elev p-4 ring-1 ring-border">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="text-sm text-fg-muted">{{ t('volume.title') }}</p>
        <p class="tabular mt-0.5 font-display text-2xl font-bold">{{ now ? fmt(valueOf(now)) : '–' }}</p>
      </div>
      <div v-if="change !== null" class="shrink-0 pt-0.5 text-right whitespace-nowrap" data-change>
        <p class="tabular flex items-center justify-end gap-1 text-sm font-semibold">
          <component :is="change >= 0 ? TrendingUp : TrendingDown" class="size-4" :class="change >= 0 ? 'text-accent-ink' : 'text-fg-muted'" aria-hidden="true" />
          {{ change >= 0 ? '+' : '−' }}{{ num(Math.abs(change) / 100, { style: 'percent' }) }}
        </p>
        <p class="text-xs text-fg-muted">{{ t('volume.vsLast') }}</p>
      </div>
    </div>
    <p class="text-xs text-fg-muted">
      <template v-if="now && byKg">{{ t('history.sets', { n: now.sets }) }} · </template>{{ t('volume.sessionsThisWeek', { n: now?.sessions ?? 0 }) }}
    </p>

    <figure ref="box" class="relative mt-3 select-none">
      <svg
        :width="W" :height="height" class="block touch-pan-y overflow-visible" role="img"
        :aria-label="t('volume.label', { n: weeks.length })"
        @pointerleave="hover = null"
      >
        <line :x1="0" :x2="W" :y1="PAD.t + plotH" :y2="PAD.t + plotH" stroke="var(--border)" stroke-width="1" />
        <g v-for="(b, i) in bars" :key="b.w.start.getTime()">
          <path
            v-if="b.h"
            :d="barPath(b)"
            :fill="i === bars.length - 1 ? 'var(--accent)' : `color-mix(in oklch, var(--fg-muted) ${hover === i ? 70 : 42}%, transparent)`"
            class="bar transition-[fill] duration-150"
            :style="{ animationDelay: `${i * 45}ms` }"
            data-bar
          />
          <!-- Empty week: a stub on the baseline, so the gap reads as "nothing", not missing data. -->
          <rect v-else :x="b.x" :y="PAD.t + plotH - 2" :width="barW" height="2" rx="1" fill="var(--border)" />
          <!-- Hit target: the whole column, taller and wider than the bar. -->
          <rect
            :x="b.cx - slot / 2" :y="0" :width="slot" :height="height" fill="transparent"
            @pointerenter="hover = i" @pointerdown="hover = i"
          />
        </g>
        <!-- Selective direct label: the peak week. -->
        <text
          v-if="hover === null && bars[peak]!.v > 0"
          :x="bars[peak]!.cx" :y="bars[peak]!.y - 6" text-anchor="middle" class="tabular text-[10px] font-semibold" fill="var(--fg)"
        >
          {{ short(bars[peak]!.v) }}
        </text>
        <g class="text-[10px]" fill="var(--fg-muted)">
          <text v-if="bars[0]" :x="bars[0].x" :y="height - 6">{{ date(bars[0].w.start) }}</text>
          <text v-if="bars.length > 1" :x="bars.at(-1)!.x + barW" :y="height - 6" text-anchor="end">{{ t('week.title') }}</text>
        </g>
      </svg>
      <div
        v-if="tip"
        class="pointer-events-none absolute top-0 z-10 -translate-x-1/2 -translate-y-full rounded-xl bg-fg px-3 py-1.5 text-xs whitespace-nowrap text-bg shadow-lg"
        :style="{ left: `${tipLeft}px` }"
      >
        <span class="font-semibold">{{ fmt(tip.v) }}</span> · {{ weekLabel(hover!) }}
      </div>
      <table class="sr-only">
        <caption>{{ t('volume.title') }}</caption>
        <thead><tr><th>{{ t('volume.week') }}</th><th>{{ byKg ? t('done.volume') : t('done.sets') }}</th><th>{{ t('volume.sessions') }}</th></tr></thead>
        <tbody><tr v-for="(w, i) in weeks" :key="w.start.getTime()"><td>{{ weekLabel(i) }}</td><td>{{ fmt(valueOf(w)) }}</td><td>{{ w.sessions }}</td></tr></tbody>
      </table>
    </figure>
  </div>
</template>

<style scoped>
.bar {
  transform-box: fill-box;
  transform-origin: bottom;
  animation: grow 0.6s var(--ease-spring) backwards;
}
@keyframes grow { from { transform: scaleY(0); } }
@media (prefers-reduced-motion: reduce) {
  .bar { animation: none; }
}
</style>
