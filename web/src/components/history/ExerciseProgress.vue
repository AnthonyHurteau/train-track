<script setup lang="ts">
/** Progress chart + personal records for one exercise. */
import { computed, onMounted } from 'vue'
import { Trophy } from 'lucide-vue-next'
import LineChart from './LineChart.vue'
import { useTraining } from '@/stores/training'
import { exerciseSeries, formatSet, metricFor, personalRecords } from '@/lib/history'
import { formatClock } from '@/lib/session'
import type { Exercise } from '@/lib/types'

const props = defineProps<{ exercise: Exercise }>()
const t = useTraining()
onMounted(() => t.loadLogs().catch(() => {}))

const metric = computed(() => metricFor(props.exercise))
const series = computed(() => exerciseSeries(t.logs, props.exercise.id, metric.value))
const unit = computed(() => ({ weight: 'kg', reps: 'reps', time: 's' })[metric.value])
const chartTitle = computed(() => ({ weight: 'Top weight per session', reps: 'Best set, reps', time: 'Longest hold' })[metric.value])
const points = computed(() => series.value.map((p) => ({ t: p.t, value: p.value, label: formatSet(p.set) })))
const fmt = (v: number) => (metric.value === 'time' ? formatClock(v) : String(Math.round(v * 100) / 100))
const records = computed(() =>
  personalRecords(t.logs, props.exercise.id).map((r) => ({
    ...r,
    text: r.kind === 'volume' ? `${r.value} kg` : r.kind === 'time' ? formatClock(r.value) : formatSet(r.set!),
    when: new Date(r.t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
  })),
)
</script>

<template>
  <section v-if="series.length" class="mt-6">
    <h2 class="mb-2 text-sm font-medium tracking-wide text-fg-muted uppercase">Progress</h2>
    <div class="rounded-[24px] bg-bg-elev p-4 ring-1 ring-border">
      <p class="mb-3 text-sm text-fg-muted">{{ chartTitle }}</p>
      <LineChart v-if="series.length > 1" :points="points" :unit="unit" :title="chartTitle" :format="fmt" />
      <p v-else class="py-6 text-center text-sm text-fg-muted">One session so far. The chart starts after the next one.</p>
    </div>
    <div class="mt-3 grid grid-cols-2 gap-3">
      <div v-for="r in records" :key="r.kind" class="rounded-2xl bg-bg-elev p-3 ring-1 ring-border">
        <p class="flex items-center gap-1 text-xs text-fg-muted"><Trophy class="size-3.5 text-accent" /> {{ r.label }}</p>
        <p class="tabular mt-0.5 font-display text-lg font-bold">{{ r.text }}</p>
        <p class="text-[11px] text-fg-muted">{{ r.when }}</p>
      </div>
    </div>
  </section>
</template>
