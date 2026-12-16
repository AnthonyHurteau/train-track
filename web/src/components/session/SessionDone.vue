<script setup lang="ts">
/** Finish screen: what you did, and the add-on workouts suggested after this one. */
import { computed } from 'vue'
import { motion } from 'motion-v'
import { Check, Plus, Trophy } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import KeyBadge from '@/components/KeyBadge.vue'
import { useLibrary } from '@/stores/library'
import { formatClock, summarize } from '@/lib/session'
import { formatKg } from '@/lib/plates'
import { newRecords } from '@/lib/history'
import { useTraining } from '@/stores/training'
import type { SessionLog } from '@/lib/types'

const props = defineProps<{ log: SessionLog }>()
defineEmits<{ addon: [id: string]; close: [] }>()
const lib = useLibrary()
const training = useTraining()
const prs = computed(() => new Set(newRecords(training.logs, props.log).map((r) => r.exerciseId)))

const stats = computed(() => summarize(props.log.entries))
const addons = computed(() => lib.workoutById.get(props.log.workoutId)?.addons.map((id) => lib.workoutById.get(id)).filter((w) => !!w) ?? [])
const tiles = computed(() => [
  { label: 'Time', value: formatClock(props.log.endedAt - props.log.startedAt) },
  { label: 'Sets', value: String(stats.value.sets) },
  { label: 'Volume', value: `${formatKg(stats.value.volumeKg)} kg` },
])
/** Top set per exercise (heaviest, then most reps). */
const rows = computed(() =>
  props.log.entries.map((e) => {
    const sets = e.sets.filter((s) => !s.skipped)
    const best = [...sets].sort((a, b) => (b.weightKg ?? 0) - (a.weightKg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0]
    const text = !best
      ? 'Skipped'
      : [best.weightKg !== undefined ? `${formatKg(best.weightKg)} kg` : '', best.reps !== undefined ? `${best.reps}` : '', best.durationSec !== undefined ? formatClock(best.durationSec) : '']
          .filter(Boolean)
          .join(' × ')
    return { pr: prs.value.has(e.exerciseId), key: `${e.block}-${e.exerciseId}`, name: lib.exerciseById.get(e.exerciseId)?.name ?? e.exerciseId, sets: sets.length, text }
  }),
)
const nextUp = computed(() => lib.nextWorkout)
</script>

<template>
  <div class="flex flex-1 flex-col pt-10 pb-10">
    <motion.div
      class="mx-auto grid size-24 place-items-center rounded-full bg-gradient-accent text-white shadow-glow"
      :initial="{ scale: 0, rotate: -45 }"
      :animate="{ scale: 1, rotate: 0 }"
      :transition="{ type: 'spring', stiffness: 260, damping: 16 }"
    >
      <Check class="size-12" :stroke-width="3" />
    </motion.div>
    <motion.div class="mt-6 text-center" :initial="{ opacity: 0, y: 12 }" :animate="{ opacity: 1, y: 0 }" :transition="{ delay: 0.15 }">
      <h1 class="font-display text-3xl font-bold">Workout done</h1>
      <p class="mt-1 text-fg-muted">{{ log.workoutKey }} · {{ log.workoutName }}</p>
    </motion.div>

    <div class="mt-8 grid grid-cols-3 gap-3">
      <motion.div
        v-for="(s, i) in tiles"
        :key="s.label"
        class="rounded-2xl bg-bg-elev p-4 text-center ring-1 ring-border"
        :initial="{ opacity: 0, y: 16 }"
        :animate="{ opacity: 1, y: 0 }"
        :transition="{ delay: 0.25 + i * 0.07 }"
      >
        <p class="tabular font-display text-xl font-bold">{{ s.value }}</p>
        <p class="text-xs text-fg-muted">{{ s.label }}</p>
      </motion.div>
    </div>

    <motion.ul class="mt-6 divide-y divide-border rounded-2xl bg-bg-elev ring-1 ring-border" :initial="{ opacity: 0 }" :animate="{ opacity: 1 }" :transition="{ delay: 0.45 }">
      <li v-for="r in rows" :key="r.key" class="flex items-center justify-between gap-3 px-4 py-3 text-sm">
        <span class="flex min-w-0 items-center gap-1.5">
          <span class="truncate">{{ r.name }}</span>
          <span v-if="r.pr" class="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-gradient-accent px-1.5 py-0.5 text-[10px] font-bold text-white"><Trophy class="size-3" /> PR</span>
        </span>
        <span class="tabular shrink-0 text-fg-muted">{{ r.sets }} × · best {{ r.text }}</span>
      </li>
    </motion.ul>

    <div class="mt-auto space-y-3 pt-8">
      <button
        v-for="a in addons"
        :key="a.id"
        class="flex w-full items-center gap-3 rounded-2xl bg-surface p-3 text-left ring-1 ring-accent/40 transition hover:ring-accent"
        @click="$emit('addon', a.id)"
      >
        <KeyBadge :letter="a.key" size="sm" />
        <span class="flex-1">
          <span class="block font-semibold">Add {{ a.name }}</span>
          <span class="block text-xs text-fg-muted">Suggested after this workout</span>
        </span>
        <Plus class="size-5 text-accent-ink" />
      </button>
      <p v-if="nextUp" class="text-center text-sm text-fg-muted">Next time: {{ nextUp.key }} · {{ nextUp.name }}</p>
      <Button size="lg" class="w-full" @click="$emit('close')">Done</Button>
    </div>
  </div>
</template>
