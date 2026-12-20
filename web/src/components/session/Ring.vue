<script setup lang="ts">
/**
 * Circular progress with a gradient stroke and a glowing head. `progress` is 0..1 of time left: a number, or a
 * function read by the arc itself, so a per-frame countdown re-renders only the arc, not the screen around it
 * (nor this ring's content).
 */
import RingArc from './RingArc.vue'

withDefaults(defineProps<{ progress: number | (() => number); size?: number; stroke?: number }>(), { size: 240, stroke: 10 })
</script>

<template>
  <div class="relative grid place-items-center" :style="{ width: `${size}px`, height: `${size}px` }">
    <RingArc :progress="progress" :stroke="stroke" />
    <div class="relative text-center"><slot /></div>
  </div>
</template>
