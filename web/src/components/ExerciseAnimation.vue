<script setup lang="ts">
/**
 * Animated side-view figure: tapered capsule limbs with depth (far side dimmed), floor
 * shadow, tempo-driven easing, a motion trail on the weight, and a pulse on the working muscles.
 */
import { computed, ref, useId, watch } from 'vue'
import { useElementVisibility, usePreferredReducedMotion } from '@vueuse/core'
import { useClock } from '@/lib/clock'
import {
  BONES, MUSCLE_SPOTS, PHASES, effort, frameAt, phaseDurations, poseAlong, solve,
  type AnimationSpec, type Phase, type SegmentName, type Skeleton, type Vec,
} from '@/lib/rig'
import type { Muscle, Tempo } from '@/lib/types'

const props = withDefaults(
  defineProps<{ spec: AnimationSpec; muscles?: { main: Muscle[]; helps: Muscle[] }; tempo?: Tempo; timeline?: boolean; at?: number }>(),
  { timeline: true },
)

const uid = useId()
const root = ref<HTMLElement>()
const visible = useElementVisibility(root)
const reduced = usePreferredReducedMotion()
const { now, pause, resume } = useClock({ immediate: false })
const start = performance.now()
const paused = ref(false)
watch(
  [visible, reduced, paused, () => props.at],
  ([v, r, p, at]) => (v && r !== 'reduce' && !p && at === undefined ? resume() : pause()),
  { immediate: true },
)

const tempo = computed(() => props.tempo ?? props.spec.tempo ?? { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 })
const durations = computed(() => phaseDurations(tempo.value))
const total = computed(() => PHASES.reduce((s, p) => s + durations.value[p], 0))
/** Seconds into the loop. Reduced motion shows the bottom of the rep, still. */
const seconds = computed(() =>
  props.at !== undefined ? props.at : reduced.value === 'reduce' ? durations.value.down : (now.value - start) / 1000,
)
const frame = computed(() => frameAt(tempo.value, seconds.value))

const ORIGIN = { x: 116, y: 206 }
const skeletonAt = (sec: number): Skeleton =>
  solve(poseAlong(props.spec.keyframes, frameAt(tempo.value, sec).depth), props.spec.anchor, ORIGIN)
const sk = computed(() => skeletonAt(seconds.value))

// ── Geometry helpers ────────────────────────────────────────────────────────

/** Tapered capsule from a (radius r1) to b (radius r2), using the outer tangents. */
function capsule(a: Vec, b: Vec, r1: number, r2: number): string {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const d = Math.hypot(dx, dy) || 0.001
  const u = { x: dx / d, y: dy / d }
  const n = { x: -u.y, y: u.x }
  const s = Math.max(-0.95, Math.min(0.95, (r1 - r2) / d))
  const c = Math.sqrt(1 - s * s)
  const w1 = { x: n.x * c + u.x * s, y: n.y * c + u.y * s }
  const w2 = { x: -n.x * c + u.x * s, y: -n.y * c + u.y * s }
  const p = (o: Vec, w: Vec, r: number) => `${(o.x + w.x * r).toFixed(2)},${(o.y + w.y * r).toFixed(2)}`
  return `M${p(a, w1, r1)}L${p(b, w1, r2)}A${r2},${r2} 0 0 0 ${p(b, w2, r2)}L${p(a, w2, r1)}A${r1},${r1} 0 1 0 ${p(a, w1, r1)}Z`
}

const R = { thigh: [11, 7.2], shin: [7.2, 4.6], upperArm: [6.8, 5.2], forearm: [5.2, 3.9], foot: [4.4, 2.8], torso: [14.5, 16.5] } as const

interface Seg {
  a: Vec
  b: Vec
  r: readonly [number, number]
  /** +1 if "front" is to the left of a→b. */
  frontSign: 1 | -1
}
function segments(s: Skeleton, side: 'near' | 'far'): Record<SegmentName, Seg> {
  const { arm, leg } = s[side]
  return {
    // Torso runs upwards, so its front is on the other side.
    torso: { a: s.pelvis, b: s.chest, r: R.torso, frontSign: -1 },
    upperArm: { a: arm.shoulder, b: arm.elbow, r: R.upperArm, frontSign: 1 },
    forearm: { a: arm.elbow, b: arm.wrist, r: R.forearm, frontSign: 1 },
    thigh: { a: leg.hip, b: leg.knee, r: R.thigh, frontSign: 1 },
    shin: { a: leg.knee, b: leg.ankle, r: R.shin, frontSign: 1 },
  }
}

/** Glow blobs for the muscles at work, placed on the front or back of their segment. */
function glows(s: Skeleton, side: 'near' | 'far', only: SegmentName[]) {
  const segs = segments(s, side)
  const out: { d: string; main: boolean; key: string }[] = []
  const add = (list: Muscle[], main: boolean) => {
    for (const m of list) {
      for (const spot of MUSCLE_SPOTS[m] ?? []) {
        if (!only.includes(spot.seg)) continue
        const g = segs[spot.seg]
        const at = (t: number): Vec => ({ x: g.a.x + (g.b.x - g.a.x) * t, y: g.a.y + (g.b.y - g.a.y) * t })
        const dx = g.b.x - g.a.x
        const dy = g.b.y - g.a.y
        const d = Math.hypot(dx, dy) || 1
        // Left normal of a→b in screen space is (dy, -dx)/d … flipped to point at the muscle's face.
        const k = spot.face * g.frontSign
        const off = { x: (dy / d) * k, y: (-dx / d) * k }
        const r = ((g.r[0] + g.r[1]) / 2) * 0.62
        const shift = (v: Vec): Vec => ({ x: v.x + off.x * r * 0.75, y: v.y + off.y * r * 0.75 })
        out.push({ d: capsule(shift(at(spot.from)), shift(at(spot.to)), r, r * 0.8), main, key: `${m}-${spot.seg}-${side}` })
      }
    }
  }
  add(props.muscles?.helps ?? [], false)
  add(props.muscles?.main ?? [], true)
  return out
}

const pulse = computed(() => effort(frame.value))
const glowOpacity = (main: boolean) => (main ? 0.3 + 0.7 * pulse.value : 0.08 + 0.2 * pulse.value)

function limbPaths(s: Skeleton, side: 'near' | 'far') {
  const segs = segments(s, side)
  const { leg } = s[side]
  return {
    leg: [capsule(segs.thigh.a, segs.thigh.b, ...R.thigh), capsule(segs.shin.a, segs.shin.b, ...R.shin), capsule(leg.heel, leg.toe, ...R.foot)],
    arm: [capsule(segs.upperArm.a, segs.upperArm.b, ...R.upperArm), capsule(segs.forearm.a, segs.forearm.b, ...R.forearm)],
  }
}

/** Depth: the far side sits a touch up and back. */
const FAR_SHIFT = { x: -3, y: -1.5 }
const farSk = computed<Skeleton>(() => {
  const s = sk.value
  const mv = (v: Vec) => ({ x: v.x + FAR_SHIFT.x, y: v.y + FAR_SHIFT.y })
  const { arm, leg } = s.far
  return {
    ...s,
    far: {
      arm: { shoulder: mv(arm.shoulder), elbow: mv(arm.elbow), wrist: mv(arm.wrist) },
      leg: { hip: mv(leg.hip), knee: mv(leg.knee), ankle: mv(leg.ankle), heel: mv(leg.heel), toe: mv(leg.toe) },
    },
  }
})
const near = computed(() => limbPaths(sk.value, 'near'))
const far = computed(() => limbPaths(farSk.value, 'far'))
const torso = computed(() => capsule(sk.value.pelvis, sk.value.chest, ...R.torso))
const neckPath = computed(() => capsule(sk.value.chest, sk.value.neck, 6, 5))
const hand = (s: Skeleton, side: 'near' | 'far') => {
  const { elbow, wrist } = s[side].arm
  const d = Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y) || 1
  return { x: wrist.x + ((wrist.x - elbow.x) / d) * 3.5, y: wrist.y + ((wrist.y - elbow.y) / d) * 3.5 }
}

const glowLeg = computed(() => glows(sk.value, 'near', ['thigh', 'shin']))
const glowArm = computed(() => glows(sk.value, 'near', ['upperArm', 'forearm']))
const glowTorso = computed(() => glows(sk.value, 'near', ['torso']))
const glowFar = computed(() => glows(farSk.value, 'far', ['thigh', 'shin']))

// ── Dumbbell + trail ────────────────────────────────────────────────────────

function bellAt(s: Skeleton): Vec | null {
  if (!props.spec.dumbbell) return null
  if (props.spec.dumbbell.grip === 'goblet') {
    const a = hand(s, 'near')
    return { x: a.x + 1, y: a.y + 15 }
  }
  return hand(s, 'near')
}
const bell = computed(() => bellAt(sk.value))
const TRAIL = 16
const trail = computed(() => {
  if (!bell.value || props.at !== undefined || reduced.value === 'reduce') return []
  const pts: Vec[] = []
  for (let i = 0; i < TRAIL; i++) {
    const b = bellAt(skeletonAt(seconds.value - i * 0.035))
    if (b) pts.push(b)
  }
  const moving = Math.hypot(pts[0]!.x - pts.at(-1)!.x, pts[0]!.y - pts.at(-1)!.y) > 1.5
  if (!moving) return []
  return pts.slice(1).map((p, i) => ({ a: pts[i]!, b: p, o: (1 - i / TRAIL) * 0.55, w: 6 * (1 - i / TRAIL) + 1 }))
})

// ── Floor shadow ────────────────────────────────────────────────────────────

const shadow = computed(() => {
  const s = sk.value
  const xs = [s.near.leg.heel.x, s.near.leg.toe.x, s.pelvis.x, s.chest.x]
  const lo = Math.min(...xs)
  const hi = Math.max(...xs)
  return { cx: (lo + hi) / 2, rx: (hi - lo) / 2 + 14, y: s.floor }
})

// ── Timeline ────────────────────────────────────────────────────────────────

const PHASE_LABEL: Record<Phase, string> = { down: 'Lower', pauseBottom: 'Hold', up: 'Drive', pauseTop: 'Reset' }
const bars = computed(() =>
  PHASES.filter((p) => p === 'down' || p === 'up' || tempo.value[p] > 0).map((p) => ({
    p,
    flex: durations.value[p],
    label: PHASE_LABEL[p],
    sec: tempo.value[p],
    fill: frame.value.phase === p ? frame.value.phaseT : PHASES.indexOf(p) < PHASES.indexOf(frame.value.phase) ? 1 : 0,
    active: frame.value.phase === p,
  })),
)
defineExpose({ frame, total })
</script>

<template>
  <figure ref="root" class="relative select-none" :style="{ '--fig-hi': 'color-mix(in oklch, var(--fg) 82%, var(--bg))', '--fig-lo': 'color-mix(in oklch, var(--fg) 52%, var(--bg))' }">
    <button
      type="button"
      class="block w-full cursor-pointer"
      :aria-label="paused ? 'Play animation' : 'Pause animation'"
      @click="paused = !paused"
    >
      <svg viewBox="34 22 170 200" class="block w-full" role="img" aria-hidden="true">
        <defs>
          <linearGradient :id="`body${uid}`" gradientUnits="userSpaceOnUse" x1="60" y1="30" x2="170" y2="215">
            <stop offset="0" stop-color="var(--fig-hi)" />
            <stop offset="1" stop-color="var(--fig-lo)" />
          </linearGradient>
          <radialGradient :id="`head${uid}`" cx="0.38" cy="0.32" r="0.75">
            <stop offset="0" stop-color="var(--fig-hi)" />
            <stop offset="1" stop-color="var(--fig-lo)" />
          </radialGradient>
          <linearGradient :id="`floor${uid}`" x1="0" x2="1">
            <stop offset="0" stop-color="var(--border)" stop-opacity="0" />
            <stop offset="0.5" stop-color="var(--border)" />
            <stop offset="1" stop-color="var(--border)" stop-opacity="0" />
          </linearGradient>
          <radialGradient :id="`shadow${uid}`">
            <stop offset="0" stop-color="black" stop-opacity="0.35" />
            <stop offset="1" stop-color="black" stop-opacity="0" />
          </radialGradient>
          <linearGradient :id="`iron${uid}`" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="var(--accent)" />
            <stop offset="1" stop-color="var(--accent-2)" />
          </linearGradient>
          <filter :id="`glow${uid}`" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="3.2" />
          </filter>
          <filter :id="`glowSoft${uid}`" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
        </defs>

        <!-- floor -->
        <line x1="34" x2="204" :y1="shadow.y" :y2="shadow.y" :stroke="`url(#floor${uid})`" stroke-width="1.5" />
        <ellipse :cx="shadow.cx" :cy="shadow.y + 1" :rx="shadow.rx" ry="5" :fill="`url(#shadow${uid})`" />

        <!-- far side, dimmed -->
        <g opacity="0.5">
          <path v-for="(d, i) in far.leg" :key="`fl${i}`" :d="d" :fill="`url(#body${uid})`" />
          <path v-for="g in glowFar" :key="g.key" :d="g.d" fill="var(--accent)" :filter="`url(#glow${uid})`" :opacity="glowOpacity(g.main)" />
          <path v-for="(d, i) in far.arm" :key="`fa${i}`" :d="d" :fill="`url(#body${uid})`" />
        </g>

        <!-- trunk and head: outline pass, then fill, so only the silhouette is outlined -->
        <g stroke="var(--bg)" stroke-width="2.6" stroke-linejoin="round" fill="var(--bg)">
          <path :d="neckPath" /><path :d="torso" /><circle :cx="sk.head.x" :cy="sk.head.y" :r="BONES.head" />
        </g>
        <path :d="neckPath" :fill="`url(#body${uid})`" />
        <path :d="torso" :fill="`url(#body${uid})`" />
        <path v-for="g in glowTorso" :key="g.key" :d="g.d" fill="var(--accent)" :filter="`url(#glowSoft${uid})`" :opacity="glowOpacity(g.main)" />
        <circle :cx="sk.head.x" :cy="sk.head.y" :r="BONES.head" :fill="`url(#head${uid})`" />

        <!-- near leg -->
        <g stroke="var(--bg)" stroke-width="2.6" stroke-linejoin="round" fill="var(--bg)">
          <path v-for="(d, i) in near.leg" :key="`nlo${i}`" :d="d" />
        </g>
        <path v-for="(d, i) in near.leg" :key="`nl${i}`" :d="d" :fill="`url(#body${uid})`" />
        <path v-for="g in glowLeg" :key="g.key" :d="g.d" fill="var(--accent)" :filter="`url(#glow${uid})`" :opacity="glowOpacity(g.main)" />

        <!-- weight trail + dumbbell -->
        <line
          v-for="(s, i) in trail" :key="`t${i}`" :x1="s.a.x" :y1="s.a.y" :x2="s.b.x" :y2="s.b.y"
          stroke="var(--accent)" :stroke-opacity="s.o" :stroke-width="s.w" stroke-linecap="round"
        />
        <g v-if="bell && spec.dumbbell?.grip === 'goblet'" :transform="`translate(${bell.x} ${bell.y})`">
          <rect x="-2.2" y="-14" width="4.4" height="28" rx="1.8" fill="var(--fig-lo)" />
          <rect x="-12" y="-19" width="24" height="9" rx="2.8" :fill="`url(#iron${uid})`" stroke="var(--bg)" stroke-width="1.2" />
          <rect x="-12" y="10" width="24" height="9" rx="2.8" :fill="`url(#iron${uid})`" stroke="var(--bg)" stroke-width="1.2" />
          <rect x="-10" y="-17.8" width="20" height="1.8" rx="0.9" fill="white" opacity="0.4" />
          <rect x="-10" y="11.2" width="20" height="1.8" rx="0.9" fill="white" opacity="0.3" />
        </g>
        <circle v-else-if="bell" :cx="bell.x" :cy="bell.y" r="9" :fill="`url(#iron${uid})`" stroke="var(--bg)" stroke-width="1.2" />

        <!-- near arm on top -->
        <g stroke="var(--bg)" stroke-width="2.6" stroke-linejoin="round" fill="var(--bg)">
          <path v-for="(d, i) in near.arm" :key="`nao${i}`" :d="d" />
          <circle :cx="hand(sk, 'near').x" :cy="hand(sk, 'near').y" r="5" />
        </g>
        <g>
          <path v-for="(d, i) in near.arm" :key="`na${i}`" :d="d" :fill="`url(#body${uid})`" />
          <circle :cx="hand(sk, 'near').x" :cy="hand(sk, 'near').y" r="5" :fill="`url(#body${uid})`" />
        </g>
        <path v-for="g in glowArm" :key="g.key" :d="g.d" fill="var(--accent)" :filter="`url(#glow${uid})`" :opacity="glowOpacity(g.main)" />
      </svg>
    </button>

    <div v-if="timeline" class="mt-2 flex gap-1.5" aria-hidden="true">
      <div v-for="b in bars" :key="b.p" class="min-w-0" :style="{ flex: b.flex }">
        <div class="h-1 overflow-hidden rounded-full bg-border">
          <div class="h-full rounded-full bg-gradient-accent" :style="{ width: `${b.fill * 100}%` }" />
        </div>
        <p class="mt-1 truncate text-[10px] font-medium transition-colors" :class="b.active ? 'text-fg' : 'text-fg-muted'">
          {{ b.label }} <span class="tabular opacity-70">{{ b.sec }}s</span>
        </p>
      </div>
    </div>
  </figure>
</template>
