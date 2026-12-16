<script setup lang="ts">
/** A faint, rising bar chart: a hint of the weekly volume chart that fills this space later. */
import { motion } from 'motion-v'
import { usePreferredReducedMotion } from '@vueuse/core'

const HEIGHTS = [28, 40, 34, 52, 46, 64, 58, 78]
const reduced = usePreferredReducedMotion()
</script>

<template>
  <div class="pointer-events-none mb-6 flex h-24 w-56 items-end gap-2 [mask-image:linear-gradient(to_top,black_30%,transparent)]" aria-hidden="true">
    <motion.span
      v-for="(h, i) in HEIGHTS"
      :key="i"
      class="flex-1 origin-bottom rounded-t-md bg-gradient-to-t from-accent/10 to-accent/35"
      :style="{ height: `${h}%` }"
      :initial="reduced === 'reduce' ? false : { scaleY: 0 }"
      :animate="{ scaleY: 1 }"
      :transition="{ delay: 0.1 + i * 0.05, type: 'spring', stiffness: 200, damping: 20 }"
    />
  </div>
</template>
