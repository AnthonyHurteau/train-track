<script setup lang="ts">
/**
 * Big-tap numeric stepper. Hold a button to repeat. The number rolls the way it went (up from below on +),
 * a light tap each step; at an end, a double tap and a small shake. The button at an end stays focusable
 * (`aria-disabled`, not `disabled`: focus would drop to the page) and says it's the end when pressed.
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { AnimatePresence, animate, motion } from 'motion-v'
import { Minus, Plus } from 'lucide-vue-next'
import { feel } from '@/lib/haptics'
import { t } from '@/lib/i18n'

const props = withDefaults(defineProps<{ label: string; min?: number; max?: number; step?: number; suffix?: string }>(), {
  min: 0,
  max: 999,
  step: 1,
  suffix: '',
})
const model = defineModel<number>({ required: true })
const atMin = computed(() => model.value <= props.min)
const atMax = computed(() => model.value >= props.max)

const reduced = usePreferredReducedMotion()
const still = computed(() => reduced.value === 'reduce')
/** Which way the last step went: the roll follows it. */
const dir = ref<1 | -1>(1)
/** Bumped at an end: the number shakes (animated in place: a remount would cut the last roll short). */
const box = ref<HTMLElement>()

let timer: ReturnType<typeof setTimeout> | undefined
/** One step; false at an end (then it says so: a double tap, a shake). */
function bump(d: 1 | -1): boolean {
  const next = Math.min(props.max, Math.max(props.min, model.value + d * props.step))
  if (next === model.value) {
    feel.edge()
    if (!still.value && box.value) animate(box.value, { x: [0, -5, 4, -2, 0] }, { duration: 0.3 })
    return false
  }
  dir.value = d
  model.value = next
  feel.step()
  return true
}
function hold(d: 1 | -1) {
  if (!bump(d)) return
  let delay = 380
  const tick = () => {
    if (!bump(d)) return
    delay = Math.max(60, delay * 0.8)
    timer = setTimeout(tick, delay)
  }
  timer = setTimeout(tick, delay)
}
const roll = {
  enter: (d: number) => ({ y: `${d * 70}%`, opacity: 0 }),
  center: { y: '0%', opacity: 1 },
  leave: (d: number) => ({ y: `${d * -70}%`, opacity: 0 }),
}
/**
 * A click with no press or key just before it (a screen reader's activation, say) steps too; the click that
 * ends a press (however long) or follows a key that already stepped doesn't step again.
 */
let touchedAt = -Infinity
const touched = () => (touchedAt = performance.now())
function release() {
  clearTimeout(timer)
  touched()
}
function press(d: 1 | -1) {
  touched()
  hold(d)
}
function key(d: 1 | -1) {
  touched()
  bump(d)
}
function click(d: 1 | -1) {
  if (performance.now() - touchedAt > 500) bump(d)
}
onBeforeUnmount(release)
</script>

<template>
  <div class="flex items-center justify-between gap-3 rounded-2xl bg-surface p-1.5 pl-4 ring-1 ring-border">
    <span class="text-sm font-medium text-fg-muted">{{ label }}</span>
    <div class="flex items-center gap-1">
      <button
        type="button"
        class="grid size-10 place-items-center rounded-xl text-fg transition active:scale-90 aria-disabled:opacity-30"
        :aria-disabled="atMin || undefined"
        :aria-label="t('stepper.less', { label })"
        @pointerdown.prevent="press(-1)"
        @pointerup="release"
        @pointerleave="release"
        @keydown.enter.prevent="key(-1)"
        @keydown.space.prevent="key(-1)"
        @click="click(-1)"
      >
        <Minus class="size-4" />
      </button>
      <!-- the value for screen readers (and tests); the rolling digits are only shown -->
      <output class="sr-only" aria-live="polite">{{ model }}{{ suffix }}</output>
      <span
        ref="box"
        class="tabular relative grid min-w-14 place-items-center overflow-hidden font-display text-lg font-semibold"
        aria-hidden="true"
      >
        <AnimatePresence :initial="false" :custom="dir">
          <motion.span
            :key="model"
            class="col-start-1 row-start-1"
            :custom="dir"
            :variants="roll"
            :initial="still ? { opacity: 0 } : 'enter'"
            animate="center"
            :exit="still ? { opacity: 0 } : 'leave'"
            :transition="{ type: 'spring', stiffness: 600, damping: 38 }"
          >{{ model }}<span v-if="suffix" class="ml-0.5 text-xs font-normal text-fg-muted">{{ suffix }}</span></motion.span>
        </AnimatePresence>
      </span>
      <button
        type="button"
        class="grid size-10 place-items-center rounded-xl text-fg transition active:scale-90 aria-disabled:opacity-30"
        :aria-disabled="atMax || undefined"
        :aria-label="t('stepper.more', { label })"
        @pointerdown.prevent="press(1)"
        @pointerup="release"
        @pointerleave="release"
        @keydown.enter.prevent="key(1)"
        @keydown.space.prevent="key(1)"
        @click="click(1)"
      >
        <Plus class="size-4" />
      </button>
    </div>
  </div>
</template>
