<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { motion } from 'motion-v'
import {
  ArrowDown, ArrowLeft, ArrowUp, ChevronRight, Clock, Copy, Link2, Pencil, Plus, SlidersHorizontal, Trash2, Unlink2,
} from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import TextField from '@/components/ui/TextField.vue'
import TextArea from '@/components/ui/TextArea.vue'
import Sheet from '@/components/ui/Sheet.vue'
import KeyBadge from '@/components/KeyBadge.vue'
import MuscleChips from '@/components/MuscleChips.vue'
import ItemSheet from '@/components/editor/ItemSheet.vue'
import BlockSheet from '@/components/editor/BlockSheet.vue'
import ExercisePicker from '@/components/editor/ExercisePicker.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { errorText, isStale } from '@/lib/api'
import { blockLabel, estimateWorkoutMin, formatDuration, formatTarget, formatTempo, summarizeBlocks } from '@/lib/format'
import {
  addExercise, cloneWorkout, duplicateInput, keyOf, linkWithNext, moveBlock, moveItem, removeBlock, removeItem,
  sameWorkout, unlinkAfter,
} from '@/lib/workout-edit'
import type { Block, BlockItem, Exercise, Workout } from '@/lib/types'
import UserMenu from '@/components/UserMenu.vue'
import { t } from '@/lib/i18n'
import { keepFocus } from '@/lib/utils'
import { shownName } from '@/lib/exercise-text'
import { shownWorkout, wordsToSave, workoutName } from '@/lib/workout-text'

const props = defineProps<{ id: string }>()
const lib = useLibrary()
const router = useRouter()

const isNew = computed(() => props.id === 'new')
const saved = computed(() => lib.workoutById.get(props.id))

function blank(): Workout {
  return { id: '', key: '', name: '', focus: '', notes: '', blocks: [], addons: [], status: 'active', createdAt: 0, updatedAt: 0 }
}

const editing = ref(false)
const draft = ref<Workout | null>(null)
/** The workout the draft was made from: as stored, and with the words shown then. */
let from: { stored: Workout; shown: Workout } | undefined
watch(
  () => props.id,
  () => {
    from = undefined
    editing.value = isNew.value
    draft.value = isNew.value ? blank() : null
  },
  { immediate: true },
)

/** What's on screen: the draft while editing, otherwise the saved workout. */
const w = computed(() => (editing.value ? draft.value : saved.value && shownWorkout(saved.value)) ?? null)
/** Something to lose: a change to the saved workout, or anything typed into a new one. */
const dirty = computed(() => {
  if (!editing.value || !draft.value) return false
  if (isNew.value) return !sameWorkout(draft.value, blank())
  return !saved.value || !sameWorkout(from ? wordsToSave(draft.value, from.shown, from.stored) : draft.value, saved.value)
})
const invalid = computed(() => {
  const d = draft.value
  if (!d) return t('workout.nothing')
  if (!d.key.trim()) return t('workout.needKey')
  if (!d.name.trim()) return t('exercise.needName')
  if (!d.blocks.length) return t('workout.needExercise')
  return ''
})

function startEdit() {
  if (!saved.value) return
  const stored = cloneWorkout(saved.value)
  from = { stored, shown: shownWorkout(stored) }
  draft.value = cloneWorkout(from.shown)
  editing.value = true
}
/** Discard was tapped: leaving doesn't ask again. */
let discarding = false
function discard() {
  if (isNew.value) {
    discarding = true
    return router.replace('/workouts').finally(() => (discarding = false))
  }
  editing.value = false
  draft.value = null
}

const saving = ref(false)
const error = ref('')
async function save() {
  if (!draft.value || invalid.value) return
  saving.value = true
  error.value = ''
  try {
    const { id: _i, createdAt: _c, updatedAt: _u, ...input } = draft.value
    input.key = input.key.trim().toUpperCase()
    if (isNew.value) {
      const created = await lib.createWorkout(input)
      editing.value = false
      await router.replace(`/workouts/${created.id}`)
    } else {
      await lib.updateWorkout(props.id, from ? wordsToSave(input, from.shown, from.stored) : input, draft.value.updatedAt)
      editing.value = false
      draft.value = null
    }
  } catch (e) {
    // changed elsewhere: the library has the newer one now; saving again keeps this draft over it
    if (isStale(e) && draft.value && saved.value) draft.value.updatedAt = saved.value.updatedAt
    error.value = errorText(e, t('error.save'))
  } finally {
    saving.value = false
  }
}

onBeforeRouteLeave(() => (dirty.value && !saving.value && !discarding ? window.confirm(t('editor.discardChanges')) : true))

// ── Sheets ────────────────────────────────────────────────────────────────
const itemSheet = ref<{ bi: number; ii: number } | null>(null)
const itemOpen = ref(false)
const editedItem = computed<BlockItem | null>(() => (itemSheet.value && draft.value?.blocks[itemSheet.value.bi]?.items[itemSheet.value.ii]) || null)
function openItem(bi: number, ii: number) {
  itemSheet.value = { bi, ii }
  itemOpen.value = true
}
function removeEditedItem() {
  if (draft.value && itemSheet.value) removeItem(draft.value, itemSheet.value.bi, itemSheet.value.ii)
  itemOpen.value = false
}

const blockIndex = ref<number | null>(null)
const blockOpen = ref(false)
const editedBlock = computed<Block | null>(() => (blockIndex.value !== null && draft.value?.blocks[blockIndex.value]) || null)
function openBlock(bi: number) {
  blockIndex.value = bi
  blockOpen.value = true
}
function removeEditedBlock() {
  if (draft.value && blockIndex.value !== null) removeBlock(draft.value, blockIndex.value)
  blockOpen.value = false
}

const pickerOpen = ref(false)
function pick(ex: Exercise) {
  if (!draft.value) return
  addExercise(draft.value, ex)
  pickerOpen.value = false
}

const training = useTraining()
const deleteOpen = ref(false)
const deleteError = ref('')
// opened again: without the last try's error
watch(deleteOpen, (o) => o && (deleteError.value = ''))
async function confirmDelete() {
  deleteError.value = ''
  // the session needs its workout to be saved
  if (training.active?.workoutId === props.id) {
    deleteError.value = t('workout.inSession')
    return
  }
  try {
    await lib.deleteWorkout(props.id)
    deleteOpen.value = false
    router.replace('/workouts')
  } catch (e) {
    deleteError.value = errorText(e, t('error.delete'))
  }
}

const duplicating = ref(false)
const duplicateError = ref('')
watch(() => props.id, () => (duplicateError.value = ''))
async function duplicate() {
  if (!saved.value) return
  duplicating.value = true
  duplicateError.value = ''
  try {
    const copy = await lib.createWorkout(duplicateInput(saved.value, lib.workouts.map((x) => x.key)))
    await router.push(`/workouts/${copy.id}`)
  } catch (e) {
    duplicateError.value = errorText(e, t('error.duplicate'))
  } finally {
    duplicating.value = false
  }
}

function toggleAddon(id: string) {
  const d = draft.value
  if (!d) return
  d.addons = d.addons.includes(id) ? d.addons.filter((a) => a !== id) : [...d.addons, id]
}

const minutes = computed(() => (w.value ? estimateWorkoutMin(w.value, lib.exerciseById) : 0))
const ex = (id: string) => lib.exerciseById.get(id)
/** "2a", "2b": numbering skips warm-ups so it matches the PDF. */
const blockNumbers = computed(() => {
  let n = 0
  return w.value?.blocks.map((b) => (b.kind === 'warmup' ? 0 : ++n)) ?? []
})
const listMove = 'motion-safe:transition-transform duration-[400ms] ease-[var(--ease-spring)]'
/** Move buttons stay focusable at an end (`aria-disabled`): a disabled one would drop keyboard focus to the page (the moves do nothing past an end). */
/**
 * An item moved out of its block gets a new row (another list): focus goes to the same button on it, found by
 * the item (`data-item`), not the old node.
 */
function moveItemKeepingFocus(bi: number, ii: number, d: -1 | 1, e: MouseEvent) {
  const item = draft.value?.blocks[bi]?.items[ii]
  const label = (e.currentTarget as HTMLElement).getAttribute('aria-label')
  if (!item || !moveItem(draft.value!, bi, ii, d)) return
  void nextTick(() => document.querySelector<HTMLElement>(`[data-item="${keyOf(item)}"]:not(.absolute) button[aria-label="${label}"]`)?.focus())
}
const endClass = 'aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted'
</script>

<template>
  <main class="mx-auto max-w-lg px-5 pt-4" :class="editing ? 'pb-40' : 'pb-16'">
    <nav class="mb-4 flex items-center justify-between">
      <RouterLink to="/workouts" class="-ml-2 grid size-11 place-items-center rounded-2xl text-fg-muted transition hover:bg-surface hover:text-fg" :aria-label="t('workout.back')">
        <ArrowLeft class="size-5" />
      </RouterLink>
      <div class="flex items-center gap-2">
        <div v-if="saved && !editing" class="flex gap-1">
          <Button variant="ghost" size="icon" :aria-label="t('action.duplicate')" :loading="duplicating" @click="duplicate"><Copy class="size-5" /></Button>
          <Button variant="ghost" size="icon" :aria-label="t('action.delete')" @click="deleteOpen = true"><Trash2 class="size-5" /></Button>
          <Button variant="secondary" size="sm" class="ml-1" @click="startEdit"><Pencil class="size-4" /> {{ t('action.edit') }}</Button>
        </div>
        <UserMenu />
      </div>
    </nav>
    <p v-if="duplicateError && !editing" class="-mt-2 mb-4 text-sm text-danger" role="alert">{{ duplicateError }}</p>

    <div v-if="!w" class="py-24 text-center text-fg-muted">
      {{ t('workout.notFound') }} <RouterLink to="/workouts" class="font-semibold text-accent-ink">{{ t('action.back') }}</RouterLink>
    </div>

    <template v-else>
      <h1 v-if="editing" class="sr-only">{{ isNew ? t('workouts.new') : t('workout.editName', { name: workoutName(saved) ?? t('workout.it') }) }}</h1>
      <!-- Header -->
      <section v-if="!editing" class="mb-6">
        <div class="flex items-center gap-4">
          <KeyBadge :letter="w.key" size="lg" />
          <div class="min-w-0">
            <h1 class="font-display text-3xl leading-tight font-bold tracking-tight">{{ w.name }}</h1>
            <p class="text-fg-muted">{{ w.focus }}</p>
          </div>
        </div>
        <div class="mt-4 flex flex-wrap gap-2 text-sm text-fg-muted">
          <span class="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 ring-1 ring-border"><Clock class="size-3.5" /> ≈ {{ t('unit.min', { n: minutes }) }}</span>
          <span class="rounded-full bg-surface px-3 py-1 ring-1 ring-border">{{ summarizeBlocks(w) }}</span>
        </div>
        <p v-if="w.notes" class="mt-4 text-sm leading-relaxed text-fg-muted">{{ w.notes }}</p>
      </section>

      <section v-else-if="draft" class="mb-6 space-y-3">
        <div class="grid grid-cols-[5.5rem_1fr] gap-3">
          <TextField v-model="draft.key" :label="t('workout.key')" />
          <TextField v-model="draft.name" :label="t('rotation.name')" />
        </div>
        <TextField v-model="draft.focus" :label="t('workout.focus')" />
        <TextArea v-model="draft.notes" :label="t('workout.notes')" :rows="2" :maxlength="2000" />
        <div v-if="lib.workouts.length > 1">
          <p class="mb-1.5 px-1 text-sm font-medium text-fg-muted">{{ t('workout.suggest') }}</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="o in lib.workouts.filter((x) => x.id !== props.id)"
              :key="o.id"
              class="rounded-full px-3 py-1.5 text-sm ring-1 transition active:scale-95"
              :class="draft.addons.includes(o.id) ? 'bg-accent/15 font-medium text-accent-ink ring-accent/40' : 'bg-surface text-fg-muted ring-border'"
              :aria-pressed="draft.addons.includes(o.id)"
              @click="toggleAddon(o.id)"
            >
              {{ o.key }} · {{ workoutName(o) }}
            </button>
          </div>
        </div>
      </section>

      <!-- Blocks -->
      <TransitionGroup tag="ol" class="relative" :move-class="listMove"
        enter-active-class="motion-fade transition duration-300 ease-out" enter-from-class="opacity-0 motion-safe:scale-95"
        leave-active-class="motion-fade transition duration-200 ease-in absolute inset-x-0" leave-to-class="opacity-0 motion-safe:scale-95">
        <li v-for="(b, bi) in w.blocks" :key="keyOf(b)" class="relative">
          <!-- Link with previous block -->
          <div v-if="editing && bi > 0" class="relative z-10 -my-1 flex justify-center">
            <button class="inline-flex items-center gap-1.5 rounded-full bg-bg px-3 py-1 text-xs font-medium text-fg-muted ring-1 ring-border transition hover:text-accent-ink hover:ring-accent/40 active:scale-95"
              @click="linkWithNext(draft!, bi - 1)">
              <Link2 class="size-3.5" /> {{ t('workout.join') }}
            </button>
          </div>
          <div v-else-if="bi > 0" class="h-3" />

          <motion.article
            class="overflow-hidden rounded-[28px] bg-bg-elev ring-1 ring-border"
            :class="b.kind === 'warmup' && !editing && 'opacity-80'"
            :initial="editing ? false : { opacity: 0, y: 14 }"
            :animate="{ opacity: 1, y: 0 }"
            :transition="{ delay: editing ? 0 : bi * 0.05 }"
          >
            <header class="flex items-center gap-2 px-5 pt-4 pb-1">
              <component :is="editing ? 'button' : 'div'" class="flex min-w-0 flex-1 items-center gap-2 text-left" @click="editing && openBlock(bi)">
                <span class="text-xs font-semibold tracking-wider uppercase" :class="b.kind === 'main' ? 'text-accent-ink' : 'text-fg-muted'">{{ blockLabel(b) }}</span>
                <span class="truncate text-xs text-fg-muted">
                  · {{ t('plan.rounds', { n: b.rounds }) }}<template v-if="b.restSec"> · {{ t('plan.rest', { time: formatDuration(b.restSec) }) }}</template>
                </span>
                <SlidersHorizontal v-if="editing" class="size-3.5 shrink-0 text-fg-muted" />
              </component>
              <template v-if="editing">
                <button class="grid size-8 place-items-center rounded-lg text-fg-muted hover:text-fg" :class="endClass" :aria-disabled="bi === 0 || undefined" :aria-label="t('edit.blockUp')" @click="keepFocus(() => moveBlock(draft!, bi, -1))"><ArrowUp class="size-4" /></button>
                <button class="grid size-8 place-items-center rounded-lg text-fg-muted hover:text-fg" :class="endClass" :aria-disabled="bi === w.blocks.length - 1 || undefined" :aria-label="t('edit.blockDown')" @click="keepFocus(() => moveBlock(draft!, bi, 1))"><ArrowDown class="size-4" /></button>
              </template>
            </header>

            <TransitionGroup tag="ul" class="relative px-2 pb-2" :move-class="listMove"
              enter-active-class="motion-fade transition duration-300" enter-from-class="opacity-0"
              leave-active-class="motion-fade transition duration-150 absolute inset-x-2" leave-to-class="opacity-0">
              <li v-for="(it, ii) in b.items" :key="keyOf(it)" :data-item="keyOf(it)" class="relative">
                <!-- Superset connector -->
                <span v-if="b.items.length > 1 && ii < b.items.length - 1" class="absolute top-11 bottom-[-6px] left-[1.6rem] w-px bg-gradient-to-b from-accent/60 to-accent/10" aria-hidden="true" />
                <div class="flex items-center gap-1">
                  <component
                    :is="editing ? 'button' : 'RouterLink'"
                    :to="editing ? undefined : `/exercises/${it.exerciseId}`"
                    class="group flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-3 text-left transition hover:bg-surface active:scale-[0.99]"
                    @click="editing && openItem(bi, ii)"
                  >
                    <span class="relative z-10 grid size-7 shrink-0 place-items-center rounded-full bg-surface text-xs font-semibold text-fg-muted ring-1 ring-border">
                      {{ blockNumbers[bi] ? `${blockNumbers[bi]}${b.items.length > 1 ? String.fromCharCode(97 + ii) : ''}` : '·' }}
                    </span>
                    <span class="min-w-0 flex-1">
                      <span class="block font-medium">{{ shownName(ex(it.exerciseId)) ?? it.exerciseId }}</span>
                      <span class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-muted">
                        <span class="tabular font-semibold text-fg">{{ b.rounds > 1 ? `${b.rounds} × ` : '' }}{{ formatTarget(it, ex(it.exerciseId)) }}</span>
                        <span v-if="it.tempo" class="rounded-md bg-surface px-1.5 font-mono text-xs ring-1 ring-border" :title="t('workout.tempoTitle')">{{ formatTempo(it.tempo) }}</span>
                        <span v-if="it.restSec">{{ t('workout.thenRest', { time: formatDuration(it.restSec) }) }}</span>
                        <span v-if="it.note" class="italic">{{ it.note }}</span>
                      </span>
                      <MuscleChips v-if="!editing && ex(it.exerciseId) && b.kind !== 'warmup'" :main="ex(it.exerciseId)!.muscles.main" class="mt-2" />
                    </span>
                    <ChevronRight v-if="!editing" class="mt-1 size-4 shrink-0 text-fg-muted opacity-0 transition group-hover:opacity-100" />
                  </component>
                  <div v-if="editing" class="flex flex-col">
                    <button class="grid size-8 place-items-center rounded-lg text-fg-muted hover:text-fg" :class="endClass" :aria-disabled="(bi === 0 && ii === 0) || undefined" :aria-label="t('workout.itemUp')" @click="moveItemKeepingFocus(bi, ii, -1, $event)"><ArrowUp class="size-4" /></button>
                    <button class="grid size-8 place-items-center rounded-lg text-fg-muted hover:text-fg" :class="endClass" :aria-disabled="(bi === w.blocks.length - 1 && ii === b.items.length - 1) || undefined" :aria-label="t('workout.itemDown')" @click="moveItemKeepingFocus(bi, ii, 1, $event)"><ArrowDown class="size-4" /></button>
                  </div>
                </div>
                <div v-if="editing && ii < b.items.length - 1" class="relative z-10 -my-1.5 flex justify-center">
                  <button class="inline-flex items-center gap-1 rounded-full bg-bg-elev px-2.5 py-0.5 text-[11px] font-medium text-fg-muted ring-1 ring-border transition hover:text-accent-ink active:scale-95"
                    @click="unlinkAfter(draft!, bi, ii)">
                    <Unlink2 class="size-3" /> {{ t('workout.split') }}
                  </button>
                </div>
              </li>
            </TransitionGroup>
          </motion.article>
        </li>
      </TransitionGroup>

      <button
        v-if="editing"
        class="mt-4 flex w-full items-center justify-center gap-2 rounded-[28px] border-2 border-dashed border-border py-5 font-medium text-fg-muted transition hover:border-accent/50 hover:text-accent-ink active:scale-[0.99]"
        @click="pickerOpen = true"
      >
        <Plus class="size-5" /> {{ t('edit.addExercise') }}
      </button>

      <!-- Addons (view mode) -->
      <section v-if="!editing && w.addons.length" class="mt-6">
        <h2 class="mb-2 text-sm font-medium tracking-wide text-fg-muted uppercase">{{ t('workout.afterwards') }}</h2>
        <RouterLink v-for="a in w.addons" :key="a" :to="`/workouts/${a}`"
          class="group flex items-center gap-3 rounded-[24px] bg-bg-elev p-3 ring-1 ring-border transition hover:ring-accent/40">
          <KeyBadge :letter="lib.workoutById.get(a)?.key ?? '?'" size="sm" muted />
          <span class="flex-1 font-medium">{{ workoutName(lib.workoutById.get(a)) }}</span>
          <ChevronRight class="size-4 text-fg-muted transition group-hover:translate-x-0.5" />
        </RouterLink>
      </section>
    </template>

    <!-- Save bar -->
    <Transition enter-active-class="motion-fade transition duration-[420ms] ease-[var(--ease-spring)]" enter-from-class="motion-safe:translate-y-[150%] motion-reduce:opacity-0"
      leave-active-class="motion-fade transition duration-200" leave-to-class="motion-safe:translate-y-[150%] motion-reduce:opacity-0">
      <div v-if="editing" class="glass fixed inset-x-0 bottom-4 z-30 mx-auto w-[min(32rem,calc(100%-2rem))] rounded-[26px] p-2 shadow-xl ring-1 ring-border"
        style="bottom: max(1rem, env(safe-area-inset-bottom))">
        <!-- always there (empty: hidden), so what comes into it is said -->
        <p class="text-sm" :class="[error ? 'text-danger' : 'text-fg-muted', error || ((dirty || isNew) && invalid) ? 'px-3 pt-1 pb-2' : 'sr-only']" role="status">{{ error || (dirty || isNew ? invalid : '') }}</p>
        <div class="flex gap-2">
          <Button variant="secondary" class="flex-1" @click="discard">{{ dirty || isNew ? t('action.discard') : t('action.done') }}</Button>
          <Button class="flex-1" :loading="saving" :disabled="!dirty || !!invalid" @click="save">{{ t('action.save') }}</Button>
        </div>
      </div>
    </Transition>

    <ItemSheet v-model:open="itemOpen" :item="editedItem" :exercise="editedItem ? ex(editedItem.exerciseId) : undefined" @remove="removeEditedItem" />
    <BlockSheet v-model:open="blockOpen" :block="editedBlock" @remove="removeEditedBlock" />
    <ExercisePicker v-model:open="pickerOpen" @pick="pick" />
    <Sheet v-model:open="deleteOpen" :title="t('workout.deleteTitle', { name: workoutName(saved) ?? t('workout.it') })" :description="t('workout.deleteBody')">
      <p v-if="deleteError" class="pb-2 text-sm text-danger" role="alert">{{ deleteError }}</p>
      <template #footer>
        <Button variant="secondary" class="flex-1" @click="deleteOpen = false">{{ t('action.cancel') }}</Button>
        <Button class="flex-1" @click="confirmDelete">{{ t('action.delete') }}</Button>
      </template>
    </Sheet>
  </main>
</template>
