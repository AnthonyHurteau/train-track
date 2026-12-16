<script setup lang="ts">
/**
 * What a screen shows before there is anything in it: an icon in a softly glowing tile, a title, a line
 * of explanation, then an optional action (default slot). The `art` slot sits above, for a faint preview
 * of what will fill the space (a ghost chart). Eases in; still with reduced motion.
 */
import type { Component } from 'vue'
import { motion } from 'motion-v'
import { usePreferredReducedMotion } from '@vueuse/core'

/** `compact`: tighter, to sit over something (a faded calendar). */
defineProps<{ icon: Component; title: string; body?: string; compact?: boolean }>()
const reduced = usePreferredReducedMotion()
const still = () => reduced.value === 'reduce'
</script>

<template>
  <motion.section
    class="relative flex flex-col items-center px-4 text-center"
    :class="compact ? 'py-4' : 'py-10'"
    :initial="still() ? false : { opacity: 0, y: 14 }"
    :animate="{ opacity: 1, y: 0 }"
    :transition="{ type: 'spring', stiffness: 260, damping: 26 }"
  >
    <slot name="art" />
    <div class="relative">
      <div class="absolute -inset-3 rounded-[28px] bg-gradient-accent opacity-25 blur-xl" aria-hidden="true" />
      <div class="relative grid size-16 place-items-center rounded-[22px] bg-bg-elev ring-1 ring-border">
        <component :is="icon" class="size-7 text-accent-ink" aria-hidden="true" />
      </div>
    </div>
    <h2 class="font-display text-xl font-semibold tracking-tight" :class="compact ? 'mt-4' : 'mt-5'">{{ title }}</h2>
    <p v-if="body" class="mt-1.5 max-w-xs text-sm leading-relaxed text-fg-muted">{{ body }}</p>
    <div v-if="$slots.default" class="w-full max-w-xs" :class="compact ? 'mt-5' : 'mt-6'">
      <slot />
    </div>
  </motion.section>
</template>
