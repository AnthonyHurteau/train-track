<script setup lang="ts">
/** Full-screen rest countdown with what's next. Cues at 3-2-1 and at the end, then closes itself. */
import { computed, watch } from 'vue'
import { useClock } from '@/lib/clock'
import { motion } from 'motion-v'
import { ChevronRight } from 'lucide-vue-next'
import Ring from './Ring.vue'
import { cue } from '@/lib/haptics'
import { formatClock } from '@/lib/session'

const props = defineProps<{ until: number; total: number; nextName?: string; nextDetail?: string }>()
const emit = defineEmits<{ add: [sec: number]; skip: []; end: [] }>()

const { now } = useClock()
const leftMs = computed(() => Math.max(0, props.until - now.value))
let last = -1
let ended = false
watch(leftMs, (ms) => {
  const s = Math.ceil(ms / 1000)
  if (s <= 3 && s > 0 && s !== last) {
    last = s
    cue.tick()
  }
  if (ms === 0 && !ended) {
    ended = true
    cue.done()
    emit('end')
  }
})
</script>

<template>
  <motion.div
    class="glass fixed inset-0 z-40 flex flex-col items-center justify-center px-6"
    :initial="{ opacity: 0 }"
    :animate="{ opacity: 1 }"
    :exit="{ opacity: 0 }"
    role="dialog"
    aria-label="Rest"
  >
    <motion.div class="flex flex-col items-center" :initial="{ scale: 0.85, y: 20 }" :animate="{ scale: 1, y: 0 }" :transition="{ type: 'spring', stiffness: 260, damping: 22 }">
      <Ring :progress="leftMs / (total * 1000)" :size="268" :stroke="9">
        <p class="text-xs font-semibold tracking-[0.25em] text-fg-muted uppercase">Rest</p>
        <p class="tabular font-display text-7xl font-bold" aria-live="off">{{ formatClock(Math.ceil(leftMs / 1000)) }}</p>
      </Ring>
      <div class="mt-8 flex gap-3">
        <button class="h-12 rounded-2xl bg-surface px-5 font-semibold ring-1 ring-border transition active:scale-95" @click="emit('add', -15)">−15 s</button>
        <button class="h-12 rounded-2xl bg-surface px-5 font-semibold ring-1 ring-border transition active:scale-95" @click="emit('add', 15)">+15 s</button>
        <button class="flex h-12 items-center gap-1 rounded-2xl bg-fg px-5 font-semibold text-bg transition active:scale-95" @click="emit('skip')">
          Skip <ChevronRight class="size-4" />
        </button>
      </div>
    </motion.div>
    <motion.div
      v-if="nextName"
      class="absolute inset-x-6 mx-auto max-w-md rounded-3xl bg-bg-elev/80 p-4 ring-1 ring-border"
      style="bottom: max(1.5rem, env(safe-area-inset-bottom))"
      :initial="{ opacity: 0, y: 30 }"
      :animate="{ opacity: 1, y: 0 }"
      :transition="{ delay: 0.15, type: 'spring', stiffness: 220, damping: 24 }"
    >
      <p class="text-xs font-medium tracking-wide text-accent uppercase">Up next</p>
      <p class="mt-0.5 font-display text-lg font-semibold">{{ nextName }}</p>
      <p v-if="nextDetail" class="text-sm text-fg-muted">{{ nextDetail }}</p>
    </motion.div>
  </motion.div>
</template>
