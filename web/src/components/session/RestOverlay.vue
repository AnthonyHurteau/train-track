<script setup lang="ts">
/**
 * Full-screen rest countdown with what's next (the whole superset; tap one for how to do it, the clock
 * keeps going). Cues at 3-2-1. At zero, "Go": the ring fills back up and bursts, a haptic to match, then the
 * screen opens up onto the set (`end`). Skipped, it drops away at once (`skip`).
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { useClock } from '@/lib/clock'
import { animate, motion } from 'motion-v'
import { ChevronRight, Info } from 'lucide-vue-next'
import Ring from './Ring.vue'
import { cue } from '@/lib/haptics'
import { formatClock } from '@/lib/session'
import { t } from '@/lib/i18n'

export interface UpNext {
  /** Step index. */
  index: number
  name: string
  detail: string
}
const props = defineProps<{
  until: number
  total: number
  next: UpNext[]
  newBlock?: boolean
  /** The coming block's kind ("Superset", "Circuit"…). */
  kind?: string
  /** The coming round and the block's rounds (shown when there are several). */
  round?: number
  rounds?: number
}>()
const emit = defineEmits<{ add: [sec: number]; skip: []; end: []; info: [index: number] }>()

const { now } = useClock()
/**
 * Keyboard and screen-reader users land on the rest. It covers the set, which is inert meanwhile (not
 * aria-modal: that would hide SessionView's live region, which says the rest starting).
 */
const skipButton = ref<HTMLButtonElement>()
onMounted(() => skipButton.value?.focus({ preventScroll: true }))
/** Said once, politely: ten seconds left (the clock itself isn't read out; SessionView says the rest starting). */
const said = ref('')
let warned = false
const leftMs = computed(() => Math.max(0, props.until - now.value))
const secLeft = computed(() => Math.ceil(leftMs.value / 1000))
const reduced = usePreferredReducedMotion()
const still = computed(() => reduced.value === 'reduce')

/** How the rest is ending: counting, "Go" (it ran out) or skipped. The exit below follows it. */
const phase = ref<'rest' | 'go' | 'skip'>('rest')
/** "Go" holds this long (the ring refills, then bursts) before the screen opens onto the set. */
const GO_MS = 720
/** The ring refilling during "Go" (0..1). */
const refill = ref(0)
const ringProgress = computed(() => (phase.value === 'go' ? refill.value : leftMs.value / (props.total * 1000)))
/** Read by the ring itself: the per-frame clock re-renders the ring, not this screen (it changes once a second). */
const readRing = () => ringProgress.value
let goTimer: ReturnType<typeof setTimeout> | undefined
let stopRefill: (() => void) | undefined
onUnmounted(() => (clearTimeout(goTimer), stopRefill?.()))

let last = -1
// immediate: back in the app after the rest ran out (or a reload), it is at zero from the start
watch(leftMs, (ms) => {
  const s = Math.ceil(ms / 1000)
  if (s === 10 && !warned && props.total > 15) {
    warned = true
    said.value = t('rest.tenLeft')
  }
  if (s <= 3 && s > 0 && s !== last) {
    last = s
    cue.tick()
  }
  if (ms === 0 && phase.value === 'rest') {
    phase.value = 'go'
    cue.go()
    if (still.value) refill.value = 1
    else stopRefill = animate(0, 1, { duration: 0.36, ease: [0.25, 0.8, 0.3, 1], onUpdate: (v) => (refill.value = v) }).stop
    goTimer = setTimeout(() => emit('end'), still.value ? 450 : GO_MS)
  }
}, { immediate: true })

/** Rendered once more with the phase set, so the exit is the skip's (motion reads the last render's). */
function skip() {
  if (phase.value !== 'rest') return
  phase.value = 'skip'
  cue.skip()
  void nextTick(() => emit('skip'))
}
function add(sec: number) {
  if (phase.value !== 'rest') return
  cue.nudge()
  emit('add', sec)
}
const exit = computed(() =>
  still.value
    ? { opacity: 0, transition: { duration: 0.2 } }
    : phase.value === 'go'
      ? { opacity: 0, scale: 1.06, transition: { duration: 0.3, ease: [0.4, 0, 0.2, 1] } }
      : { opacity: 0, y: 28, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } },
)
</script>

<template>
  <motion.div
    class="glass fixed inset-0 z-40 flex flex-col items-center overflow-y-auto overscroll-contain px-6"
    style="padding-bottom: max(1.5rem, env(safe-area-inset-bottom))"
    :initial="{ opacity: 0 }"
    :animate="{ opacity: 1 }"
    :exit="exit"
    role="dialog"
    :aria-label="t('rest')"
  >
    <p class="sr-only" aria-live="polite">{{ said }}</p>
    <motion.div class="flex flex-1 shrink-0 flex-col items-center justify-center py-6" :initial="{ scale: 0.85, y: 20 }" :animate="{ scale: 1, y: 0 }" :transition="{ type: 'spring', stiffness: 260, damping: 22 }">
      <div class="relative">
        <!-- "Go": a bloom of the accent behind the ring and a wave out of it, as the ring fills back up -->
        <template v-if="phase === 'go' && !still">
          <motion.span
            class="pointer-events-none absolute inset-0 rounded-full bg-accent/40 blur-2xl"
            :initial="{ opacity: 0, scale: 0.6 }"
            :animate="{ opacity: [0, 0.9, 0], scale: [0.6, 1.1, 1.3] }"
            :transition="{ duration: 0.75, delay: 0.2, times: [0, 0.35, 1], ease: 'easeOut' }"
            aria-hidden="true"
            data-go-bloom
          />
          <motion.span
            class="pointer-events-none absolute inset-[3%] rounded-full ring-[3px] ring-accent"
            :initial="{ opacity: 0, scale: 1 }"
            :animate="{ opacity: [0, 0.9, 0], scale: [1, 1.08, 1.4] }"
            :transition="{ duration: 0.6, delay: 0.3, times: [0, 0.15, 1], ease: [0.2, 0.7, 0.3, 1] }"
            aria-hidden="true"
          />
        </template>
        <Ring :progress="readRing" :size="next.length > 3 ? 196 : next.length > 2 ? 228 : 268" :stroke="9">
          <!-- both faces in one grid cell: "Go" takes the clock's place without moving the ring -->
          <span class="grid place-items-center">
            <motion.span
              class="col-start-1 row-start-1 block"
              :animate="phase === 'go' ? { opacity: 0, scale: still ? 1 : 0.85 } : { opacity: 1, scale: 1 }"
              :transition="{ duration: 0.16 }"
            >
              <span class="block text-xs font-semibold tracking-[0.25em] text-fg-muted uppercase">{{ t('rest') }}</span>
              <span class="tabular block font-display text-7xl font-bold" aria-live="off">
                <!-- the last three seconds each land with a small beat -->
                <motion.span
                  v-if="secLeft <= 3 && secLeft > 0 && !still"
                  :key="secLeft"
                  class="inline-block"
                  :initial="{ scale: 1.14 }"
                  :animate="{ scale: 1 }"
                  :transition="{ type: 'spring', stiffness: 520, damping: 18 }"
                >{{ formatClock(secLeft) }}</motion.span>
                <template v-else>{{ formatClock(secLeft) }}</template>
              </span>
            </motion.span>
            <motion.span
              v-if="phase === 'go'"
              class="col-start-1 row-start-1 block font-display text-7xl font-bold text-accent-ink"
              :initial="{ opacity: 0, scale: still ? 1 : 0.6 }"
              :animate="{ opacity: 1, scale: 1 }"
              :transition="still ? { duration: 0.2 } : { type: 'spring', stiffness: 420, damping: 16, delay: 0.06 }"
              data-go
            >{{ t('rest.go') }}</motion.span>
          </span>
        </Ring>
      </div>
      <div class="mt-8 flex gap-3">
        <button class="h-12 rounded-2xl bg-surface px-5 font-semibold ring-1 ring-border transition active:scale-95" @click="add(-15)">{{ t('rest.minus') }}</button>
        <button class="h-12 rounded-2xl bg-surface px-5 font-semibold ring-1 ring-border transition active:scale-95" @click="add(15)">{{ t('rest.plus') }}</button>
        <button ref="skipButton" class="flex h-12 items-center gap-1 rounded-2xl bg-fg px-5 font-semibold text-bg transition active:scale-95" :aria-label="t('rest.skipLabel')" @click="skip">
          {{ t('rest.skip') }} <ChevronRight class="size-4" />
        </button>
      </div>
    </motion.div>
    <motion.section
      v-if="next.length"
      class="w-full max-w-md shrink-0 rounded-3xl bg-bg-elev/80 p-2 ring-1 ring-border"
      :initial="{ opacity: 0, y: 30 }"
      :animate="{ opacity: 1, y: 0 }"
      :transition="{ delay: 0.15, type: 'spring', stiffness: 220, damping: 24 }"
      aria-labelledby="up-next-title"
    >
      <p id="up-next-title" class="px-3 pt-2 pb-1 text-xs font-medium tracking-wide text-accent-ink uppercase">
        {{ newBlock ? t('rest.nextBlock') : t('rest.upNext') }}<template v-if="kind"> · {{ kind }}</template>
      </p>
      <div v-if="round && rounds && rounds > 1" class="flex items-center gap-2 px-3 pb-1" data-round>
        <span class="tabular shrink-0 font-display text-2xl font-bold whitespace-nowrap">{{ t('rest.round', { n: round }) }} <span class="text-fg-muted">{{ t('rest.ofRounds', { n: rounds }) }}</span></span>
        <span class="flex min-w-0 flex-1 flex-wrap justify-end gap-1" aria-hidden="true">
          <span
            v-for="r in rounds"
            :key="r"
            class="h-1.5 rounded-full"
            :class="r === round ? 'w-6 bg-accent' : r < round ? 'w-1.5 bg-accent/50' : 'w-1.5 bg-border'"
          />
        </span>
      </div>
      <ul>
        <li v-for="(n, i) in next" :key="n.index">
          <button
            class="flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition hover:bg-surface active:scale-[0.99]"
            :data-step="n.index"
            @click="emit('info', n.index)"
          >
            <span v-if="next.length > 1" class="grid size-6 shrink-0 place-items-center rounded-full bg-surface text-xs font-semibold text-fg-muted ring-1 ring-border">{{ i + 1 }}</span>
            <span class="min-w-0 flex-1">
              <span class="block truncate font-display text-lg font-semibold"><span class="sr-only">{{ t('howto.prefix') }}</span>{{ n.name }}</span>
              <span class="block truncate text-sm text-fg-muted">{{ n.detail }}</span>
            </span>
            <Info class="size-5 shrink-0 text-fg-muted" aria-hidden="true" />
          </button>
        </li>
      </ul>
    </motion.section>
  </motion.div>
</template>
