<script setup lang="ts">
import { workoutName } from '@/lib/workout-text'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { motion } from 'motion-v'
import { ArrowLeft, ChevronRight, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import TextField from '@/components/ui/TextField.vue'
import TextArea from '@/components/ui/TextArea.vue'
import Segmented from '@/components/ui/Segmented.vue'
import Switch from '@/components/ui/Switch.vue'
import Sheet from '@/components/ui/Sheet.vue'
import KeyBadge from '@/components/KeyBadge.vue'
import MuscleChips from '@/components/MuscleChips.vue'
import MusclePicker from '@/components/editor/MusclePicker.vue'
import ExerciseProgress from '@/components/history/ExerciseProgress.vue'
import ExerciseStage from '@/components/exercise/ExerciseStage.vue'
import MuscleMap from '@/components/MuscleMap.vue'
import { useLibrary } from '@/stores/library'
import { errorText, isStale } from '@/lib/api'
import { blankExercise, cleanInput, exerciseProblem, inputToSave, toInput } from '@/lib/exercise-edit'
import { shownCues, shownDescription, shownName } from '@/lib/exercise-text'
import type { Equipment, Exercise, ExerciseInput, Tracking } from '@/lib/types'
import UserMenu from '@/components/UserMenu.vue'
import { list, t } from '@/lib/i18n'
import { copyData } from '@/lib/utils'

const props = defineProps<{ id: string }>()
const lib = useLibrary()
const router = useRouter()

const isNew = computed(() => props.id === 'new')
const saved = computed(() => lib.exerciseById.get(props.id))
/** The tempo from the first workout that sets one for this exercise, else the animation's own. */
const tempo = computed(() =>
  lib.workouts.flatMap((w) => w.blocks.flatMap((b) => b.items)).find((i) => i.exerciseId === props.id && i.tempo)?.tempo,
)
const editing = ref(false)
const draft = ref<ExerciseInput | null>(null)
/** The exercise the edit started from, and the editor's text then (as shown: French for a built-in, in French). */
const from = shallowRef<{ exercise: Exercise; shown: ExerciseInput } | null>(null)
watch(
  () => props.id,
  () => {
    editing.value = isNew.value
    draft.value = isNew.value ? blankExercise() : null
    from.value = null
  },
  { immediate: true },
)

const usedIn = computed(() => (saved.value ? lib.usedIn(saved.value.id) : []))
const dirty = computed(() => {
  if (!editing.value || !draft.value) return false
  // a new one: only once something is typed or picked
  const base = isNew.value ? blankExercise() : from.value?.shown
  return !base || JSON.stringify(cleanInput(draft.value)) !== JSON.stringify(cleanInput(base))
})
const problem = computed(() => (draft.value ? exerciseProblem(draft.value) : ''))

/** A stable key per cue row (cues are plain strings): removing one animates that row, not the last. */
let cueSeq = 0
const cueIds = ref<number[]>([])
watch(draft, (d) => (cueIds.value = d ? d.cues.map(() => ++cueSeq) : []), { immediate: true })
const cueList = ref<{ $el: HTMLElement }>()
function addCue() {
  draft.value?.cues.push('')
  cueIds.value.push(++cueSeq)
  // straight into the new cue
  void nextTick(() => cueList.value?.$el.querySelector<HTMLInputElement>('li:last-child input')?.focus())
}
function removeCue(i: number) {
  if (!draft.value) return
  draft.value.cues.splice(i, 1)
  cueIds.value.splice(i, 1)
  // focus stays in the list: the next row's remove button, else the one before, else "Add a cue"
  const id = cueIds.value[i] ?? cueIds.value[i - 1]
  void nextTick(() => (id === undefined ? addCueButton.value : cueList.value?.$el.querySelector<HTMLElement>(`[data-cue="${id}"] button`))?.focus())
}
const addCueButton = ref<HTMLElement>()

const trackingOptions = computed<{ value: Tracking; label: string }[]>(() => [
  { value: 'reps', label: t('session.reps') },
  { value: 'time', label: t('exercise.time') },
])
const equipmentOptions = computed<{ value: Equipment; label: string }[]>(() =>
  (['dumbbell', 'bodyweight', 'bike', 'gripper'] as const).map((value) => ({ value, label: t(`equipment.${value}`) })),
)

/** The version the edit started from: a save refuses to undo another device's newer one. */
let base: number | undefined
function startEdit() {
  if (!saved.value) return
  const shown = toInput(saved.value)
  from.value = { exercise: saved.value, shown: copyData(shown) }
  draft.value = shown
  base = saved.value.updatedAt
  editing.value = true
}
/** Discard was tapped: leaving doesn't ask again. */
let discarding = false
function discard() {
  if (isNew.value) {
    discarding = true
    return router.replace('/exercises').finally(() => (discarding = false))
  }
  editing.value = false
  draft.value = null
}

const saving = ref(false)
const error = ref('')
async function save() {
  if (!draft.value || problem.value) return
  saving.value = true
  error.value = ''
  try {
    const input = from.value && !isNew.value ? inputToSave(draft.value, from.value.exercise, from.value.shown) : cleanInput(draft.value)
    if (isNew.value) {
      const e = await lib.createExercise(input)
      editing.value = false
      await router.replace(`/exercises/${e.id}`)
    } else {
      await lib.updateExercise(props.id, input, base)
      editing.value = false
      draft.value = null
    }
  } catch (e) {
    // changed elsewhere: the library has the newer one now; saving again keeps this draft over it
    if (isStale(e)) base = saved.value?.updatedAt
    error.value = errorText(e, t('error.save'))
  } finally {
    saving.value = false
  }
}
onBeforeRouteLeave(() => (dirty.value && !saving.value && !discarding ? window.confirm(t('editor.discardChanges')) : true))

const deleteOpen = ref(false)
const deleteError = ref('')
async function confirmDelete() {
  deleteError.value = ''
  try {
    await lib.deleteExercise(props.id)
    deleteOpen.value = false
    router.replace('/exercises')
  } catch (e) {
    deleteError.value = errorText(e, t('error.delete'))
  }
}

// built-ins can't be deleted; once edited they can go back to the catalog's version
const resetOpen = ref(false)
const resetError = ref('')
// opened again: without the last try's error
watch(deleteOpen, (o) => o && (deleteError.value = ''))
watch(resetOpen, (o) => o && (resetError.value = ''))
async function confirmReset() {
  resetError.value = ''
  try {
    await lib.resetExercise(props.id)
    resetOpen.value = false
  } catch (e) {
    resetError.value = errorText(e, t('error.reset'))
  }
}
// opened by a link from outside (or a reload of the first page): no page of ours to go back to
const back = () => (window.history.state?.back ? router.back() : router.replace('/exercises'))
</script>

<template>
  <main class="mx-auto max-w-lg px-5 pt-4" :class="editing ? 'pb-36' : 'pb-16'">
    <nav class="mb-4 flex items-center justify-between">
      <button class="-ml-2 grid size-11 place-items-center rounded-2xl text-fg-muted transition hover:bg-surface hover:text-fg" :aria-label="t('action.back')" @click="back">
        <ArrowLeft class="size-5" />
      </button>
      <div class="flex items-center gap-2">
        <div v-if="saved && !editing" class="flex gap-1">
          <Button v-if="!saved.builtIn" variant="ghost" size="icon" :aria-label="t('action.delete')" @click="deleteOpen = true"><Trash2 class="size-5" /></Button>
          <Button v-else-if="saved.edited" variant="ghost" size="icon" :aria-label="t('exercise.resetLabel')" @click="resetOpen = true"><RotateCcw class="size-5" /></Button>
          <Button variant="secondary" size="sm" class="ml-1" @click="startEdit"><Pencil class="size-4" /> {{ t('action.edit') }}</Button>
        </div>
        <UserMenu />
      </div>
    </nav>

    <div v-if="!editing && !saved" class="py-24 text-center text-fg-muted">
      {{ t('exercise.notFound') }} <RouterLink to="/exercises" class="font-semibold text-accent-ink">{{ t('action.back') }}</RouterLink>
    </div>

    <!-- View -->
    <motion.article v-else-if="!editing && saved" :initial="{ opacity: 0, y: 12 }" :animate="{ opacity: 1, y: 0 }">
      <h1 class="font-display text-3xl leading-tight font-bold tracking-tight">{{ shownName(saved) }}</h1>
      <p class="mt-1 text-sm text-fg-muted first-letter:uppercase">
        {{ t(`equipment.lower.${saved.equipment}`) }} · {{ saved.tracking === 'time' ? t('exercise.timed') : t('exercise.reps') }}<template v-if="saved.perSide"> · {{ t('exercise.perSide') }}</template>
      </p>

      <ExerciseStage :exercise="saved" :tempo="tempo" class="mt-5" />

      <p v-if="shownDescription(saved)" class="mt-5 leading-relaxed">{{ shownDescription(saved) }}</p>

      <ExerciseProgress :exercise="saved" />

      <section v-if="shownCues(saved).length" class="mt-6">
        <h2 class="mb-2 text-sm font-medium tracking-wide text-fg-muted uppercase">{{ t('exercise.cues') }}</h2>
        <ul class="space-y-2">
          <li v-for="c in shownCues(saved)" :key="c" class="flex gap-3 rounded-2xl bg-bg-elev px-4 py-3 ring-1 ring-border">
            <span class="mt-2 size-1.5 shrink-0 rounded-full bg-gradient-accent" />{{ c }}
          </li>
        </ul>
      </section>

      <section class="mt-6">
        <h2 class="mb-2 text-sm font-medium tracking-wide text-fg-muted uppercase">{{ t('muscles') }}</h2>
        <div class="rounded-[24px] bg-bg-elev p-4 ring-1 ring-border">
          <MuscleMap :main="saved.muscles.main" :helps="saved.muscles.helps" />
        </div>
        <MuscleChips :main="saved.muscles.main" :helps="saved.muscles.helps" size="md" class="mt-3" />
      </section>

      <section v-if="usedIn.length" class="mt-6">
        <h2 class="mb-2 text-sm font-medium tracking-wide text-fg-muted uppercase">{{ t('exercise.usedIn') }}</h2>
        <div class="space-y-2">
          <RouterLink v-for="w in usedIn" :key="w.id" :to="`/workouts/${w.id}`" class="group flex items-center gap-3 rounded-[22px] bg-bg-elev p-3 ring-1 ring-border transition hover:ring-accent/40">
            <KeyBadge :letter="w.key" size="sm" />
            <span class="flex-1 font-medium">{{ workoutName(w) }}</span>
            <ChevronRight class="size-4 text-fg-muted transition group-hover:translate-x-0.5" />
          </RouterLink>
        </div>
      </section>
    </motion.article>

    <!-- Edit -->
    <form v-else-if="draft" class="space-y-4" @submit.prevent="save">
      <h1 class="font-display text-2xl font-bold">{{ isNew ? t('exercises.new') : t('exercise.edit') }}</h1>
      <TextField v-model="draft.name" :label="t('rotation.name')" />
      <TextArea v-model="draft.description" :label="t('exercise.description')" :maxlength="600" />

      <div>
        <p class="mb-1.5 px-1 text-sm font-medium text-fg-muted">{{ t('exercise.cues') }}</p>
        <TransitionGroup
          ref="cueList" tag="ul" class="relative space-y-2" move-class="motion-safe:transition-transform duration-300 ease-[var(--ease-spring)]"
          enter-active-class="motion-fade transition duration-200" enter-from-class="opacity-0 motion-safe:-translate-y-1"
          leave-active-class="motion-fade transition duration-150 absolute inset-x-0" leave-to-class="opacity-0"
        >
          <li v-for="(_, i) in draft.cues" :key="cueIds[i]" :data-cue="cueIds[i]" class="flex items-center gap-2">
            <input v-model="draft.cues[i]" maxlength="140" class="h-12 flex-1 rounded-2xl bg-surface px-4 ring-1 ring-border outline-none focus:bg-bg-elev focus:ring-2 focus:ring-accent" :aria-label="t('exercise.cue', { n: i + 1 })" />
            <button type="button" class="grid size-10 place-items-center rounded-xl text-fg-muted hover:text-danger" :aria-label="t('exercise.removeCue')" @click="removeCue(i)"><X class="size-4" /></button>
          </li>
        </TransitionGroup>
        <button v-if="draft.cues.length < 8" ref="addCueButton" type="button" class="mt-2 inline-flex items-center gap-1.5 px-1 text-sm font-medium text-accent-ink" @click="addCue">
          <Plus class="size-4" /> {{ t('exercise.addCue') }}
        </button>
      </div>

      <div>
        <p class="mb-1.5 px-1 text-sm font-medium text-fg-muted">{{ t('exercise.trackedBy') }}</p>
        <Segmented v-model="draft.tracking" :options="trackingOptions" :label="t('exercise.trackedBy')" />
      </div>
      <div>
        <p class="mb-1.5 px-1 text-sm font-medium text-fg-muted">{{ t('gear') }}</p>
        <Segmented v-model="draft.equipment" :options="equipmentOptions" :label="t('gear')" />
      </div>
      <Switch v-model="draft.perSide" :label="t('exercise.oneSide')" :hint="t('exercise.oneSideHint')" />

      <div>
        <p class="mb-2 px-1 text-sm font-medium text-fg-muted">{{ t('muscles') }}</p>
        <MusclePicker v-model="draft.muscles" />
      </div>
    </form>

    <Transition enter-active-class="motion-fade transition duration-[420ms] ease-[var(--ease-spring)]" enter-from-class="motion-safe:translate-y-[150%] motion-reduce:opacity-0"
      leave-active-class="motion-fade transition duration-200" leave-to-class="motion-safe:translate-y-[150%] motion-reduce:opacity-0">
      <div v-if="editing" class="glass fixed inset-x-0 z-30 mx-auto w-[min(32rem,calc(100%-2rem))] rounded-[26px] p-2 shadow-xl ring-1 ring-border"
        style="bottom: max(1rem, env(safe-area-inset-bottom))">
        <!-- always there (empty: hidden), so what comes into it is said -->
        <p class="text-sm" :class="[error ? 'text-danger' : 'text-fg-muted', error || ((dirty || isNew) && problem) ? 'px-3 pt-1 pb-2' : 'sr-only']" role="status">{{ error || (dirty || isNew ? problem : '') }}</p>
        <div class="flex gap-2">
          <Button variant="secondary" class="flex-1" @click="discard">{{ dirty || isNew ? t('action.discard') : t('action.done') }}</Button>
          <Button class="flex-1" :loading="saving" :disabled="!dirty || !!problem" @click="save">{{ t('action.save') }}</Button>
        </div>
      </div>
    </Transition>

    <Sheet v-model:open="deleteOpen" :title="t('exercise.deleteTitle', { name: shownName(saved) ?? t('exercise.it') })">
      <p v-if="usedIn.length" class="pb-2 text-sm text-fg-muted">{{ t('exercise.removeFirst', { names: list(usedIn.map((w) => workoutName(w))) }) }}</p>
      <p v-if="deleteError" class="pb-2 text-sm text-danger" role="alert">{{ deleteError }}</p>
      <template #footer>
        <Button variant="secondary" class="flex-1" @click="deleteOpen = false">{{ t('action.cancel') }}</Button>
        <Button class="flex-1" :disabled="usedIn.length > 0" @click="confirmDelete">{{ t('action.delete') }}</Button>
      </template>
    </Sheet>

    <Sheet v-model:open="resetOpen" :title="t('exercise.resetTitle', { name: shownName(saved) ?? t('exercise.it') })" :description="t('exercise.resetBody')">
      <p v-if="resetError" class="pb-2 text-sm text-danger" role="alert">{{ resetError }}</p>
      <template #footer>
        <Button variant="secondary" class="flex-1" @click="resetOpen = false">{{ t('action.cancel') }}</Button>
        <Button class="flex-1" @click="confirmReset">{{ t('action.reset') }}</Button>
      </template>
    </Sheet>
  </main>
</template>
