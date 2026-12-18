<script setup lang="ts">
/**
 * This week against the weekly goal: "3 of 4 days", and the seven days (Monday first) with the ones trained
 * filled. The days pop in one by one; the goal met, the count turns to a check and the trained days glow.
 * It counts the week only (a rest day never breaks anything), and settles at the goal: more is fine.
 */
import { computed } from 'vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { motion } from 'motion-v'
import { Check } from 'lucide-vue-next'
import { daysThisWeek } from '@/lib/history'
import { date, t } from '@/lib/i18n'
import type { SessionLog } from '@/lib/types'

const props = defineProps<{ logs: SessionLog[]; goal: number; now?: Date }>()
const reduced = usePreferredReducedMotion()
const still = computed(() => reduced.value === 'reduce')

/** Monday first, in the current language (2024-01-01 was a Monday). */
const weekday = (i: number, style: 'long' | 'narrow') => date(new Date(2024, 0, 1 + i), { weekday: style })
const today = computed(() => ((props.now ?? new Date()).getDay() + 6) % 7)
const days = computed(() => daysThisWeek(props.logs, props.now))
const done = computed(() => days.value.filter(Boolean).length)
const met = computed(() => done.value >= props.goal)
const left = computed(() => props.goal - done.value)
const line = computed(() =>
  met.value
    ? done.value > props.goal ? t('week.past', { n: done.value, goal: props.goal }) : t('week.met')
    : t('week.left', { n: left.value }),
)
</script>

<template>
  <section class="rounded-3xl bg-bg-elev p-4 ring-1 ring-border" aria-labelledby="week-title" data-week-goal>
    <div class="flex items-baseline justify-between gap-3">
      <h3 id="week-title" class="text-sm font-medium tracking-wide text-fg-muted uppercase">{{ t('week.title') }}</h3>
      <p class="flex items-center gap-1.5">
        <motion.span
          v-if="met"
          class="grid size-5 place-items-center rounded-full bg-gradient-accent text-white"
          :initial="still ? { opacity: 0 } : { scale: 0 }"
          :animate="still ? { opacity: 1 } : { scale: 1 }"
          :transition="still ? { duration: 0.2 } : { type: 'spring', stiffness: 500, damping: 18, delay: 0.5 }"
          aria-hidden="true"
        ><Check class="size-3.5" :stroke-width="3" /></motion.span>
        <span class="tabular font-display text-xl font-bold">{{ done }}</span>
        <span class="text-sm text-fg-muted">{{ t('week.ofDays', { n: goal }) }}</span>
      </p>
    </div>
    <ol class="mt-3 grid grid-cols-7 gap-1.5" :aria-label="t('week.summary', { n: done, goal, line })">
      <li v-for="(d, i) in days" :key="i" class="flex flex-col items-center gap-1" :aria-label="`${weekday(i, 'long')}${d ? t('week.trained') : ''}${i === today ? t('week.today') : ''}`">
        <motion.span
          class="relative grid h-9 w-full place-items-center rounded-xl ring-1"
          :class="[
            d ? 'bg-gradient-accent text-white ring-transparent' : i === today ? 'bg-surface ring-accent/60' : 'bg-surface ring-border',
            d && met && 'shadow-glow',
          ]"
          :initial="still ? { opacity: 0 } : { opacity: 0, scale: d ? 0.4 : 0.85 }"
          :animate="{ opacity: !d && i > today ? 0.6 : 1, scale: 1 }"
          :transition="still ? { duration: 0.2 } : { type: 'spring', stiffness: 460, damping: d ? 17 : 30, delay: 0.1 + i * 0.04 }"
          aria-hidden="true"
        >
          <Check v-if="d" class="size-4" :stroke-width="3" />
        </motion.span>
        <span class="text-[11px] font-medium" :class="i === today ? 'text-fg' : 'text-fg-muted'" aria-hidden="true">{{ weekday(i, 'narrow') }}</span>
      </li>
    </ol>
    <p class="mt-2.5 text-sm text-fg-muted" aria-hidden="true">{{ line }}</p>
  </section>
</template>
