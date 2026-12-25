<script setup lang="ts">
/** Animated figure for an exercise, from any camera, driven by the tempo; working muscles pulse. */
import { computed, ref, watch } from 'vue'
import { useElementVisibility, usePreferredReducedMotion } from '@vueuse/core'
import FigureSvg from './FigureSvg.vue'
import { useClock } from '@/lib/clock'
import { PHASES, bells, effort, heldItems, figureFor, placementFor, frameBox, frameAt, loopFrame, phaseDurations, poseAlong, solve3, type AnimationSpec, type Phase, type Vec, type View } from '@/lib/rig'
import type { Muscle, Tempo } from '@/lib/types'
import { t } from '@/lib/i18n'

const props = withDefaults(
  defineProps<{
    spec: AnimationSpec
    view?: View
    muscles?: { main: Muscle[]; helps: Muscle[] }
    tempo?: Tempo
    timeline?: boolean
    at?: number
    /** The set's plates per side (kg, inside out): the bells are drawn with them. Unset: generic bells. */
    plates?: number[]
    /** A fixed dumbbell of this weight (hex heads): drawn instead of plates. */
    fixedKg?: number
    /** Done without any weight: the hands are empty (same camera frame). */
    noWeight?: boolean
  }>(),
  { view: 'side', timeline: true },
)

const root = ref<HTMLElement>()
const visible = useElementVisibility(root)
const reduced = usePreferredReducedMotion()
const { now, pause, resume } = useClock({ immediate: false })
/** The same clock as `now` (epoch ms): the rep starts at its top on mount. */
const start = Date.now()
/** Time spent stopped (paused, scrolled away, a tab in the background): the loop goes on from where it stopped. */
const stoppedMs = ref(0)
let stoppedAt: number | null = start
const paused = ref(false)
watch(
  [visible, reduced, paused, () => props.at],
  ([v, r, p, at]) => {
    if (v && r !== 'reduce' && !p && at === undefined) {
      if (stoppedAt === null) return
      // `now` held its last frame while stopped: what was shown then is where it picks up
      stoppedMs.value += Date.now() - stoppedAt
      stoppedAt = null
      resume()
    } else if (stoppedAt === null) {
      stoppedAt = now.value
      pause()
    }
  },
  { immediate: true },
)

const tempo = computed(() => props.tempo ?? props.spec.tempo ?? { down: 2, pauseBottom: 0, up: 1, pauseTop: 1 })
const durations = computed(() => phaseDurations(tempo.value))
/** Seconds into the loop. Reduced motion holds the bottom of the rep. */
const seconds = computed(() => (props.at !== undefined ? props.at : reduced.value === 'reduce' ? durations.value.down : (now.value - start - stoppedMs.value) / 1000))
/** A rep's frame from the tempo, or a loop's (pedalling) at its even pace. */
const frameOf = (sec: number) => (props.spec.loop ? loopFrame(props.spec.loop, sec) : frameAt(tempo.value, sec))
const frame = computed(() => frameOf(seconds.value))

const ORIGIN = computed(() => (props.view === 'side' ? { x: 116, y: 206 } : props.view === 'quarter' ? { x: 114, y: 206 } : { x: 120, y: 206 }))
/** Fixed for the whole animation; bigger only for movements that reach outside the standing frame. */
const viewBox = computed(() => frameBox(props.spec, props.view, ORIGIN.value))
const layout = (sec: number) => {
  const body = solve3(poseAlong(props.spec.keyframes, frameOf(sec).depth))
  return figureFor(props.spec, body, props.view, ORIGIN.value)
}
const fig = computed(() => layout(seconds.value))
const bellList = computed(() => heldItems(props.noWeight ? { ...props.spec, dumbbell: undefined } : props.spec, fig.value.body, props.plates, props.fixedKg))

/** 0 at rest, 1 at the hardest point (bottom and drive): a wide range so the flex reads. */
const pulse = computed(() =>
  // a loop works steadily: a little surge with each pedal stroke (two per turn)
  props.spec.loop ? 0.6 + 0.25 * Math.abs(Math.sin(2 * Math.PI * frame.value.repT)) : Math.min(1, Math.max(0, (effort(frame.value) - 0.35) / 0.65)),
)
const glow = computed(() => [
  // helpers: a pale wash that breathes a little; main movers: dim at rest, full at the hardest point
  ...(props.muscles?.helps ?? []).map((muscle) => ({ muscle, strength: 0.12 + 0.13 * pulse.value })),
  ...(props.muscles?.main ?? []).map((muscle) => ({ muscle, strength: 0.2 + 0.8 * pulse.value })),
])

/** A fading trail behind each dumbbell. */
const trails = computed(() => {
  const db = props.spec.dumbbell
  if (!db || props.noWeight || props.at !== undefined || reduced.value === 'reduce') return []
  const pts: Vec[][] = []
  for (let i = 0; i < 16; i++) {
    // only where the bells were: the body posed and placed, not laid out (16 layouts a frame cost ~6 ms)
    const body = solve3(poseAlong(props.spec.keyframes, frameOf(seconds.value - i * 0.035).depth))
    const { place } = placementFor(props.spec, body, props.view, ORIGIN.value)
    bells(body, db.grip, db.handle, props.plates, props.fixedKg).forEach((b, j) => (pts[j] ??= []).push(place(b.center)))
  }
  return pts
    .filter((p) => Math.hypot(p[0]!.x - p.at(-1)!.x, p[0]!.y - p.at(-1)!.y) >= 1.5)
    .map((p) => p.slice(1).map((q, i) => ({ a: p[i]!, b: q, o: (1 - i / 16) * 0.55, w: 7 * (1 - i / 16) + 1 })))
})

/** Same tones as the muscle map: dark skin, lighter muscles, grooves between them. */
const FIG_TONES = {
  '--fig-hi': 'color-mix(in oklch, var(--fg) 20%, var(--bg-elev))',
  '--fig-lo': 'color-mix(in oklch, var(--fg) 13%, var(--bg-elev))',
  '--fig-muscle': 'color-mix(in oklch, var(--fg) 36%, var(--bg-elev))',
  '--fig-groove': 'color-mix(in oklch, var(--fg) 9%, var(--bg-elev))',
}
const phaseLabel = (p: Phase) => t(`phase.${p}`)
const bars = computed(() =>
  PHASES.filter((p) => p === 'down' || p === 'up' || tempo.value[p] > 0).map((p) => ({
    p,
    flex: durations.value[p],
    label: phaseLabel(p),
    sec: tempo.value[p],
    fill: frame.value.phase === p ? frame.value.phaseT : PHASES.indexOf(p) < PHASES.indexOf(frame.value.phase) ? 1 : 0,
    active: frame.value.phase === p,
  })),
)
/** Under reduced motion the figure holds still: nothing to play or pause. */
const still = computed(() => reduced.value === 'reduce')
defineExpose({ frame })
</script>

<template>
  <figure ref="root" class="relative select-none" :style="FIG_TONES">
    <div v-if="still">
      <FigureSvg :fig="fig" :view="view" :glow="glow" :bells="bellList" :trails="trails" :view-box="viewBox" />
    </div>
    <button v-else type="button" class="block w-full cursor-pointer" :aria-label="paused ? t('anim.play') : t('anim.pause')" @click="paused = !paused">
      <FigureSvg :fig="fig" :view="view" :glow="glow" :bells="bellList" :trails="trails" :view-box="viewBox" />
    </button>
    <div v-if="timeline && !spec.loop" class="mt-2 flex gap-1.5" aria-hidden="true">
      <!-- each bar as long as its phase, but never shorter than its label (French labels are longer) -->
      <div v-for="b in bars" :key="b.p" class="min-w-max" :style="{ flex: `${b.flex} 1 0` }">
        <div class="h-1 overflow-hidden rounded-full bg-border">
          <div class="h-full rounded-full bg-gradient-accent" :style="{ width: `${b.fill * 100}%` }" />
        </div>
        <p class="mt-1 truncate text-[10px] font-medium transition-colors" :class="b.active ? 'text-fg' : 'text-fg-muted'">
          {{ b.label }} <span class="tabular opacity-70">{{ t('unit.secCompact', { n: b.sec }) }}</span>
        </p>
      </div>
    </div>
  </figure>
</template>
