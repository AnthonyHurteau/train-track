<script setup lang="ts">
/**
 * Front and back anatomy chart with the trained muscles shaded by how much they work:
 * main muscles deep, helpers lighter (or any 0..1 `weights`, e.g. weekly volume).
 */
import { computed, useId } from 'vue'
import { chart, muscleWeights, type ChartView } from '@/lib/anatomy'
import type { Muscle } from '@/lib/types'
import { t } from '@/lib/i18n'

const props = defineProps<{ main: Muscle[]; helps: Muscle[]; weights?: Partial<Record<Muscle, number>> }>()
const uid = useId()
const charts = { front: chart('front'), back: chart('back') }
const weight = computed(() => muscleWeights(props.main, props.helps, props.weights))
/** Inline (not scoped CSS) so the render script's markup keeps the colours. */
const TONES = {
  '--mm-skin': 'color-mix(in oklch, var(--fg) 17%, var(--bg-elev))',
  '--mm-muscle': 'color-mix(in oklch, var(--fg) 27%, var(--bg-elev))',
  '--mm-groove': 'color-mix(in oklch, var(--fg) 9%, var(--bg-elev))',
  '--mm-edge': 'color-mix(in oklch, var(--fg) 4%, var(--bg-elev))',
}
const views: { view: ChartView }[] = [{ view: 'front' }, { view: 'back' }]
/** Accent mixed into the muscle tone: a pale tint for light work, the full accent for the main movers. */
const fillFor = (w: number) => (w > 0 ? `color-mix(in oklab, var(--accent) ${Math.round(30 + 70 * w)}%, var(--mm-muscle))` : 'var(--mm-muscle)')
</script>

<template>
  <div :style="TONES">
    <div class="mx-auto grid max-w-[18rem] grid-cols-2 gap-5">
      <figure v-for="v in views" :key="v.view">
        <svg viewBox="-38 -3 76 207" class="block w-full" aria-hidden="true">
          <defs>
            <linearGradient :id="`mm-light${uid}`" gradientUnits="userSpaceOnUse" x1="-30" y1="0" x2="30" y2="200">
              <stop offset="0" stop-color="white" stop-opacity="0.14" />
              <stop offset="0.55" stop-color="white" stop-opacity="0" />
              <stop offset="1" stop-color="black" stop-opacity="0.18" />
            </linearGradient>
            <filter :id="`mm-hot${uid}`" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="1.6" />
            </filter>
          </defs>
          <!-- silhouette: one outline around the union, then the skin -->
          <g fill="var(--mm-edge)" stroke="var(--mm-edge)" stroke-width="2" stroke-linejoin="round">
            <path v-for="(d, i) in charts[v.view].body" :key="i" :d="d" />
          </g>
          <g fill="var(--mm-skin)">
            <path v-for="(d, i) in charts[v.view].body" :key="i" :d="d" />
          </g>
          <!-- muscles: the gaps between them read as grooves -->
          <g fill="var(--mm-muscle)" stroke="var(--mm-groove)" stroke-width="0.5" stroke-linejoin="round">
            <path v-for="(d, i) in charts[v.view].neutral" :key="i" :d="d" />
          </g>
          <g v-for="m in charts[v.view].muscles" :key="m.muscle" :data-muscle="m.muscle" :data-weight="weight.get(m.muscle) ?? 0">
            <g v-if="(weight.get(m.muscle) ?? 0) > 0.6" :filter="`url(#mm-hot${uid})`" opacity="0.55">
              <path v-for="(d, i) in m.paths" :key="i" :d="d" fill="var(--accent)" />
            </g>
            <path
              v-for="(d, i) in m.paths" :key="`p${i}`" :d="d" :fill="fillFor(weight.get(m.muscle) ?? 0)"
              stroke="var(--mm-groove)" stroke-width="0.5" stroke-linejoin="round" class="transition-[fill] duration-500"
            />
          </g>
          <path
            v-if="v.view === 'front' && weight.get('cardio')" :d="charts.front.heart" data-muscle="cardio"
            :fill="fillFor(weight.get('cardio')!)" stroke="var(--mm-groove)" stroke-width="0.5"
          />
          <g fill="none" stroke="var(--mm-groove)" stroke-width="0.45" stroke-linecap="round" opacity="0.8">
            <path v-for="(d, i) in charts[v.view].lines" :key="i" :d="d" />
          </g>
          <!-- light from above, over everything -->
          <g :fill="`url(#mm-light${uid})`" style="mix-blend-mode: soft-light">
            <path v-for="(d, i) in charts[v.view].body" :key="i" :d="d" />
          </g>
        </svg>
        <figcaption class="mt-1.5 text-center text-[11px] tracking-wide text-fg-muted uppercase">{{ t(`view.${v.view}`) }}</figcaption>
      </figure>
    </div>
    <ul class="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
      <li class="flex items-center gap-1.5"><span class="size-2.5 rounded-full bg-accent" /> {{ t('muscles.main') }}</li>
      <li v-if="helps.length" class="flex items-center gap-1.5 text-fg-muted">
        <span class="size-2.5 rounded-full" :style="{ background: fillFor(0.4) }" /> {{ t('muscles.helps') }}
      </li>
    </ul>
  </div>
</template>
