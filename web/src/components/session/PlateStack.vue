<script setup lang="ts">
/**
 * Dumbbells drawn from their plates (per side, heaviest inside). With `count` 2 the second bell sits
 * behind the first, up and to the right, a little smaller and faded toward the card, and slides out
 * from behind it when the pair is chosen. `fixedKg`: a fixed dumbbell, two hex heads sized by its weight.
 */
import { computed } from 'vue'
import { AnimatePresence, motion } from 'motion-v'

const props = withDefaults(defineProps<{ plates: number[]; count?: 1 | 2; fixedKg?: number }>(), { count: 1 })
const max = computed(() => Math.max(2, ...props.plates))
const h = (kg: number) => 26 + (kg / max.value) * 30
const w = (kg: number) => 6 + Math.sqrt(kg) * 4
/** Opaque colours (mixed into the card, not alpha), so the front bell hides the one behind it. */
const fade = (color: string, back: boolean) => (back ? `color-mix(in oklch, ${color} 62%, var(--surface))` : color)
const shade = (i: number, back: boolean) => fade(`color-mix(in oklch, var(--accent) ${100 - i * 9}%, var(--accent-2))`, back)
const steel = (pct: number, back: boolean) => fade(`color-mix(in oklch, var(--fg-muted) ${pct}%, var(--surface))`, back)

/** A hex head seen a little from the side: chamfered ends. */
const HEX_CLIP = 'polygon(18% 0, 82% 0, 100% 50%, 82% 100%, 18% 100%, 0 50%)'
const hex = computed(() => (props.fixedKg === undefined ? undefined : { h: 30 + Math.min(1, Math.sqrt(props.fixedKg / 25)) * 26, w: 14 + Math.min(1, Math.sqrt(props.fixedKg / 25)) * 12 }))
const hexBg = (back: boolean) =>
  `linear-gradient(to bottom, ${fade('color-mix(in oklch, var(--accent) 80%, white)', back)}, ${fade('var(--accent)', back)} 42%, ${fade('var(--accent-2)', back)})`

const pair = computed(() => props.count === 2)
/** Where each bell sits; the pair is centred as a whole. */
const FRONT = { x: -9, y: 7, scale: 1 }
const BACK = { x: 9, y: -7, scale: 0.92 }
const spring = { type: 'spring', stiffness: 360, damping: 30 } as const
const layers = computed(() => (pair.value ? (['back', 'front'] as const) : (['front'] as const)))
</script>

<template>
  <div class="relative h-18" aria-hidden="true">
    <AnimatePresence :initial="false">
      <motion.div
        v-for="layer in layers"
        :key="layer"
        :data-bell="layer"
        class="absolute inset-0 flex items-center justify-center"
        :class="layer === 'front' ? 'z-10' : 'z-0'"
        :initial="layer === 'back' ? { ...FRONT, opacity: 0 } : false"
        :animate="layer === 'back' ? { ...BACK, opacity: 1 } : pair ? FRONT : { x: 0, y: 0, scale: 1 }"
        :exit="{ ...FRONT, opacity: 0 }"
        :transition="spring"
      >
        <template v-if="hex">
          <span data-hex class="block" :style="{ height: `${hex.h}px`, width: `${hex.w}px`, clipPath: HEX_CLIP, background: hexBg(layer === 'back') }" />
          <div class="h-3 w-16" :style="{ background: `linear-gradient(to bottom, ${steel(80, layer === 'back')}, ${steel(40, layer === 'back')})` }" />
          <span data-hex class="block" :style="{ height: `${hex.h}px`, width: `${hex.w}px`, clipPath: HEX_CLIP, background: hexBg(layer === 'back') }" />
        </template>
        <template v-else>
        <!-- left: outermost first -->
        <div class="h-2.5 w-3 rounded-l-full" :style="{ background: steel(60, layer === 'back') }" />
        <TransitionGroup tag="div" class="flex items-center gap-[2px]" move-class="transition duration-300" enter-active-class="motion-fade transition duration-300 ease-[var(--ease-spring)]" enter-from-class="opacity-0 motion-safe:scale-y-50" leave-active-class="motion-fade absolute transition duration-150" leave-to-class="opacity-0">
          <span
            v-for="(p, i) in [...plates].reverse()"
            :key="`l${plates.length - 1 - i}-${p}`"
            data-plate
            class="rounded-[4px] ring-1 ring-black/10"
            :class="layer === 'front' && 'shadow-sm'"
            :style="{ height: `${h(p)}px`, width: `${w(p)}px`, background: shade(plates.length - 1 - i, layer === 'back') }"
          />
        </TransitionGroup>
        <div
          class="h-3 w-24 rounded-sm"
          :style="{ background: `linear-gradient(to bottom, ${steel(80, layer === 'back')}, ${steel(40, layer === 'back')})` }"
        />
        <TransitionGroup tag="div" class="flex items-center gap-[2px]" move-class="transition duration-300" enter-active-class="motion-fade transition duration-300 ease-[var(--ease-spring)]" enter-from-class="opacity-0 motion-safe:scale-y-50" leave-active-class="motion-fade absolute transition duration-150" leave-to-class="opacity-0">
          <span
            v-for="(p, i) in plates"
            :key="`r${i}-${p}`"
            data-plate
            class="rounded-[4px] ring-1 ring-black/10"
            :class="layer === 'front' && 'shadow-sm'"
            :style="{ height: `${h(p)}px`, width: `${w(p)}px`, background: shade(i, layer === 'back') }"
          />
        </TransitionGroup>
        <div class="h-2.5 w-3 rounded-r-full" :style="{ background: steel(60, layer === 'back') }" />
        </template>
      </motion.div>
    </AnimatePresence>
  </div>
</template>
