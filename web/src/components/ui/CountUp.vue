<script setup lang="ts">
/**
 * A number that counts up to its value once, after `delay` (seconds), easing out. Screen readers (and
 * the text of the page) get the value itself; the counting digits are only shown. `still`: no counting.
 */
import { onMounted, onUnmounted, ref } from 'vue'
import { animate } from 'motion-v'

const props = withDefaults(defineProps<{ value: number; format?: (n: number) => string; delay?: number; duration?: number; still?: boolean }>(), {
  format: (n: number) => String(Math.round(n)),
  delay: 0,
  duration: 0.8,
})
const shown = ref(props.still ? props.value : 0)
let stop: (() => void) | undefined
onMounted(() => {
  if (props.still || props.value === 0) return void (shown.value = props.value)
  stop = animate(0, props.value, {
    duration: props.duration,
    delay: props.delay,
    ease: [0.2, 0.7, 0.2, 1],
    onUpdate: (v) => (shown.value = v),
    onComplete: () => (shown.value = props.value),
  }).stop
})
onUnmounted(() => stop?.())
</script>

<template>
  <span class="sr-only">{{ format(value) }}</span>
  <span aria-hidden="true">{{ format(shown) }}</span>
</template>
