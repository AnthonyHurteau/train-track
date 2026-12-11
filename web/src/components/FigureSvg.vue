<script setup lang="ts">
/**
 * Draws a laid-out figure: body parts back to front, each outlined as one silhouette,
 * muscle glows clipped to their part, dumbbells in depth order.
 */
import { computed, useId } from 'vue'
import { muscleDots, viewDir, type Bell, type Dot, type Figure, type Vec, type View } from '@/lib/rig'
import type { Muscle } from '@/lib/types'

const props = withDefaults(
  defineProps<{
    fig: Figure
    view: View
    /** Muscle → strength 0..1. */
    glow?: { muscle: Muscle; strength: number }[]
    bells?: Bell[]
    /** Blur radius of the muscle glow; small for the crisp muscle map. */
    blur?: number
    trail?: { a: Vec; b: Vec; o: number; w: number }[]
    shadow?: boolean
    viewBox: string
  }>(),
  { glow: () => [], bells: () => [], blur: 3.2, trail: () => [], shadow: true },
)

const uid = useId()

const dotsByPart = computed(() => {
  const m = new Map<string, (Dot & { o: number })[]>()
  for (const g of props.glow) {
    for (const d of muscleDots(props.fig, props.view, g.muscle)) {
      const list = m.get(d.part) ?? []
      list.push({ ...d, o: Math.min(1, 0.25 + d.facing) * g.strength })
      m.set(d.part, list)
    }
  }
  return m
})

interface BellDraw {
  key: string
  depth: number
  handle: { x1: number; y1: number; x2: number; y2: number }
  plates: { x: number; y: number; w: number; h: number; rx: number; rot: number }[]
}
const bellDraws = computed<BellDraw[]>(() => {
  const vd = viewDir(props.view)
  return props.bells.map((b) => {
    const at = (k: number) => props.fig.place({ x: b.center.x + b.axis.x * k, y: b.center.y + b.axis.y * k, z: b.center.z + b.axis.z * k })
    const p1 = at(-b.halfLen)
    const p2 = at(b.halfLen)
    const rot = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI
    const face = Math.abs(b.axis.x * vd.x + b.axis.y * vd.y + b.axis.z * vd.z)
    const halfW = Math.max(3.2, b.plateR * face)
    const plates = [-(b.halfLen - 2), b.halfLen - 2].map((k) => {
      const c = at(k)
      return { x: c.x, y: c.y, w: halfW * 2, h: b.plateR * 2, rx: Math.min(halfW, b.plateR), rot }
    })
    return { key: b.key, depth: props.fig.depthOf(b.center) + 0.5, handle: { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }, plates }
  })
})

type Item = { kind: 'part'; part: Figure['parts'][number] } | { kind: 'bell'; bell: BellDraw }
const items = computed<Item[]>(() =>
  [
    ...props.fig.parts.map((part) => ({ kind: 'part' as const, part, depth: part.depth })),
    ...bellDraws.value.map((bell) => ({ kind: 'bell' as const, bell, depth: bell.depth })),
  ].sort((a, b) => a.depth - b.depth),
)

const shadowBox = computed(() => {
  const feet = ['l', 'r'].flatMap((s) => {
    const side = s === 'l' ? props.fig.body.left : props.fig.body.right
    return [props.fig.place(side.heel).x, props.fig.place(side.toe).x]
  })
  const lo = Math.min(...feet)
  const hi = Math.max(...feet)
  return { cx: (lo + hi) / 2, rx: (hi - lo) / 2 + 16 }
})
</script>

<template>
  <svg :viewBox="viewBox" class="block w-full" aria-hidden="true">
    <defs>
      <linearGradient :id="`body${uid}`" gradientUnits="userSpaceOnUse" x1="0" y1="20" x2="60" y2="230">
        <stop offset="0" stop-color="var(--fig-hi)" />
        <stop offset="1" stop-color="var(--fig-lo)" />
      </linearGradient>
      <linearGradient :id="`iron${uid}`" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="var(--accent)" />
        <stop offset="1" stop-color="var(--accent-2)" />
      </linearGradient>
      <radialGradient :id="`shadow${uid}`">
        <stop offset="0" stop-color="black" stop-opacity="0.32" />
        <stop offset="1" stop-color="black" stop-opacity="0" />
      </radialGradient>
      <filter :id="`glow${uid}`" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur :stdDeviation="blur" />
      </filter>
      <template v-for="it in items" :key="`c-${it.kind === 'part' ? it.part.key : it.bell.key}`">
        <clipPath v-if="it.kind === 'part'" :id="`clip-${it.part.key}${uid}`">
          <path v-for="(d, i) in it.part.paths" :key="i" :d="d" />
          <circle v-for="(c, i) in it.part.circles" :key="`c${i}`" :cx="c.x" :cy="c.y" :r="c.r" />
        </clipPath>
        <clipPath v-if="it.kind === 'part' && it.part.hair" :id="`head-${it.part.key}${uid}`">
          <circle :cx="it.part.circles![0]!.x" :cy="it.part.circles![0]!.y" :r="it.part.circles![0]!.r" />
        </clipPath>
      </template>
    </defs>

    <template v-if="shadow">
      <ellipse :cx="shadowBox.cx" :cy="fig.floor + 1" :rx="shadowBox.rx" ry="5" :fill="`url(#shadow${uid})`" />
    </template>

    <line
      v-for="(s, i) in trail" :key="`t${i}`" :x1="s.a.x" :y1="s.a.y" :x2="s.b.x" :y2="s.b.y"
      stroke="var(--accent)" :stroke-opacity="s.o" :stroke-width="s.w" stroke-linecap="round"
    />

    <template v-for="it in items" :key="it.kind === 'part' ? it.part.key : it.bell.key">
      <g v-if="it.kind === 'part'">
        <!-- silhouette outline, then the fill, so joints inside a part have no seams -->
        <g stroke="var(--bg)" stroke-width="2.6" stroke-linejoin="round" fill="var(--bg)">
          <path v-for="(d, i) in it.part.paths" :key="i" :d="d" />
          <circle v-for="(c, i) in it.part.circles" :key="`c${i}`" :cx="c.x" :cy="c.y" :r="c.r" />
        </g>
        <g :fill="`url(#body${uid})`" :opacity="it.part.far ? 0.62 : 1">
          <path v-for="(d, i) in it.part.paths" :key="i" :d="d" />
          <circle v-for="(c, i) in it.part.circles" :key="`c${i}`" :cx="c.x" :cy="c.y" :r="c.r" />
        </g>
        <g v-if="it.part.hair" :clip-path="`url(#head-${it.part.key}${uid})`">
          <circle :cx="it.part.hair.x" :cy="it.part.hair.y" :r="it.part.hair.r" fill="var(--fig-hair)" />
        </g>
        <g v-if="dotsByPart.get(it.part.key)" :clip-path="`url(#clip-${it.part.key}${uid})`">
          <g :filter="`url(#glow${uid})`">
            <circle v-for="(d, i) in dotsByPart.get(it.part.key)" :key="i" :cx="d.x" :cy="d.y" r="3.6" fill="var(--accent)" :opacity="d.o" />
          </g>
        </g>
      </g>
      <g v-else>
        <line v-bind="it.bell.handle" stroke="var(--fig-lo)" stroke-width="4.4" stroke-linecap="round" />
        <rect
          v-for="(p, i) in it.bell.plates" :key="i"
          :x="p.x - p.w / 2" :y="p.y - p.h / 2" :width="p.w" :height="p.h" :rx="p.rx"
          :transform="`rotate(${p.rot} ${p.x} ${p.y})`"
          :fill="`url(#iron${uid})`" stroke="var(--bg)" stroke-width="1.2"
        />
      </g>
    </template>
  </svg>
</template>
