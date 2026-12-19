<script setup lang="ts">
/**
 * History → Progress: weekly volume, then every exercise done so far (most recent first) with a small
 * trend and its latest change ("+2 kg in 4 weeks"); the first few, then "Show all". A row opens the
 * exercise page scrolled to its full chart.
 */
import { computed, ref } from 'vue'
import { motion } from 'motion-v'
import { ChevronDown, ChevronRight, Minus, TrendingDown, TrendingUp } from 'lucide-vue-next'
import Sparkline from './Sparkline.vue'
import WeeklyVolume from './WeeklyVolume.vue'
import GhostBars from './GhostBars.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { useLibrary } from '@/stores/library'
import { formatSet, progressRows, trendText, weeklyVolume } from '@/lib/history'
import type { SessionLog } from '@/lib/types'
import { date as fmtDate, t } from '@/lib/i18n'
import { shownName } from '@/lib/exercise-text'

const props = defineProps<{ logs: SessionLog[]; loaded: boolean }>()
const lib = useLibrary()

/** Rows shown before "Show all". */
const FIRST = 6
const all = ref(false)
const weeks = computed(() => weeklyVolume(props.logs))
const date = (at: number) => fmtDate(at * 1000, { day: 'numeric', month: 'short' })
const shown = computed(() => (all.value ? rows.value : rows.value.slice(0, FIRST)))
const rows = computed(() =>
  progressRows(props.logs, lib.exercises).map((r) => {
    const ex = lib.exerciseById.get(r.exerciseId)!
    const last = r.series.at(-1)!
    return {
      ...r,
      name: shownName(ex),
      latest: formatSet(last.set),
      change: r.trend ? trendText(r.trend, r.metric) : t('progress.first', { date: date(last.t) }),
      dir: !r.trend ? null : r.trend.delta > 0 ? 'up' : r.trend.delta < 0 ? 'down' : 'flat',
    }
  }),
)
</script>

<template>
  <div>
    <EmptyState v-if="loaded && !logs.length" :icon="TrendingUp" :title="t('progress.emptyTitle')" :body="t('progress.emptyBody')">
      <template #art><GhostBars /></template>
      <template v-if="$slots['empty-action']" #default><slot name="empty-action" /></template>
    </EmptyState>
    <template v-else-if="logs.length">
      <WeeklyVolume :weeks="weeks" />
      <h2 class="mt-6 mb-2 text-sm font-medium tracking-wide text-fg-muted uppercase">{{ t('nav.exercises') }}</h2>
      <ul class="space-y-2">
        <motion.li
          v-for="(r, i) in shown"
          :key="r.exerciseId"
          :initial="{ opacity: 0, y: 10 }"
          :animate="{ opacity: 1, y: 0 }"
          :transition="{ delay: Math.min(i % FIRST, 8) * 0.04 }"
        >
          <RouterLink
            :to="`/exercises/${r.exerciseId}#progress`"
            class="flex items-center gap-3 rounded-2xl bg-bg-elev p-3 pl-4 ring-1 ring-border transition hover:ring-accent/50 active:scale-[0.99]"
            data-progress-row
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate font-semibold">{{ r.name }}</span>
              <span class="mt-0.5 flex items-center gap-1 text-xs text-fg-muted">
                <TrendingUp v-if="r.dir === 'up'" class="size-3.5 shrink-0 text-accent-ink" aria-hidden="true" />
                <TrendingDown v-else-if="r.dir === 'down'" class="size-3.5 shrink-0" aria-hidden="true" />
                <Minus v-else-if="r.dir === 'flat'" class="size-3.5 shrink-0" aria-hidden="true" />
                <span class="truncate" :class="r.dir === 'up' && 'font-medium text-fg'">{{ r.change }}</span>
              </span>
            </span>
            <span class="flex shrink-0 flex-col items-end">
              <Sparkline :values="r.series.map((p) => p.value)" />
              <span class="tabular mt-0.5 text-[11px] text-fg-muted">{{ r.latest }}</span>
            </span>
            <ChevronRight class="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
          </RouterLink>
        </motion.li>
      </ul>
      <button
        v-if="rows.length > FIRST"
        type="button"
        class="mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl text-sm font-medium text-fg-muted ring-1 ring-border transition hover:bg-surface hover:text-fg active:scale-[0.99]"
        :aria-expanded="all"
        data-show-all
        @click="all = !all"
      >
        {{ all ? t('progress.fewer') : t('progress.all', { n: rows.length }) }}
        <ChevronDown class="size-4 transition-transform duration-300" :class="all && 'rotate-180'" aria-hidden="true" />
      </button>
    </template>
  </div>
</template>
