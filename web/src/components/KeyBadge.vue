<script setup lang="ts">
/** The workout's letter, as a gradient tile. */
withDefaults(defineProps<{ letter: string; size?: 'sm' | 'md' | 'lg'; muted?: boolean }>(), { size: 'md' })
</script>

<template>
  <span
    class="relative grid shrink-0 place-items-center overflow-hidden font-display font-bold text-white"
    :class="[
      { sm: 'size-9 rounded-xl text-base', md: 'size-12 rounded-2xl text-xl', lg: 'size-16 rounded-[22px] text-3xl' }[size],
      muted ? 'bg-surface text-fg-muted ring-1 ring-border' : 'bg-gradient-accent shadow-glow',
    ]"
  >
    <span v-if="!muted" class="absolute inset-0 bg-gradient-to-b from-white/30 to-transparent" aria-hidden="true" />
    <span class="relative">{{ letter }}</span>
  </span>
</template>
