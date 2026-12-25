<script setup lang="ts">
/**
 * Draws a laid-out figure: body parts back to front, each outlined as one silhouette, every muscle
 * as its own shape on its part (worked ones in the accent, by strength), dumbbells around the hand
 * holding them (see `lib/layers`).
 */
import { computed, useId } from 'vue'
import { bellDepth, bellPieces, muscleRegions, neutralRegions, smoothClosed, smoothstep, type Bell, type ChairFace, type Figure, type Region, type Vec, type View } from '@/lib/rig'
import { MUSCLES, type Muscle } from '@/lib/types'
import { handOf, layers, nearSide, type Layer } from '@/lib/layers'
import BellShape, { type BellPieceDraw } from './BellShape.vue'

const props = withDefaults(
  defineProps<{
    fig: Figure
    view: View
    /** Muscle → strength 0..1. */
    glow?: { muscle: Muscle; strength: number }[]
    bells?: Bell[]
    /** One motion trail per dumbbell, newest segment first. */
    trails?: { a: Vec; b: Vec; o: number; w: number }[][]
    shadow?: boolean
    /** Soft form shading on each part. */
    shade?: boolean
    viewBox: string
  }>(),
  { glow: () => [], bells: () => [], trails: () => [], shadow: true, shade: true },
)

const uid = useId()

interface Shape extends Region {
  /** Strength 0..1 (0 = unworked). */
  w: number
  /** Flat fill for unworked shapes; worked ones use their own radial gradient. */
  fill: string
  /** Worked muscles swell a touch about their highlight as they work. */
  transform?: string
  /** Gradient stops for a worked muscle: hot at the highlight, the lit tone, a darker rim. */
  stops?: [string, string, string]
  /** 0..1: how much it glows; only muscles working hard (main movers near the bottom of the rep) glow. */
  glow?: number
  /** Not a muscle: the nearer leg segment's outline, filled again over the farther one's muscles. */
  cover?: number
}
const mix = (accent: number, other: string) => `color-mix(in oklab, var(--accent) ${Math.round(accent)}%, ${other})`
/** Muscle shapes per part: neutral tissue first, then every muscle, with its strength. */
const shapesByPart = computed(() => {
  const strength = new Map(props.glow.map((g) => [g.muscle, g.strength]))
  const m = new Map<string, Shape[]>()
  const push = (r: Region, w: number) => {
    const list = m.get(r.part) ?? []
    const shape: Shape = { ...r, w, fill: 'var(--fig-muscle)' }
    if (w > 0) {
      const k = 1 + 0.05 * w * w
      shape.transform = `translate(${r.hot.x} ${r.hot.y}) scale(${k}) translate(${-r.hot.x} ${-r.hot.y})`
      // The tint follows the strength: helpers stay a pale wash, main movers go full accent with a hot centre.
      const lit = mix(12 + 88 * w, 'var(--fig-muscle)')
      shape.stops = [`color-mix(in oklab, ${lit} ${Math.round(100 - 42 * w * w * r.hot.facing)}%, white)`, lit, mix(8 + 57 * w, 'var(--fig-muscle)')]
      shape.glow = smoothstep(0.3, 0.55, w)
    }
    list.push(shape)
    m.set(r.part, list)
  }
  for (const r of neutralRegions(props.fig, props.view)) push(r, 0)
  // Unworked first, so worked muscles sit on top where shapes overlap.
  const order = [...MUSCLES].sort((a, b) => (strength.get(a) ?? 0) - (strength.get(b) ?? 0))
  for (const mu of order) for (const r of muscleRegions(props.fig, props.view, mu as Muscle)) push(r, strength.get(mu) ?? 0)
  // legs: the farther segment's muscles, then the nearer segment over them
  for (const p of props.fig.parts) {
    const list = m.get(p.key)
    if (!p.segments?.cover || !list) continue
    const near = p.segments.near
    const cover: Shape = { part: p.key, d: p.segments[near], hot: { x: 0, y: 0, r: 0, facing: 0 }, w: 0, fill: '', cover: p.segments.cover }
    m.set(p.key, [...list.filter((r) => r.seg !== near), cover, ...list.filter((r) => r.seg === near)])
  }
  return m
})

interface BellDraw {
  key: string
  depth: number
  /** The forearm part holding it; with `half`, which side of the grip (see `lib/layers`). */
  hand?: string
  half?: 'back' | 'front'
  /** Coaxial cylinders, far to near: each a rounded box (the hull of its two end ellipses) and its near face. */
  pieces: BellPieceDraw[]
}
const bellDraws = computed<BellDraw[]>(() => {
  const vd = props.fig.toViewer
  return props.bells.flatMap((b): BellDraw[] => {
    const at = (k: number) => props.fig.place({ x: b.center.x + b.axis.x * k, y: b.center.y + b.axis.y * k, z: b.center.z + b.axis.z * k })
    const toward = b.axis.x * vd.x + b.axis.y * vd.y + b.axis.z * vd.z
    const face = Math.abs(toward)
    const e1 = at(BELL_HALF_OF(b))
    const e0 = at(-BELL_HALF_OF(b))
    const rot = (Math.atan2(e1.y - e0.y, e1.x - e0.x) * 180) / Math.PI
    const all = bellPieces(b)
    const pieces = all
      .sort((p, q) => (p.k0 + p.k1) * toward - (q.k0 + q.k1) * toward)
      .map((p) => {
        const c0 = at(p.k0)
        const c1 = at(p.k1)
        const len = Math.hypot(c1.x - c0.x, c1.y - c0.y)
        const rx = Math.max(0.05, p.r * face)
        const nearK = toward >= 0 ? p.k1 : p.k0
        const near = at(nearK)
        // an ab wheel's spokes, on its near face (its axle runs across the body): out from the hub, turning as it rolls
        const spokes =
          p.kind === 'tyre' && face > 0.2
            ? [0, 1, 2, 3, 4].map((i) => {
                const a = (((p.spin ?? 0) + i * 72) * Math.PI) / 180
                const rim = (r: number) => props.fig.place({ x: b.center.x + b.axis.x * nearK, y: b.center.y - Math.cos(a) * r, z: b.center.z + Math.sin(a) * r })
                return { a: rim(p.r * 0.2), b: rim(p.r * 0.66) }
              })
            : undefined
        return {
          kind: p.kind,
          x: (c0.x + c1.x) / 2,
          y: (c0.y + c1.y) / 2,
          w: len + 2 * rx,
          h: 2 * p.r,
          rx,
          ry: p.r,
          rot,
          spokes,
          // a plate's near face shows once it turns towards the camera
          face: (p.kind === 'plate' || p.kind === 'hex' || p.kind === 'coil' || p.kind === 'frame' || p.kind === 'tyre') && face > 0.2 ? { x: near.x, y: near.y, rx: rx * 0.999, ry: p.r * 0.999 } : undefined,
        }
      })
    const depth = bellDepth(b, props.fig)
    // held in one hand: split at the grip, the half beyond it (and the grip) behind the fist
    const hand = handOf(b.key)
    if (!hand) return [{ key: b.key, depth, pieces }]
    // a gripper (its own pieces) runs through the fist: all of it behind the hand, its ends showing past it
    const front = all.map((p) => !b.pieces && nearSide(p.k0, p.k1, toward))
    return [
      { key: `${b.key}-back`, depth, hand, half: 'back', pieces: pieces.filter((_, i) => !front[i]) },
      { key: `${b.key}-front`, depth, hand, half: 'front', pieces: pieces.filter((_, i) => front[i]) },
    ]
  })
})
const BELL_HALF_OF = (b: Bell) => Math.max(...bellPieces(b).map((p) => p.k1))

/** The trail as one closed shape: a round head at the weight, tapering to a point along the path. */
function cometOf(t: { a: Vec; b: Vec; o: number; w: number }[]) {
  if (!t.length) return null
  const pts = [t[0]!.a, ...t.map((s) => s.b)]
  const half = [t[0]!.w / 2, ...t.map((s, i) => (i === t.length - 1 ? 0.3 : s.w / 2))]
  const left: Vec[] = []
  const right: Vec[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!
    const b = pts[Math.min(pts.length - 1, i + 1)]!
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const nx = -(b.y - a.y) / len
    const ny = (b.x - a.x) / len
    left.push({ x: pts[i]!.x + nx * half[i]!, y: pts[i]!.y + ny * half[i]! })
    right.push({ x: pts[i]!.x - nx * half[i]!, y: pts[i]!.y - ny * half[i]! })
  }
  // Round head: a half circle ahead of the first point, away from the tail.
  const h = pts[0]!
  const n = pts[1]!
  const back = Math.atan2(n.y - h.y, n.x - h.x)
  const head: Vec[] = []
  for (let k = 1; k < 8; k++) {
    const ang = back + (3 * Math.PI) / 2 - (Math.PI * k) / 8 // from the right edge round the front to the left edge
    head.push({ x: h.x + Math.cos(ang) * half[0]!, y: h.y + Math.sin(ang) * half[0]! })
  }
  return { d: smoothClosed([...left, ...right.reverse(), ...head]), head: h, tail: pts.at(-1)!, o: t[0]!.o }
}
const comets = computed(() => props.trails.map(cometOf).filter((c) => c !== null))

/** Chrome for the bar, collars and spin-lock nuts. */
const STEEL = {
  '--steel': 'color-mix(in oklch, var(--fg) 62%, var(--bg-elev))',
  '--steel-lo': 'color-mix(in oklch, var(--fg) 40%, var(--bg-elev))',
}
/** The chair: muted, so it stays behind the figure; seat and backrest a touch lighter than the legs; end faces in shadow. */
const CHAIR_FILL: Record<ChairFace['tone'], string> = {
  seat: 'color-mix(in oklch, var(--fg) 34%, var(--bg-elev))',
  seatEnd: 'color-mix(in oklch, var(--fg) 24%, var(--bg-elev))',
  frame: 'color-mix(in oklch, var(--fg) 30%, var(--bg-elev))',
  frameEnd: 'color-mix(in oklch, var(--fg) 21%, var(--bg-elev))',
}

type Part = Figure['parts'][number]
/**
 * Consecutive parts of one group draw as a run: one silhouette, then the parts, shaded together; a held
 * bell's back half splits the parts (and the shading pass) just before its forearm.
 */
type Item = Layer<Part, BellDraw> & { segs?: { parts: { p: Part; pi: number }[]; bell?: BellDraw }[] }
const items = computed<Item[]>(() =>
  layers(props.fig.parts, bellDraws.value).map((l) => {
    if (l.kind !== 'run') return l
    const segs: NonNullable<Item['segs']> = [{ parts: [] }]
    l.parts.forEach((p, pi) => {
      for (const u of l.under.filter((u) => u.before === pi)) {
        segs.at(-1)!.bell = u.bell
        segs.push({ parts: [] })
      }
      segs.at(-1)!.parts.push({ p, pi })
    })
    return { ...l, segs }
  }),
)
const parts = computed(() => props.fig.parts)

const shadowBox = computed(() => {
  const { x0, x1 } = props.fig.contact
  return { cx: (x0 + x1) / 2, rx: (x1 - x0) / 2 + 16 }
})
</script>

<template>
  <svg :viewBox="viewBox" class="block w-full" aria-hidden="true" :style="STEEL">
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
      <!-- form shading: light from the top left, a soft shadow along the lower right of each silhouette -->
      <filter :id="`shade${uid}`" x="-10%" y="-10%" width="120%" height="120%">
        <feGaussianBlur in="SourceAlpha" stdDeviation="2.4" result="b" />
        <feOffset in="b" dx="-2.2" dy="-1.6" result="o" />
        <feComposite in="SourceAlpha" in2="o" operator="out" result="rim" />
        <feFlood flood-color="black" flood-opacity="0.28" />
        <feComposite in2="rim" operator="in" result="dark" />
        <feOffset in="b" dx="1.6" dy="1.4" result="o2" />
        <feComposite in="SourceAlpha" in2="o2" operator="out" result="rim2" />
        <feFlood flood-color="white" flood-opacity="0.16" />
        <feComposite in2="rim2" operator="in" result="lite" />
        <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="dark" /><feMergeNode in="lite" /></feMerge>
      </filter>
      <filter :id="`glow${uid}`" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="3.4" />
      </filter>
      <filter :id="`trail${uid}`" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="0.8" />
      </filter>
      <filter :id="`core${uid}`" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="1.4" />
      </filter>
      <radialGradient :id="`fade${uid}`">
        <stop offset="0.55" stop-color="black" />
        <stop offset="1" stop-color="black" stop-opacity="0" />
      </radialGradient>
      <template v-for="p in parts" :key="`c-${p.key}`">
        <clipPath :id="`clip-${p.key}${uid}`">
          <path v-for="(d, i) in p.paths" :key="i" :d="d" />
        </clipPath>
        <mask v-if="p.fade" :id="`fade-${p.key}${uid}`" maskUnits="userSpaceOnUse" x="-1000" y="-1000" width="3000" height="3000">
          <rect x="-1000" y="-1000" width="3000" height="3000" fill="white" />
          <ellipse :cx="p.fade.x" :cy="p.fade.y" :rx="p.fade.rx" :ry="p.fade.ry" :fill="`url(#fade${uid})`" :opacity="p.fade.strength" />
        </mask>
      </template>
    </defs>

    <template v-if="shadow">
      <ellipse :cx="shadowBox.cx" :cy="fig.floor + 1" :rx="shadowBox.rx" ry="5" :fill="`url(#shadow${uid})`" />
    </template>


    <!-- the chair, behind the body that sits on it -->
    <g v-if="fig.chair" stroke="var(--bg)" stroke-width="1.1" stroke-linejoin="round">
      <template v-for="(b, i) in fig.chair" :key="`c${i}`">
        <path :d="b.d" :fill="CHAIR_FILL[b.tone]" />
        <path v-if="b.rim" :d="b.rim" stroke="color-mix(in oklch, var(--fg) 48%, var(--bg-elev))" stroke-opacity="0.55" stroke-width="0.9" stroke-linecap="round" fill="none" />
      </template>
    </g>

    <template v-for="it in items" :key="it.key">
      <g v-if="it.kind === 'run'">
        <!-- silhouette of the whole run, then each part's fill; a part's own outline only where it lies over the others -->
        <g stroke="var(--bg)" stroke-width="2.6" stroke-linejoin="round" fill="var(--bg)">
          <template v-for="p in it.parts" :key="p.key"><path v-for="(d, i) in p.paths" :key="i" :d="d" /></template>
        </g>
        <template v-for="(seg, si) in it.segs" :key="si">
          <g :filter="shade ? `url(#shade${uid})` : undefined">
            <g v-for="{ p, pi } in seg.parts" :key="p.key">
              <g
                v-if="pi > 0 && (p.edge ?? 1) > 0.01" stroke="var(--bg)" stroke-width="2.6" stroke-linejoin="round" fill="none"
                :stroke-opacity="p.edge ?? 1" :mask="p.fade ? `url(#fade-${p.key}${uid})` : undefined"
              >
                <path v-for="(d, i) in p.paths" :key="i" :d="d" />
              </g>
              <g :fill="`url(#body${uid})`" :opacity="p.dim ?? (p.far ? 0.62 : 1)">
                <path v-for="(d, i) in p.paths" :key="i" :d="d" />
              </g>
              <g v-if="shapesByPart.get(p.key)" :clip-path="`url(#clip-${p.key}${uid})`" :opacity="p.dim ?? (p.far ? 0.62 : 1)">
                <template v-for="(r, i) in shapesByPart.get(p.key)" :key="i">
                  <radialGradient v-if="r.stops" :id="`mg-${p.key}-${i}${uid}`" gradientUnits="userSpaceOnUse" :cx="r.hot.x" :cy="r.hot.y" :r="r.hot.r * 1.7">
                    <stop offset="0" :stop-color="r.stops[0]" />
                    <stop offset="0.45" :stop-color="r.stops[1]" />
                    <stop offset="1" :stop-color="r.stops[2]" />
                  </radialGradient>
                  <path v-if="r.cover" :d="r.d" :opacity="r.cover" :fill="`url(#body${uid})`" stroke="var(--bg)" stroke-width="1.8" stroke-opacity="0.85" stroke-linejoin="round" />
                  <path
                    v-else
                    :d="r.d" :transform="r.transform" :fill="r.stops ? `url(#mg-${p.key}-${i}${uid})` : r.fill"
                    stroke="var(--fig-groove)" stroke-width="0.7" stroke-linejoin="round"
                  />
                </template>
                <!-- working muscles light up from their highlight: a wide glow spilling onto the limb, and a hot core -->
                <g style="mix-blend-mode: screen">
                  <template v-for="(r, i) in shapesByPart.get(p.key)" :key="`g${i}`">
                    <template v-if="r.glow && r.glow > 0.01">
                      <ellipse :cx="r.hot.x" :cy="r.hot.y" :rx="r.hot.r * 1.5" :ry="r.hot.r * 1.5" fill="var(--accent)" :opacity="Math.min(1, r.glow * r.w * (0.45 + 0.6 * r.hot.facing))" :filter="`url(#glow${uid})`" />
                      <ellipse :cx="r.hot.x" :cy="r.hot.y" :rx="r.hot.r * 0.55" :ry="r.hot.r * 0.55" fill="color-mix(in oklab, var(--accent) 50%, white)" :opacity="0.7 * r.glow * r.w * r.w * r.hot.facing" :filter="`url(#core${uid})`" />
                    </template>
                  </template>
                </g>
              </g>
              <g v-if="p.lines?.length" :clip-path="`url(#clip-${p.key}${uid})`" stroke="var(--fig-groove)" stroke-opacity="0.8" stroke-width="0.7" fill="none" stroke-linecap="round" stroke-linejoin="round">
                <path v-for="(d, i) in p.lines" :key="i" :d="d" />
              </g>
            </g>
          </g>
          <BellShape v-if="seg.bell" :pieces="seg.bell.pieces" :uid="uid" />
        </template>
      </g>
      <BellShape v-else :pieces="it.bell.pieces" :uid="uid" />
    </template>

    <!-- motion trail of the weight: one comet (round head, tapering tail) over the body, translucent and
         lightening, so it reads as light, not as an object -->
    <g v-for="(comet, ci) in comets" :key="ci" style="mix-blend-mode: screen" :filter="`url(#trail${uid})`">
      <linearGradient :id="`comet${ci}${uid}`" gradientUnits="userSpaceOnUse" :x1="comet.head.x" :y1="comet.head.y" :x2="comet.tail.x" :y2="comet.tail.y">
        <stop offset="0" stop-color="color-mix(in oklab, var(--accent) 80%, white)" :stop-opacity="Math.min(0.85, comet.o * 1.6)" />
        <stop offset="0.4" stop-color="var(--accent)" :stop-opacity="comet.o" />
        <stop offset="1" stop-color="var(--accent)" stop-opacity="0" />
      </linearGradient>
      <path :d="comet.d" :fill="`url(#comet${ci}${uid})`" />
    </g>
  </svg>
</template>
