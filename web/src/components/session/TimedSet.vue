<script setup lang="ts">
/**
 * Countdown for a timed item: 3 s get-ready, then the work time. Per-side items: after the first side it waits
 * (idle on side 1) until Start is tapped again, so there's time to switch position.
 */
import { computed, ref, watch } from 'vue'
import { useClock } from '@/lib/clock'
import { Pause, Play, RotateCcw } from 'lucide-vue-next'
import Ring from './Ring.vue'
import { cue, unlockAudio } from '@/lib/haptics'
import { formatClock } from '@/lib/session'
import { t } from '@/lib/i18n'

const props = defineProps<{ durationSec: number; perSide: boolean }>()
const emit = defineEmits<{ done: [sec: number] }>()

const LEAD = 3
type Phase = 'idle' | 'lead' | 'work' | 'paused' | 'done'
const phase = ref<Phase>('idle')
const side = ref(0)
const endsAt = ref(0)
const leftMs = ref(props.durationSec * 1000)
let pausedFrom: 'lead' | 'work' = 'work'
let lastTick = -1

const { now, pause: stopClock, resume: runClock } = useClock({ immediate: false })

const remainingMs = computed(() => (phase.value === 'lead' || phase.value === 'work' ? Math.max(0, endsAt.value - now.value) : leftMs.value))
const total = computed(() => (phase.value === 'lead' || (phase.value === 'paused' && pausedFrom === 'lead') ? LEAD : props.durationSec) * 1000)
const progress = computed(() => (phase.value === 'idle' ? 1 : phase.value === 'done' ? 0 : remainingMs.value / total.value))
/** For the ring (it reads it each frame itself); the screen shows whole seconds and re-renders once a second. */
const readProgress = () => progress.value
const secondsLeft = computed(() => Math.ceil(remainingMs.value / 1000))
const sides = computed(() => (props.perSide ? 2 : 1))
/** The first side is done; the second waits for Start. */
const switching = computed(() => phase.value === 'idle' && side.value > 0)
const label = computed(() => {
  if (phase.value === 'lead' || (phase.value === 'paused' && pausedFrom === 'lead')) return t('timer.getReady')
  if (phase.value === 'done') return t('timer.done')
  return props.perSide ? (side.value === 0 ? t('timer.left') : t('timer.right')) : phase.value === 'idle' ? t('timer.ready') : t('timer.hold')
})

function begin(p: 'lead' | 'work', ms: number) {
  phase.value = p
  endsAt.value = Date.now() + ms
  lastTick = -1
  runClock()
}

function start() {
  unlockAudio()
  if (phase.value === 'paused') return begin(pausedFrom === 'lead' ? 'lead' : 'work', leftMs.value)
  begin('lead', LEAD * 1000)
}
function pause() {
  pausedFrom = phase.value as 'lead' | 'work'
  leftMs.value = remainingMs.value
  phase.value = 'paused'
  stopClock()
}
const running = computed(() => phase.value === 'lead' || phase.value === 'work')
/** One button starts and pauses (it keeps keyboard focus as it turns from one to the other); done, it rests. */
function toggle() {
  if (running.value) pause()
  else if (phase.value !== 'done') start()
}
const canReset = computed(() => phase.value !== 'idle' || side.value > 0)
function reset() {
  if (canReset.value) clear()
}
/** Back to the start (the duration may have changed). */
function clear() {
  stopClock()
  phase.value = 'idle'
  side.value = 0
  leftMs.value = props.durationSec * 1000
}

/** Seconds worked so far (for logging early). */
function elapsed(): number {
  const inWork = phase.value === 'work' || (phase.value === 'paused' && pausedFrom === 'work')
  const cur = inWork ? props.durationSec - Math.ceil(remainingMs.value / 1000) : 0
  return Math.max(0, side.value > 0 ? props.durationSec : cur)
}
defineExpose({
  elapsed,
  running,
  /** The hold has begun (running, or paused partway through): its time is what was held. */
  started: computed(() => phase.value === 'work' || (phase.value === 'paused' && pausedFrom === 'work') || side.value > 0),
})

watch(remainingMs, (ms) => {
  if (phase.value !== 'lead' && phase.value !== 'work') return
  const s = Math.ceil(ms / 1000)
  if (s <= 3 && s > 0 && s !== lastTick) {
    lastTick = s
    cue.tick()
  }
  if (ms > 0) return
  if (phase.value === 'lead') {
    cue.done()
    return begin('work', props.durationSec * 1000)
  }
  cue.done()
  if (side.value + 1 < sides.value) {
    side.value++
    stopClock()
    phase.value = 'idle'
    leftMs.value = props.durationSec * 1000
    return
  }
  stopClock()
  phase.value = 'done'
  emit('done', props.durationSec)
})
watch(() => props.durationSec, clear)
</script>

<template>
  <div class="flex flex-col items-center">
    <Ring :progress="readProgress" :size="232">
      <p class="text-xs font-semibold tracking-[0.2em] uppercase" :class="phase === 'lead' ? 'text-accent-ink' : 'text-fg-muted'">{{ label }}</p>
      <p class="tabular font-display text-6xl font-bold">{{ formatClock(secondsLeft) }}</p>
      <p v-if="perSide" class="mt-1 flex justify-center gap-1.5" aria-hidden="true">
        <span v-for="i in 2" :key="i" class="h-1.5 w-5 rounded-full transition-colors" :class="i - 1 < side || (i - 1 === side && phase !== 'idle') ? 'bg-accent' : 'bg-border'" />
      </p>
    </Ring>
    <div class="mt-5 flex items-center gap-3">
      <!-- kept focusable when there's nothing to reset (aria-disabled): focus stays where it was -->
      <button
        class="grid size-12 place-items-center rounded-full text-fg-muted ring-1 ring-border transition hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted"
        :aria-disabled="!canReset || undefined"
        :aria-label="t('timer.reset')"
        @click="reset"
      >
        <RotateCcw class="size-5" />
      </button>
      <button
        class="relative grid size-16 place-items-center rounded-full transition active:scale-95 aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:active:scale-100"
        :class="running ? 'bg-fg text-bg' : 'bg-gradient-accent text-white shadow-glow'"
        :aria-disabled="phase === 'done' || undefined"
        :aria-label="running ? t('timer.pause') : phase === 'paused' ? t('timer.resume') : switching ? t('timer.startRight') : t('timer.start')"
        data-timer-toggle
        @click="toggle"
      >
        <!-- both icons in one cell: one turns into the other -->
        <Play class="col-start-1 row-start-1 ml-0.5 size-7 fill-current transition duration-200" :class="running ? 'scale-50 opacity-0' : 'scale-100 opacity-100'" aria-hidden="true" />
        <Pause class="col-start-1 row-start-1 size-7 fill-current transition duration-200" :class="running ? 'scale-100 opacity-100' : 'scale-50 opacity-0'" aria-hidden="true" />
      </button>
      <span class="size-12" />
    </div>
    <p v-if="perSide" class="mt-3 h-5 text-sm text-fg-muted" aria-live="polite">{{ switching ? t('timer.switch') : '' }}</p>
  </div>
</template>
