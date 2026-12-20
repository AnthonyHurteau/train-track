<script setup lang="ts">
/**
 * The session's running time. Its own 1 s clock: each tick re-renders this text only, not the whole session
 * screen (targets, tempo, the set's controls).
 */
import { computed } from 'vue'
import { useClock } from '@/lib/clock'
import { formatClock } from '@/lib/session'

const props = defineProps<{ startedAt: number }>()
const { now } = useClock({ everyMs: 1000 })
const text = computed(() => formatClock(Math.max(0, now.value / 1000 - props.startedAt)))
</script>

<template>
  <span>{{ text }}</span>
</template>
