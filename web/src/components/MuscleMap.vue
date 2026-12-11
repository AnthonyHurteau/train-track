<script setup lang="ts">
/** Front and back of a standing body with the trained muscles lit: main strong, helpers soft. */
import { computed } from 'vue'
import FigureSvg from './FigureSvg.vue'
import { ANATOMY_POSE, figure, solve3 } from '@/lib/rig'
import type { Muscle } from '@/lib/types'

const props = defineProps<{ main: Muscle[]; helps: Muscle[] }>()
const body = solve3(ANATOMY_POSE)
const front = figure(body, 'front', 'feet', { x: 60, y: 200 })
const back = figure(body, 'back', 'feet', { x: 60, y: 200 })
const glow = computed(() => [
  ...props.helps.map((muscle) => ({ muscle, strength: 0.42 })),
  ...props.main.map((muscle) => ({ muscle, strength: 1 })),
])
</script>

<template>
  <div :style="{ '--fig-hi': 'color-mix(in oklch, var(--fg) 34%, var(--bg-elev))', '--fig-lo': 'color-mix(in oklch, var(--fg) 22%, var(--bg-elev))', '--fig-hair': 'color-mix(in oklch, var(--fig-lo) 75%, black)' }">
    <div class="mx-auto grid max-w-xs grid-cols-2 gap-4">
      <figure>
        <FigureSvg :fig="front" view="front" :glow="glow" :blur="1.2" :shadow="false" view-box="18 28 84 184" />
        <figcaption class="mt-1 text-center text-[11px] tracking-wide text-fg-muted uppercase">Front</figcaption>
      </figure>
      <figure>
        <FigureSvg :fig="back" view="back" :glow="glow" :blur="1.2" :shadow="false" view-box="18 28 84 184" />
        <figcaption class="mt-1 text-center text-[11px] tracking-wide text-fg-muted uppercase">Back</figcaption>
      </figure>
    </div>
    <ul class="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs">
      <li class="flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-accent" /> Main</li>
      <li v-if="helps.length" class="flex items-center gap-1.5 text-fg-muted"><span class="size-2.5 rounded-full bg-accent/40" /> Helps</li>
    </ul>
  </div>
</template>
