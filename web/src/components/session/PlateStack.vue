<script setup lang="ts">
/** A dumbbell drawn from its plates (per side, heaviest inside). */
import { computed } from 'vue'

const props = defineProps<{ plates: number[] }>()
const max = computed(() => Math.max(2, ...props.plates))
const h = (kg: number) => 26 + (kg / max.value) * 30
const w = (kg: number) => 6 + Math.sqrt(kg) * 4
const shade = (i: number) => `color-mix(in oklch, var(--accent) ${100 - i * 9}%, var(--accent-2))`
</script>

<template>
  <div class="flex h-16 items-center justify-center" aria-hidden="true">
    <!-- left: outermost first -->
    <div class="h-2.5 w-3 rounded-l-full bg-fg-muted/60" />
    <TransitionGroup tag="div" class="flex items-center gap-[2px]" move-class="transition duration-300" enter-active-class="transition duration-300 ease-[var(--ease-spring)]" enter-from-class="opacity-0 scale-y-50" leave-active-class="absolute transition duration-150" leave-to-class="opacity-0">
      <span
        v-for="(p, i) in [...plates].reverse()"
        :key="`l${plates.length - 1 - i}-${p}`"
        class="rounded-[4px] shadow-sm ring-1 ring-black/10"
        :style="{ height: `${h(p)}px`, width: `${w(p)}px`, background: shade(plates.length - 1 - i) }"
      />
    </TransitionGroup>
    <div class="h-3 w-24 rounded-sm bg-gradient-to-b from-fg-muted/80 to-fg-muted/40" />
    <TransitionGroup tag="div" class="flex items-center gap-[2px]" move-class="transition duration-300" enter-active-class="transition duration-300 ease-[var(--ease-spring)]" enter-from-class="opacity-0 scale-y-50" leave-active-class="absolute transition duration-150" leave-to-class="opacity-0">
      <span
        v-for="(p, i) in plates"
        :key="`r${i}-${p}`"
        class="rounded-[4px] shadow-sm ring-1 ring-black/10"
        :style="{ height: `${h(p)}px`, width: `${w(p)}px`, background: shade(i) }"
      />
    </TransitionGroup>
    <div class="h-2.5 w-3 rounded-r-full bg-fg-muted/60" />
  </div>
</template>
