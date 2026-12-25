<script setup lang="ts">
/** Session mode: one step at a time through the workout, logging sets, resting in between. */
import { copyData } from '@/lib/utils'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useElementSize, useEventListener, usePreferredReducedMotion, useWakeLock, useWindowScroll } from '@vueuse/core'
import { useClock } from '@/lib/clock'
import { AnimatePresence, motion } from 'motion-v'
import { Check, ChevronLeft, ChevronRight, Dumbbell, History, ListOrdered, ListPlus, PlayCircle, SkipForward, Timer, TrendingUp, X } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import Sheet from '@/components/ui/Sheet.vue'
import Stepper from '@/components/ui/Stepper.vue'
import KeyBadge from '@/components/KeyBadge.vue'
import { workoutName } from '@/lib/workout-text'
import EquipmentSheet from '@/components/EquipmentSheet.vue'
import DifficultySlider from '@/components/session/DifficultySlider.vue'
import WeightPicker from '@/components/session/WeightPicker.vue'
import TimedSet from '@/components/session/TimedSet.vue'
import RestOverlay from '@/components/session/RestOverlay.vue'
import SessionDone from '@/components/session/SessionDone.vue'
import ExerciseHowTo from '@/components/exercise/ExerciseHowTo.vue'
import SwipeTabs from '@/components/ui/SwipeTabs.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { blockLabel, describeTempo, formatTarget } from '@/lib/format'
import { draftFor, formatClock, nextInSuperset, prefill, startFrom, upNext } from '@/lib/session'
import { itemsInRound } from '@/lib/session-plan'
import { t as tr } from '@/lib/i18n' // `t` is the training store here
import { errorText } from '@/lib/api'
import SessionEditSheet from '@/components/session/SessionEditSheet.vue'
import SessionPlanSheet from '@/components/session/SessionPlanSheet.vue'
import SessionClock from '@/components/session/SessionClock.vue'
import { dumbbellsUsed, formatKg, lastWeightText, weightText } from '@/lib/plates'
import { progressionHint } from '@/lib/progression'
import { buzz, unlockAudio } from '@/lib/haptics'
import { alarmSync, alertStatus, alertsOn } from '@/lib/rest-alerts'
import type { LoggedSet, SessionLog } from '@/lib/types'
import UserMenu from '@/components/UserMenu.vue'
import { shownName } from '@/lib/exercise-text'

const router = useRouter()
const lib = useLibrary()
const t = useTraining()

const leaving = ref(false)
const platesOpen = ref(false)
const editOpen = ref(false)
const planOpen = ref(false)
const saving = ref(false)
const saveError = ref('')
const saved = ref<SessionLog | null>(null)
const direction = ref(1)

/** The header (workout, progress, block and round) stays on top; it gets a backdrop once the page scrolls under it. */
const sticky = ref<HTMLElement>()
const { height: stickyHeight } = useElementSize(sticky, undefined, { box: 'border-box' })
const { y: scrollY } = useWindowScroll()
const scrolled = computed(() => scrollY.value > 4)
// Keyboard focus scrolled into view lands below the header (and the tabs stuck under it), not behind it.
const TABS_PX = 64
watch(stickyHeight, (h) => (document.documentElement.style.scrollPaddingTop = h ? `${Math.ceil(h) + TABS_PX}px` : ''))
onUnmounted(() => (document.documentElement.style.scrollPaddingTop = ''))

const wake = useWakeLock()
onMounted(async () => {
  if (!t.active && !saved.value) return router.replace('/')
  if (t.active && !t.workout) {
    t.discard()
    return router.replace('/')
  }
  void wake.request('screen').catch(() => {})
  await Promise.allSettled([t.loadLogs(), t.loadInventory()])
})

const step = computed(() => t.step)
const exercise = computed(() => (step.value ? lib.exerciseById.get(step.value.exerciseId) : undefined))
const block = computed(() => (step.value ? t.plan[step.value.block] : undefined))
/** The exercises of this round of the block (an exercise added or dropped on the go changes them). */
const round = computed(() => (block.value && step.value ? itemsInRound(block.value, step.value.round) : []))
const timed = computed(() => exercise.value?.tracking === 'time' || step.value?.target.durationSec !== undefined)
const weighted = computed(() => exercise.value?.equipment === 'dumbbell')
const last = computed(() =>
  step.value && t.active ? prefill(t.logs, t.active.workoutId, step.value.exerciseId, step.value.round, step.value.block) : undefined,
)
const progress = computed(() => (t.active && t.steps.length ? Math.min(1, t.active.index / t.steps.length) : 1))

/** The editable set for the current step: what you logged (when going back) or a fresh draft. */
const draft = ref<LoggedSet>({ round: 1 })
// Follows the step itself (its key), not its position: an edit on the go that moves it keeps what you entered.
let lastIndex: number | undefined
/**
 * The set was touched since its draft was made (a tap or a key in it): a late history leaves it alone. A tap's
 * pointerup: a finger that scrolls the page ends in pointercancel instead.
 */
let touched = false
watch(
  () => [step.value?.key, t.logsLoaded] as const,
  ([key, loaded], prev) => {
    const i = t.active?.index
    // the getter's array is new on every run: an edit rebuilds the steps without changing this one
    if (!step.value || i === undefined || (prev && prev[0] === key && prev[1] === loaded)) return
    if (lastIndex !== undefined && prev?.[0] !== key) direction.value = i >= lastIndex ? 1 : -1
    lastIndex = i
    // the history came in late, on the same step: last time's numbers only if nothing was entered or started yet
    // (not "the draft changed": the weight picker fills its own default in)
    if (prev && prev[0] === key && (touched || timer.value?.started || timer.value?.running)) return
    const done = t.active!.done[i]
    draft.value = done && !done.skipped ? copyData(done) : draftFor(step.value, startFrom(t.steps, t.active!.done, i, t.logs, t.active!.workoutId), timed.value)
    touched = false
    if (prev && prev[0] !== key) tab.value = 'set'
  },
  { immediate: true },
)

const reps = computed({ get: () => draft.value.reps ?? 0, set: (v) => (draft.value.reps = v) })
const seconds = computed({ get: () => draft.value.durationSec ?? 0, set: (v) => (draft.value.durationSec = v) })
/** The set (logging) or how to do it (animation, cues, muscles): tabs you swipe between; each step opens on the set. */
const tab = ref<'set' | 'howto'>('set')
const TABS = computed(() => [
  { value: 'set' as const, label: tr('session.tab.set'), icon: Dumbbell },
  { value: 'howto' as const, label: tr('session.tab.howto'), icon: PlayCircle },
])
const difficulty = computed({ get: () => draft.value.difficulty ?? 3, set: (v) => (draft.value.difficulty = v) })
const weight = computed({ get: () => draft.value.weightKg, set: (v) => (draft.value.weightKg = v) })
const plates = computed({ get: () => draft.value.platesPerSide, set: (v) => (draft.value.platesPerSide = v) })
const fixed = computed({ get: () => draft.value.fixed, set: (v) => (draft.value.fixed = v || undefined) })

const hint = computed(() =>
  step.value && exercise.value && t.logsLoaded
    ? progressionHint({ logs: t.logs, exercise: exercise.value, target: step.value.target, inventory: t.inventory })
    : null,
)
function applyHint() {
  const l = hint.value?.load
  if (!l) return
  // heavier: back to the bottom of the range (a coach's lighter weight keeps the reps)
  const heavier = l.kg > (draft.value.weightKg ?? 0)
  draft.value.weightKg = l.kg
  draft.value.platesPerSide = [...l.platesPerSide]
  draft.value.fixed = l.fixed ? true : undefined
  if (heavier && step.value?.target.repMin !== undefined) draft.value.reps = step.value.target.repMin
}

const lastText = computed(() => {
  const l = last.value
  if (!l) return ''
  const parts = [l.weightKg !== undefined && weighted.value ? weightText(l.weightKg) : '', l.reps !== undefined ? tr('unit.reps', { n: l.reps }) : '', l.durationSec !== undefined ? formatClock(l.durationSec) : '']
  return parts.filter(Boolean).join(' × ') + (l.difficulty !== undefined ? ` · ${l.difficulty}/5` : '')
})

/** Siblings in the current round of this block (A1, A2…). */
const roundItems = computed(() =>
  round.value.map((it, i) => ({ i, name: shownName(lib.exerciseById.get(it.exerciseId)) ?? it.exerciseId })),
)
/** A coming step: its exercise, target and the weight it opens at (to set the dumbbells up): last time's, or today's if changed. */
function stepInfo(index: number) {
  const s = t.steps[index]!
  const ex = lib.exerciseById.get(s.exerciseId)
  const l = prefill(t.logs, t.active!.workoutId, s.exerciseId, s.round, s.block)
  const kg = startFrom(t.steps, t.active!.done, index, t.logs, t.active!.workoutId)?.weightKg
  const w = kg === undefined || ex?.equipment !== 'dumbbell' ? '' : ` · ${kg === l?.weightKg ? lastWeightText(kg) : weightText(kg)}`
  return { index, name: shownName(ex) ?? s.exerciseId, detail: `${formatTarget(s.target, ex, { reps: true })}${w}` }
}
/** What comes after the rest: the whole superset. */
const nextUp = computed(() => (t.active ? upNext(t.steps, t.active.index).map(stepInfo) : []))
/** The next exercise of this superset's round, shown under the set. */
const supersetNext = computed(() => {
  const i = t.active ? nextInSuperset(t.steps, t.active.index) : undefined
  return i === undefined ? undefined : stepInfo(i)
})

/** The rest is between two blocks: what comes is a new one, not the next round. */
const newBlock = computed(() => {
  const a = t.active
  const prev = a ? t.steps[a.index - 1] : undefined
  return !!prev && prev.block !== t.steps[a!.index]?.block
})

/**
 * Rest alerts (when on for this device): the server sends "rest's over" if the app isn't in front by
 * then. Kept in step with the rest (±15 s, skip) and with the app going to the background and back.
 */
const alarm = alarmSync({
  enabled: () => alertsOn.value,
  rest: () => {
    const n = nextUp.value
    const names = n.map((x) => x.name).join(' + ')
    const body = n.length ? tr('session.next', { names: `${names}${n.length === 1 ? ` · ${n[0]!.detail}` : ''}` }) : ''
    return { until: t.active?.restUntil ?? null, title: newBlock.value ? tr('alert.restOverBlock') : tr('alert.restOver'), body: body.slice(0, 200) }
  },
})
void alertStatus().catch(() => {})
// immediate: a rest under way when the screen opens gets its hand-over (and a stale alarm its clearing)
watch([() => t.active?.restUntil, alertsOn], () => alarm.sync(), { immediate: true })
useEventListener(document, 'visibilitychange', () => alarm.sync())
onUnmounted(() => alarm.stop())

/** How to do one of the coming exercises, opened from the rest screen; the rest keeps counting. */
const infoIndex = ref<number | null>(null)
const infoOpen = computed({ get: () => infoIndex.value !== null, set: (o) => !o && (infoIndex.value = null) })
const infoStep = computed(() => (infoIndex.value === null ? undefined : t.steps[infoIndex.value]))
const infoExercise = computed(() => (infoStep.value ? lib.exerciseById.get(infoStep.value.exerciseId) : undefined))
// Per frame while the sheet is open, so its countdown turns over with the ring's.
const frame = useClock({ immediate: false })
const restLeft = computed(() => (t.active?.restUntil ? Math.max(0, Math.ceil((t.active.restUntil - frame.now.value) / 1000)) : 0))
const exerciseTitle = ref<HTMLElement>()
watch(infoOpen, async (o) => {
  if (o) return frame.resume()
  frame.pause()
  // The row it was opened from is gone if the rest ended meanwhile: land on the exercise instead.
  await nextTick()
  if (!document.activeElement || document.activeElement === document.body) exerciseTitle.value?.focus()
})

/**
 * For screen readers: each new set is said (the exercise and its target), and a rest with what comes
 * next; the rest screen takes focus while it lasts (the set behind it is inert), then the exercise does.
 */
const resting = computed(() => !!t.active?.restUntil)
const said = ref('')
watch(
  () => [step.value?.key, resting.value] as const,
  ([key, rest], prev) => {
    if (!prev || !step.value || !exercise.value) return
    if (rest && !prev[1]) {
      const names = nextUp.value.map((n) => n.name).join(', ')
      said.value = tr(names ? 'said.restNext' : 'said.rest', { time: formatClock(t.active!.restTotal), names })
    } else if (!rest && (key !== prev[0] || prev[1])) {
      said.value = tr(block.value && block.value.rounds > 1 ? 'said.setRound' : 'said.set', { name: shownName(exercise.value), target: formatTarget(step.value.target, exercise.value, { reps: true }), round: step.value.round, rounds: block.value?.rounds ?? 1 })
      // not behind a sheet opened from the rest (its focus trap would only pull focus back)
      if (prev[1] && !infoOpen.value) focusTitle()
    }
  },
)
/**
 * The title of the set after the rest. It is usually there already (the set changed when the rest began);
 * if the rest was skipped while the last set was still sliding out, the new title takes focus once it mounts.
 */
let titleWanted = false
function focusTitle() {
  titleWanted = true
  void nextTick(() => exerciseTitle.value?.focus({ preventScroll: true }))
  setTimeout(() => (titleWanted = false), 1000)
}
watch(exerciseTitle, (el) => {
  if (!el || !titleWanted) return
  titleWanted = false
  el.focus({ preventScroll: true })
}, { flush: 'post' })

const timer = ref<InstanceType<typeof TimedSet>>()
const reduced = usePreferredReducedMotion()
/**
 * Logging a set: the button turns to a check that draws itself ("Logged"), a sweep of light and a ring
 * of glow, a double tap; the set lifts away as the next slides in. It stays tappable (the next set).
 */
const LOGGED_MS = 650
const logged = ref(0)
/** How the outgoing set leaves: lifted (logged) or sideways (skip, back). */
const exitKind = ref<'lift' | 'slide'>('slide')
/** Where the session was when this screen opened: the progress glint is only for moves made here. */
const shownFrom = ref(t.active?.index ?? 0)
let loggedTimer: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(loggedTimer))
/**
 * The outgoing set's exit is a variant fed by AnimatePresence's `custom`, which motion reads when the exit
 * starts: a plain `exit` object would be the one from the set's last render, one action late.
 */
interface Leave { kind: 'lift' | 'slide'; dir: number; still: boolean }
const leave = computed<Leave>(() => ({ kind: exitKind.value, dir: direction.value, still: reduced.value === 'reduce' }))
const sectionVariants = {
  out: (c: Leave) =>
    c.still
      ? { opacity: 0 }
      : c.kind === 'lift'
        ? { opacity: 0, y: -16, scale: 0.96, transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }
        : { opacity: 0, x: -40 * c.dir, transition: { duration: 0.18 } },
}
/**
 * The set on screen. As the step changes, the one leaving is taken out of reach (inert, hidden from screen
 * readers) before the next renders: for its ~150 ms exit there would be two sets, and two h1s. The set
 * current after the render is put back (a step that comes back mid-exit gets its element again).
 */
const sectionRef = ref<{ $el: unknown }>()
const reach = (on: boolean) => {
  const el = sectionRef.value?.$el
  if (!(el instanceof HTMLElement)) return
  el.inert = !on
  if (on) el.removeAttribute('aria-hidden')
  else el.setAttribute('aria-hidden', 'true')
}
watch(() => step.value?.key, () => reach(false), { flush: 'pre' })
watch(() => step.value?.key, () => reach(true), { flush: 'post' })
const sectionInitial = computed(() => (reduced.value === 'reduce' ? { opacity: 0 } : { opacity: 0, x: 40 * direction.value }))
function log() {
  unlockAudio()
  const set: LoggedSet = { round: draft.value.round, difficulty: draft.value.difficulty }
  if (timed.value) {
    const ran = timer.value?.elapsed() ?? 0
    // running or paused partway: the time held (a paused 35 s of a 60 s plank logs 35)
    set.durationSec = timer.value?.started || timer.value?.running ? Math.max(1, ran) : draft.value.durationSec
  } else set.reps = draft.value.reps
  if (weighted.value && draft.value.weightKg !== undefined) {
    set.weightKg = draft.value.weightKg
    set.platesPerSide = draft.value.fixed ? [] : (draft.value.platesPerSide ?? [])
    if (draft.value.fixed) set.fixed = true
  }
  buzz([14, 45, 22])
  exitKind.value = 'lift'
  ready.value = 0
  logged.value++
  clearTimeout(loggedTimer)
  // the lift is over by then: a later change not made here (an edit on the go) slides
  loggedTimer = setTimeout(() => ((logged.value = 0), (exitKind.value = 'slide')), LOGGED_MS)
  t.logSet(set)
}
/** The rest ran out (not skipped): the Log button pulses once as the set comes forward. */
const ready = ref(0)
function restOver() {
  ready.value++
  t.endRest()
}
function skipSet() {
  ready.value = 0
  exitKind.value = 'slide'
  t.skip()
}
function backSet() {
  ready.value = 0
  exitKind.value = 'slide'
  t.back()
}
/** The timer ran out: the set waits for its difficulty and a tap on Log (the button pulses once). */
function timedDone(sec: number) {
  draft.value.durationSec = sec
  touched = true // a late history doesn't refill the set
  ready.value++
  said.value = tr('said.timeUp')
}

async function finish() {
  saving.value = true
  saveError.value = ''
  try {
    saved.value = await t.finish()
    leaving.value = false
    if (!saved.value) router.replace('/')
  } catch (e) {
    saveError.value = errorText(e, tr('session.saveFailed'))
  } finally {
    saving.value = false
  }
}
// Auto-save when the last step is done.
watch(() => t.finished, (f) => f && !saving.value && finish(), { immediate: true })

function startAddon(id: string) {
  t.start(id)
  shownFrom.value = 0 // a new session from its first set: each move is made here
  saved.value = null
  void wake.request('screen').catch(() => {})
}
function close() {
  wake.release().catch(() => {})
  router.replace('/')
}
</script>

<template>
  <main class="mx-auto flex min-h-dvh max-w-lg flex-col px-5">
    <!-- always there, so a change is said (one mounted already filled isn't) -->
    <p class="sr-only" role="status">{{ saving ? tr('session.saving') : '' }}</p>
    <div v-if="saved" class="flex flex-1 flex-col pt-4"><SessionDone :log="saved" @addon="startAddon" @close="close" /></div>

    <template v-else-if="t.active && t.workout">
      <p class="sr-only" aria-live="polite">{{ said }}</p>
      <div
        ref="sticky"
        :inert="resting || undefined"
        class="sticky top-[env(safe-area-inset-top,0px)] z-30 -mx-5 px-5 pt-4 pb-3 transition-[background-color,backdrop-filter,box-shadow] duration-300"
        :class="scrolled ? 'bg-bg/85 shadow-[0_1px_0_var(--border)] backdrop-blur-md' : 'bg-transparent'"
      >
        <header class="flex items-center gap-3">
          <button class="grid size-11 place-items-center rounded-2xl text-fg-muted ring-1 ring-border transition hover:text-fg" :aria-label="tr('session.leave')" @click="leaving = true">
            <X class="size-5" />
          </button>
          <div class="min-w-0 flex-1">
            <p class="flex items-center gap-2 truncate font-display font-semibold">
              <KeyBadge :letter="t.workout.key" size="sm" /> {{ workoutName(t.workout) }}
            </p>
            <p class="tabular text-xs text-fg-muted"><SessionClock :started-at="t.active.startedAt" /> · {{ Math.min(t.active.index + 1, t.steps.length) }}/{{ t.steps.length }}</p>
          </div>
          <button
            class="grid size-11 place-items-center rounded-2xl text-fg-muted ring-1 ring-border transition hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted"
            :aria-disabled="t.active.index === 0 || undefined"
            :aria-label="tr('session.previous')"
            @click="t.active.index > 0 && backSet()"
          >
            <ChevronLeft class="size-5" />
          </button>
          <UserMenu />
        </header>

        <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-surface" role="progressbar" :aria-label="tr('session.progress')" :aria-valuenow="Math.round(progress * 100)" aria-valuemin="0" aria-valuemax="100" :aria-valuetext="tr('session.setOf', { n: Math.min(t.active.index + 1, t.steps.length), total: t.steps.length })">
          <div class="relative h-full rounded-full bg-gradient-accent transition-[width] duration-700 ease-[var(--ease-spring)]" :style="{ width: `${progress * 100}%` }">
            <!-- a glint at the leading edge each time the bar moves on -->
            <motion.span
              v-if="t.active.index > shownFrom && reduced !== 'reduce'"
              :key="`glint-${t.active.index}`"
              class="absolute inset-y-0 right-0 w-6 rounded-full bg-white/70 blur-[3px]"
              :initial="{ opacity: 0.9, scaleX: 1 }"
              :animate="{ opacity: 0, scaleX: 2.4 }"
              :transition="{ duration: 0.9, delay: 0.15, ease: 'easeOut' }"
              aria-hidden="true"
            />
          </div>
        </div>
        <div v-if="step && block" class="mt-3 flex items-center gap-3 text-xs font-medium">
          <span class="truncate rounded-full bg-surface px-3 py-1 text-fg-muted ring-1 ring-border">
            {{ blockLabel({ ...block, items: round }) }}<template v-if="block.rounds > 1"> · {{ tr('session.round', { n: step.round, total: block.rounds }) }}</template>
          </span>
          <span class="flex flex-1 justify-end gap-1">
            <template v-if="roundItems.length > 1">
              <span
                v-for="r in roundItems"
                :key="r.i"
                class="h-1.5 rounded-full transition-all duration-300"
                :class="r.i === step.item ? 'w-6 bg-accent' : r.i < step.item ? 'w-1.5 bg-accent/50' : 'w-1.5 bg-border'"
                :title="r.name"
              />
            </template>
          </span>
          <!-- small to see, 40 px to tap (the ::after reaches past the pill) -->
          <button
            class="relative grid size-[26px] shrink-0 place-items-center rounded-full bg-surface text-fg-muted ring-1 ring-border transition after:absolute after:-inset-[7px] after:content-[''] hover:text-fg active:scale-95"
            :aria-label="tr('session.plan')"
            :title="tr('session.plan')"
            @click="planOpen = true"
          >
            <ListOrdered class="size-3.5" aria-hidden="true" />
          </button>
          <button
            class="relative inline-flex shrink-0 items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-fg-muted ring-1 ring-border transition before:absolute before:-inset-x-[5px] before:-inset-y-2 before:content-[''] hover:text-fg active:scale-95"
            :aria-label="tr('session.edit')"
            @click="editOpen = true"
          >
            <ListPlus class="size-3.5" aria-hidden="true" /> {{ tr('action.edit') }}
            <span v-if="t.edited" class="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-accent" aria-hidden="true" />
          </button>
        </div>
      </div>

      <!-- the set sits back behind the rest and comes forward as it ends -->
      <motion.div
        v-if="step && exercise && block"
        class="relative -mx-5 flex-1 overflow-x-clip px-5 pb-36"
        :inert="resting || undefined"
        :initial="false"
        :animate="resting && reduced !== 'reduce' ? { scale: 0.96, y: 10, opacity: 0.6 } : { scale: 1, y: 0, opacity: 1 }"
        :transition="resting ? { duration: 0.3, ease: 'easeOut' } : { type: 'spring', stiffness: 260, damping: 26, delay: 0.08 }"
      >
        <!-- popLayout: the next set comes in while the last leaves (no empty frame, no height collapse) -->
        <AnimatePresence mode="popLayout" :custom="leave">
          <motion.section
            :key="step.key"
            ref="sectionRef"
            class="pt-1"
            :initial="sectionInitial"
            :animate="{ opacity: 1, x: 0, y: 0, scale: 1 }"
            :variants="sectionVariants"
            exit="out"
            :transition="{ type: 'spring', stiffness: 320, damping: 32 }"
          >
            <h1 class="font-display text-[2.6rem] leading-[1.05] font-bold tracking-tight">
              <button ref="exerciseTitle" class="text-left transition active:opacity-70" @click="tab = 'howto'">{{ shownName(exercise) }}</button>
            </h1>
            <div class="mt-3 flex flex-wrap gap-2 text-sm">
              <span class="rounded-full bg-gradient-accent px-3 py-1 font-semibold text-white">{{ formatTarget(step.target, exercise, { reps: true }) }}</span>
              <span v-if="step.target.tempo" class="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 ring-1 ring-border" :aria-label="tr('session.tempo', { tempo: describeTempo(step.target.tempo) })">
                <Timer class="size-3.5 text-fg-muted" aria-hidden="true" />{{ describeTempo(step.target.tempo) }}
              </span>
              <span v-if="step.target.note" class="rounded-full bg-surface px-3 py-1 text-fg-muted ring-1 ring-border">{{ step.target.note }}</span>
            </div>
            <button
              v-if="supersetNext"
              class="mt-3 flex w-full items-center gap-2 rounded-2xl bg-surface/60 py-2 pr-2 pl-3 text-left text-sm ring-1 ring-border transition hover:bg-surface active:scale-[0.99]"
              data-next
              @click="planOpen = true"
            >
              <span class="shrink-0 text-xs font-semibold tracking-wide text-accent-ink uppercase">{{ tr('session.nextLabel') }}</span>
              <span class="min-w-0 flex-1 truncate"><span class="font-medium">{{ supersetNext.name }}</span><span class="text-fg-muted"> · {{ supersetNext.detail }}</span></span>
              <ChevronRight class="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
            </button>

            <SwipeTabs v-model="tab" :tabs="TABS" :label="tr('session.tabs')" :sticky-top="stickyHeight" class="mt-3">
              <template #set>
                <div class="space-y-3" @pointerup.capture="touched = true" @keydown.capture="touched = true">
                  <p v-if="lastText" class="flex items-center gap-1.5 text-sm text-fg-muted"><History class="size-3.5" /> {{ tr('session.lastTime', { text: lastText }) }}</p>
                  <div v-if="hint" class="flex items-start gap-3 rounded-2xl bg-accent/10 p-3 ring-1 ring-accent/30">
                    <TrendingUp class="mt-0.5 size-4 shrink-0 text-accent-ink" />
                    <p class="flex-1 text-sm">
                      <span v-if="hint.kind === 'coach'" class="block text-xs font-semibold text-accent-ink">{{ tr('hint.coach') }}</span>
                      {{ hint.text }}
                    </p>
                    <button
                      v-if="hint.load && draft.weightKg !== hint.load.kg"
                      class="shrink-0 rounded-xl bg-gradient-accent px-3 py-1 text-sm font-semibold text-white transition active:scale-95"
                      @click="applyHint"
                    >
                      {{ hint.load.kg > 0 ? tr('session.useKg', { kg: formatKg(hint.load.kg) }) : tr('weight.none') }}
                    </button>
                  </div>
                  <div class="space-y-3" :class="(lastText || hint) && 'pt-2'">
                    <TimedSet v-if="timed" ref="timer" :duration-sec="seconds || 30" :per-side="exercise.perSide" @done="timedDone" />
                    <WeightPicker v-if="weighted && t.inventory" v-model:weight="weight" v-model:plates="plates" v-model:fixed="fixed" :inventory="t.inventory" :bells="dumbbellsUsed(exercise)" @edit-plates="platesOpen = true" />
                    <Stepper v-if="!timed" v-model="reps" :label="exercise.perSide ? tr('session.repsPerSide') : tr('session.reps')" :min="0" :max="200" />
                    <DifficultySlider v-model="difficulty" />
                  </div>
                </div>
              </template>
              <template #howto>
                <ExerciseHowTo :exercise="exercise" :level="2" :tempo="step.target.tempo" :plates="weighted ? plates : undefined" :fixed-kg="weighted && fixed ? weight : undefined" :no-weight="weighted && weight === 0" />
              </template>
            </SwipeTabs>
          </motion.section>
        </AnimatePresence>
      </motion.div>

      <div v-else-if="t.finished" class="grid flex-1 place-items-center text-center">
        <div>
          <!-- only if the save takes a while: a quick one goes straight to the done screen, no flash -->
          <motion.span
            v-if="saving"
            class="mx-auto block size-10 animate-spin rounded-full border-4 border-accent border-t-transparent"
            :initial="{ opacity: 0 }"
            :animate="{ opacity: 1 }"
            :transition="{ delay: 0.3, duration: 0.2 }"
            aria-hidden="true"
          />
          <template v-else-if="saveError">
            <p class="text-fg-muted" role="alert">{{ saveError }}</p>
            <Button class="mt-4" @click="finish">{{ tr('action.tryAgain') }}</Button>
          </template>
        </div>
      </div>

      <footer v-if="step" class="glass fixed inset-x-0 bottom-0 z-30 border-t border-border" :inert="resting || undefined">
        <div class="mx-auto flex max-w-lg gap-3 px-5 pt-3 pb-safe">
          <Button variant="secondary" size="lg" class="px-4" :aria-label="tr('session.skip')" @click="skipSet()"><SkipForward class="size-5" /></Button>
          <div class="relative flex-1">
            <!-- a ring of glow out of the button as the set is logged -->
            <!-- the rest ran out: one soft pulse round the button, it's your turn -->
            <motion.span
              v-if="ready && !logged && reduced !== 'reduce'"
              :key="`ready-${ready}`"
              class="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-accent"
              :initial="{ opacity: 0, scale: 1 }"
              :animate="{ opacity: [0, 0.8, 0], scale: [1, 1.02, 1.1] }"
              :transition="{ duration: 0.8, delay: 0.25, times: [0, 0.3, 1], ease: 'easeOut' }"
              aria-hidden="true"
              data-ready
            />
            <motion.span
              v-if="logged && reduced !== 'reduce'"
              :key="`ring-${logged}`"
              class="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-accent"
              :initial="{ opacity: 0.7, scale: 1 }"
              :animate="{ opacity: 0, scale: 1.12 }"
              :transition="{ duration: 0.55, ease: [0.2, 0.7, 0.3, 1] }"
              aria-hidden="true"
            />
            <Button size="lg" :class="logged ? `w-full ${logged % 2 ? 'logged-sweep' : 'logged-sweep-b'}` : 'w-full'" data-log @click="log">
              <!-- both labels in one grid cell: the button keeps its size and the label its place -->
              <span class="inline-grid place-items-center">
                <AnimatePresence :initial="false">
                  <motion.span
                    v-if="logged"
                    :key="`logged-${logged}`"
                    class="col-start-1 row-start-1 inline-flex items-center gap-2"
                    :initial="{ opacity: 0, y: reduced === 'reduce' ? 0 : 10 }"
                    :animate="{ opacity: 1, y: 0 }"
                    :exit="{ opacity: 0, y: reduced === 'reduce' ? 0 : -10 }"
                    :transition="{ type: 'spring', stiffness: 500, damping: 30 }"
                  >
                    <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <motion.path d="M4.5 12.5l5 5L19.5 7" :initial="{ pathLength: reduced === 'reduce' ? 1 : 0 }" :animate="{ pathLength: 1 }" :transition="{ duration: 0.3, ease: 'easeOut', delay: 0.04 }" />
                    </svg>
                    {{ tr('session.logged') }}
                  </motion.span>
                  <motion.span
                    v-else
                    key="log"
                    class="col-start-1 row-start-1 inline-flex items-center gap-2"
                    :initial="{ opacity: 0, y: reduced === 'reduce' ? 0 : 10 }"
                    :animate="{ opacity: 1, y: 0 }"
                    :exit="{ opacity: 0, y: reduced === 'reduce' ? 0 : -10 }"
                    :transition="{ type: 'spring', stiffness: 500, damping: 30 }"
                  >
                    <Check class="size-5" /> {{ timed && !timer?.running ? tr('session.log') : timed ? tr('session.stopLog') : tr('session.logSet') }}
                  </motion.span>
                </AnimatePresence>
              </span>
            </Button>
          </div>
        </div>
      </footer>

      <!-- keyed by the step it leads to (each rest comes with a new one): not by its times, which ±15 s moves
           (a −15 s that hits zero clamps the end, the start then shifts: it would remount at "Go") -->
      <AnimatePresence>
        <RestOverlay
          v-if="t.active.restUntil"
          :key="`rest-${t.active.index}`"
          :until="t.active.restUntil"
          :total="t.active.restTotal"
          :next="nextUp"
          :new-block="newBlock"
          :kind="block && blockLabel({ ...block, items: round })"
          :round="step?.round"
          :rounds="block?.rounds"
          @add="t.addRest"
          @skip="t.endRest()"
          @end="restOver"
          @info="infoIndex = $event"
        />
      </AnimatePresence>

      <Sheet
        v-model:open="infoOpen"
        :title="shownName(infoExercise) ?? ''"
        :description="infoStep ? `${formatTarget(infoStep.target, infoExercise, { reps: true })} · ${restLeft ? tr('session.restLeft', { time: formatClock(restLeft) }) : tr('session.restDone')}` : undefined"
      >
        <div class="pb-4">
          <ExerciseHowTo v-if="infoExercise && infoStep" :exercise="infoExercise" :tempo="infoStep.target.tempo" />
        </div>
      </Sheet>

      <Sheet v-model:open="leaving" :title="tr('session.leaveTitle')" :description="tr('session.leaveBody')">
        <div class="space-y-3 pb-4">
          <Button variant="secondary" class="w-full" @click="close">{{ tr('session.keep') }}</Button>
          <Button class="w-full" :loading="saving" @click="finish">{{ tr('session.finishNow') }}</Button>
          <p v-if="saveError" class="text-sm text-danger" role="alert">{{ saveError }}</p>
          <Button variant="ghost" class="w-full text-danger" @click="t.discard(); close()">{{ tr('session.discard') }}</Button>
        </div>
      </Sheet>
      <EquipmentSheet v-model:open="platesOpen" />
      <SessionEditSheet v-model:open="editOpen" />
      <SessionPlanSheet v-model:open="planOpen" />
    </template>
  </main>
</template>
