<script setup lang="ts">
/**
 * Progress for one exercise: what to chart (dumbbell work: top weight, best reps or session volume), the
 * latest value and its change ("+2 kg in 4 weeks"), the chart, then personal records. The section has
 * `id="progress"`, so `/exercises/:id#progress` (from History → Progress) opens on it.
 */
import { computed, onMounted, ref, watch } from 'vue'
import { Minus, TrendingDown, TrendingUp, Trophy } from 'lucide-vue-next'
import LineChart from './LineChart.vue'
import Segmented from '@/components/ui/Segmented.vue'
import { useTraining } from '@/stores/training'
import { chartable, exerciseSeries, formatSet, personalRecords, trendOf, trendText, type Metric } from '@/lib/history'
import { formatClock } from '@/lib/session'
import type { Exercise } from '@/lib/types'
import { date as fmtDate, num, t as tr } from '@/lib/i18n' // `t` is the training store here

const props = defineProps<{ exercise: Exercise }>()
const t = useTraining()
onMounted(() => t.loadLogs().catch(() => {}))

const labels = (m: Metric) => ({ tab: tr(`metric.${m}.tab`), title: tr(`metric.${m}.title`), unit: tr(`metric.${m}.unit`) })
const metrics = computed(() => chartable(t.logs, props.exercise))
const options = computed(() => metrics.value.map((m) => ({ value: m, label: labels(m).tab })))
const metric = ref<Metric>(metrics.value[0]!)
// kept while it's still offered (older logs come in page by page), unless it's another exercise
watch([metrics, () => props.exercise.id], ([ms, id], [, was]) => {
  if (id !== was || !ms.includes(metric.value)) metric.value = ms[0]!
})

const series = computed(() => exerciseSeries(t.logs, props.exercise.id, metric.value))
const label = computed(() => labels(metric.value))
const fmt = (v: number) => (metric.value === 'time' ? formatClock(v) : num(v))
const points = computed(() =>
  series.value.map((p) => ({ t: p.t, value: p.value, label: metric.value === 'volume' ? tr('metric.volume.total', { kg: num(p.value) }) : formatSet(p.set) })),
)
const latest = computed(() => {
  const p = series.value.at(-1)
  if (!p) return ''
  return metric.value === 'time' ? formatClock(p.value) : metric.value === 'reps' ? tr('unit.reps', { n: p.value }) : `${fmt(p.value)} kg`
})
const trend = computed(() => trendOf(series.value))
const dir = computed(() => (!trend.value ? null : trend.value.delta > 0 ? 'up' : trend.value.delta < 0 ? 'down' : 'flat'))
const records = computed(() =>
  personalRecords(t.logs, props.exercise.id).map((r) => ({
    ...r,
    text: r.kind === 'volume' ? `${num(r.value)} kg` : r.kind === 'time' ? formatClock(r.value) : formatSet(r.set!),
    when: fmtDate(r.t * 1000, { day: 'numeric', month: 'short' }),
  })),
)
</script>

<template>
  <section v-if="series.length" id="progress" class="mt-6">
    <h2 class="mb-2 text-sm font-medium tracking-wide text-fg-muted uppercase">{{ tr('history.progress') }}</h2>
    <div class="rounded-[24px] bg-bg-elev p-4 ring-1 ring-border">
      <Segmented v-if="options.length > 1" v-model="metric" :options="options" :label="tr('metric.chart')" class="mb-4" />
      <div class="mb-3 flex items-end justify-between gap-3">
        <div class="min-w-0">
          <p class="text-sm text-fg-muted">{{ label.title }}<span v-if="metric === 'volume'" class="sr-only"> {{ tr('metric.volume.how') }}</span></p>
          <p class="tabular mt-0.5 font-display text-2xl font-bold" data-latest>{{ latest }}</p>
        </div>
        <p v-if="trend" class="flex shrink-0 items-center gap-1 pb-1 text-sm whitespace-nowrap" data-trend>
          <TrendingUp v-if="dir === 'up'" class="size-4 text-accent-ink" aria-hidden="true" />
          <TrendingDown v-else-if="dir === 'down'" class="size-4 text-fg-muted" aria-hidden="true" />
          <Minus v-else class="size-4 text-fg-muted" aria-hidden="true" />
          <span :class="dir === 'up' ? 'font-medium text-fg' : 'text-fg-muted'">{{ trendText(trend, metric) }}</span>
        </p>
      </div>
      <LineChart v-if="series.length > 1" :key="metric" :points="points" :unit="label.unit" :title="label.title" :format="fmt" :min-step="metric === 'reps' ? 1 : metric === 'time' ? 5 : 0" :unitless="metric === 'time'" />
      <p v-else class="py-6 text-center text-sm text-fg-muted">{{ tr('metric.one') }}</p>
    </div>
    <div class="mt-3 grid grid-cols-2 gap-3">
      <div v-for="r in records" :key="r.kind" class="rounded-2xl bg-bg-elev p-3 ring-1 ring-border">
        <p class="flex items-center gap-1 text-xs text-fg-muted"><Trophy class="size-3.5 text-accent-ink" /> {{ r.label }}</p>
        <p class="tabular mt-0.5 font-display text-lg font-bold">{{ r.text }}</p>
        <p class="text-[11px] text-fg-muted">{{ r.when }}</p>
      </div>
    </div>
  </section>
</template>
