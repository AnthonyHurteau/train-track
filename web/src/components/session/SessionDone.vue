<script setup lang="ts">
/**
 * Finish screen: what you did, and the add-on workouts suggested after this one. It arrives in order:
 * the medal (a check that draws itself, a wave of light, the finish haptic), the title, the numbers
 * counting up, the exercises one by one, then each new record with its own beat (a pop, a glint, a tap).
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { motion } from 'motion-v'
import { Check, Plus, Trophy } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import CountUp from '@/components/ui/CountUp.vue'
import KeyBadge from '@/components/KeyBadge.vue'
import { useLibrary } from '@/stores/library'
import { formatClock, summarize } from '@/lib/session'
import { formatKg } from '@/lib/plates'
import { t } from '@/lib/i18n'
import { newRecords } from '@/lib/history'
import { useTraining } from '@/stores/training'
import { buzz, cue } from '@/lib/haptics'
import type { SessionLog } from '@/lib/types'
import { shownName } from '@/lib/exercise-text'
import { loggedName, workoutName } from '@/lib/workout-text'

const props = defineProps<{ log: SessionLog }>()
defineEmits<{ addon: [id: string]; close: [] }>()
const lib = useLibrary()
const training = useTraining()
// only over the whole history: an older page still to come could hold a better set (it shows late, with its tap)
const prs = computed(() => new Set(training.logsAll ? newRecords(training.logs, props.log).map((r) => r.exerciseId) : []))

const stats = computed(() => summarize(props.log.entries))
const addons = computed(() => lib.workoutById.get(props.log.workoutId)?.addons.map((id) => lib.workoutById.get(id)).filter((w) => !!w) ?? [])
const tiles = computed(() => [
  { label: t('done.time'), value: props.log.endedAt - props.log.startedAt, format: (n: number) => formatClock(Math.round(n)) },
  { label: t('done.sets'), value: stats.value.sets, format: (n: number) => String(Math.round(n)) },
  // whole kilos (summarize rounds the volume too)
  { label: t('done.volume'), value: stats.value.volumeKg, format: (n: number) => `${formatKg(Math.round(n))} kg` },
])
/** Top set per exercise (heaviest, then most reps). */
const rows = computed(() =>
  props.log.entries.map((e) => {
    const sets = e.sets.filter((s) => !s.skipped)
    const best = [...sets].sort((a, b) => (b.weightKg ?? 0) - (a.weightKg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0]
    const text = !best
      ? t('item.skipped')
      : [best.weightKg !== undefined ? `${formatKg(best.weightKg)} kg` : '', best.reps !== undefined ? `${best.reps}` : '', best.durationSec !== undefined ? formatClock(best.durationSec) : '']
          .filter(Boolean)
          .join(' × ')
    return { pr: prs.value.has(e.exerciseId), key: `${e.block}-${e.exerciseId}`, name: shownName(lib.exerciseById.get(e.exerciseId)) ?? e.exerciseId, sets: sets.length, text }
  }),
)
const nextUp = computed(() => lib.nextWorkout)

const reduced = usePreferredReducedMotion()
const still = computed(() => reduced.value === 'reduce')
/** When things arrive (seconds): the exercises after the numbers, the records once the list is in. */
const ROWS_AT = 0.55
const ROW_GAP = 0.05
const recordsAt = computed(() => ROWS_AT + rows.value.length * ROW_GAP + 0.25)
const RECORD_GAP = 0.22
/** The record rows in order, each with when its badge lands. */
const recordAt = computed(() => {
  const at = new Map<string, number>()
  for (const r of rows.value) if (r.pr) at.set(r.key, recordsAt.value + at.size * RECORD_GAP)
  return at
})
const timers: ReturnType<typeof setTimeout>[] = []
/** Records already given their tap: one shown later (the history came in after the save) gets its own then. */
const tapped = new Set<string>()
const title = ref<HTMLElement>()
onMounted(() => {
  cue.finish()
  // the session screen it replaces is gone: focus would fall to the page; here, it's said first
  title.value?.focus({ preventScroll: true })
})
// a light tap as each record lands (the badge's pop is ~60 ms in; its delay counts from when it appears)
watch(recordAt, (at) => {
  for (const [key, at_] of at) {
    if (tapped.has(key)) continue
    tapped.add(key)
    timers.push(setTimeout(() => buzz(14), (at_ + 0.06) * 1000))
  }
}, { immediate: true })
onUnmounted(() => timers.forEach(clearTimeout))
</script>

<template>
  <div class="flex flex-1 flex-col pt-10 pb-10">
    <div class="relative mx-auto size-24">
      <!-- a wave of light out of the medal as it lands, and a glow that stays behind it -->
      <template v-if="!still">
        <motion.span
          class="pointer-events-none absolute inset-0 rounded-full bg-accent/40 blur-2xl"
          :initial="{ opacity: 0, scale: 0.5 }"
          :animate="{ opacity: [0, 0.9, 0.35], scale: [0.5, 1.5, 1.3] }"
          :transition="{ duration: 1, delay: 0.12, times: [0, 0.3, 1], ease: 'easeOut' }"
          aria-hidden="true"
        />
        <motion.span
          class="pointer-events-none absolute inset-0 rounded-full ring-[3px] ring-accent"
          :initial="{ opacity: 0, scale: 1 }"
          :animate="{ opacity: [0, 0.9, 0], scale: [1, 1.15, 2] }"
          :transition="{ duration: 0.7, delay: 0.2, times: [0, 0.15, 1], ease: [0.2, 0.7, 0.3, 1] }"
          aria-hidden="true"
        />
      </template>
      <motion.div
        class="relative grid size-24 place-items-center rounded-full bg-gradient-accent text-white shadow-glow"
        :initial="still ? { opacity: 0 } : { scale: 0, rotate: -45 }"
        :animate="still ? { opacity: 1 } : { scale: 1, rotate: 0 }"
        :transition="still ? { duration: 0.2 } : { type: 'spring', stiffness: 260, damping: 16 }"
      >
        <svg class="size-12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <motion.path d="M4.5 12.5l5 5L19.5 7" :initial="{ pathLength: still ? 1 : 0 }" :animate="{ pathLength: 1 }" :transition="{ duration: 0.35, ease: 'easeOut', delay: 0.18 }" />
        </svg>
      </motion.div>
    </div>
    <motion.div class="mt-6 text-center" :initial="{ opacity: 0, y: still ? 0 : 12 }" :animate="{ opacity: 1, y: 0 }" :transition="{ delay: 0.15 }">
      <h1 ref="title" tabindex="-1" class="font-display text-3xl font-bold outline-none">{{ t('done.title') }}</h1>
      <p class="mt-1 text-fg-muted">{{ log.workoutKey }} · {{ loggedName(log, lib.workoutById) }}</p>
    </motion.div>

    <div class="mt-8 grid grid-cols-3 gap-3">
      <motion.div
        v-for="(s, i) in tiles"
        :key="s.label"
        class="rounded-2xl bg-bg-elev p-4 text-center ring-1 ring-border"
        :initial="{ opacity: 0, y: still ? 0 : 16 }"
        :animate="{ opacity: 1, y: 0 }"
        :transition="{ delay: 0.25 + i * 0.07 }"
      >
        <p class="tabular font-display text-xl font-bold"><CountUp :value="s.value" :format="s.format" :delay="0.3 + i * 0.07" :still="still" /></p>
        <p class="text-xs text-fg-muted">{{ s.label }}</p>
      </motion.div>
    </div>

    <!-- the card comes with its first row, not before it -->
    <motion.ul
      class="mt-6 divide-y divide-border rounded-2xl bg-bg-elev ring-1 ring-border"
      :initial="{ opacity: 0 }"
      :animate="{ opacity: 1 }"
      :transition="{ delay: ROWS_AT - 0.05, duration: 0.2 }"
    >
      <motion.li
        v-for="(r, i) in rows"
        :key="r.key"
        class="relative flex items-center justify-between gap-3 overflow-hidden px-4 py-3 text-sm"
        :initial="{ opacity: 0, y: still ? 0 : 8 }"
        :animate="{ opacity: 1, y: 0 }"
        :transition="{ delay: ROWS_AT + i * ROW_GAP, duration: 0.25 }"
        :data-record="r.pr || undefined"
      >
        <!-- a record: a wash of the accent across its row as the badge lands -->
        <motion.span
          v-if="r.pr && !still"
          class="pointer-events-none absolute inset-0 bg-accent/15"
          :initial="{ opacity: 0 }"
          :animate="{ opacity: [0, 1, 0] }"
          :transition="{ duration: 0.9, delay: recordAt.get(r.key), times: [0, 0.2, 1] }"
          aria-hidden="true"
        />
        <span class="relative flex min-w-0 items-center gap-1.5">
          <span class="truncate">{{ r.name }}</span>
          <motion.span
            v-if="r.pr"
            class="record-badge relative inline-flex shrink-0 origin-left items-center gap-0.5 overflow-hidden rounded-full bg-gradient-accent px-1.5 py-0.5 text-[10px] font-bold text-white"
            :style="{ '--glint-delay': `${(recordAt.get(r.key) ?? 0) + 0.12}s` }"
            :initial="still ? { opacity: 0 } : { scale: 0, rotate: -20 }"
            :animate="still ? { opacity: 1 } : { scale: 1, rotate: 0 }"
            :transition="still ? { delay: recordAt.get(r.key), duration: 0.2 } : { type: 'spring', stiffness: 520, damping: 19, delay: recordAt.get(r.key) }"
          ><Trophy class="size-3" aria-hidden="true" /> {{ t('done.pr') }}<span class="sr-only">{{ t('done.prLong') }}</span></motion.span>
        </span>
        <span class="tabular relative shrink-0 text-fg-muted">{{ t('done.best', { n: r.sets, text: r.text }) }}</span>
      </motion.li>
    </motion.ul>

    <motion.div class="mt-auto space-y-3 pt-8" :initial="{ opacity: 0 }" :animate="{ opacity: 1 }" :transition="{ delay: ROWS_AT + 0.15, duration: 0.3 }">
      <button
        v-for="a in addons"
        :key="a.id"
        class="flex w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left ring-1 ring-accent/40 transition hover:ring-accent"
        @click="$emit('addon', a.id)"
      >
        <KeyBadge :letter="a.key" size="sm" />
        <span class="flex-1">
          <span class="block font-semibold">{{ t('done.add', { name: workoutName(a) }) }}</span>
          <span class="block text-xs text-fg-muted">{{ t('done.suggested') }}</span>
        </span>
        <Plus class="size-5 text-accent-ink" />
      </button>
      <p v-if="nextUp" class="text-center text-sm text-fg-muted">{{ t('done.nextTime', { key: nextUp.key, name: workoutName(nextUp) }) }}</p>
      <Button size="lg" class="w-full" @click="$emit('close')">{{ t('action.done') }}</Button>
    </motion.div>
  </div>
</template>
