<script setup lang="ts">
/**
 * Changes the workout in progress, for this session only: reorder, swap, remove or add exercises, change
 * the rounds. What's logged stays as logged; finished blocks are listed, not editable.
 */
import { computed, ref, watch } from 'vue'
import { ArrowDown, ArrowLeftRight, ArrowUp, Check, Minus, Plus, Trash2, X } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import ExercisePicker from '@/components/editor/ExercisePicker.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { blockLabel, formatTarget } from '@/lib/format'
import { itemsInRound, MAX_LOG_SETS, MAX_ROUNDS, type PlanBlock } from '@/lib/session-plan'
import { buzz } from '@/lib/haptics'
import { t as tr } from '@/lib/i18n' // `t` is the training store here
import type { Exercise } from '@/lib/types'
import { shownName } from '@/lib/exercise-text'
import { keepFocus } from '@/lib/utils'

const open = defineModel<boolean>('open', { default: false })
const lib = useLibrary()
const t = useTraining()

const notice = ref('')
watch(open, (o) => o && (notice.value = ''))

const name = (id: string) => shownName(lib.exerciseById.get(id)) ?? id
/** The label of a block by what it still does (a superset with one exercise left is straight sets). */
function label(b: PlanBlock, bi: number) {
  const e = t.editor
  const round = e && !e.finished(bi) ? e.current(bi) : b.rounds
  return blockLabel({ ...b, items: itemsInRound(b, round) })
}

const blocks = computed(() =>
  t.plan.map((b, bi) => {
    const e = t.editor!
    return { b, bi, key: blockKey(b, bi), finished: e.finished(bi), started: e.started(bi), current: e.current(bi), open: e.open(bi), min: e.minRounds(bi) }
  }),
)
const currentUid = computed(() => t.step?.uid)
/** A block's key that a reorder inside it doesn't change (its first item does: the row would be remounted, focus lost). */
function blockKey(b: PlanBlock, bi: number) {
  return b.items.map((i) => i.uid).sort()[0] ?? `b${bi}`
}

function apply(ok: boolean, why = '') {
  // refused because the session couldn't be saved any more: that says why, whatever the edit
  notice.value = ok ? '' : t.editor?.tooBig ? tr('edit.tooBig', { sets: MAX_LOG_SETS }) : why
  if (ok) buzz(10)
}
const last = () => tr('edit.nothingLeft')

// The picker serves three things: swap an exercise, add one to a block, add a block.
type Pick = { kind: 'swap'; bi: number; uid: string } | { kind: 'add'; bi: number } | { kind: 'block' }
const picking = ref<Pick | null>(null)
const pickerOpen = computed({ get: () => !!picking.value, set: (o) => !o && (picking.value = null) })
/** The exercise being swapped out. */
const swapping = computed(() => {
  const p = picking.value
  const id = p?.kind === 'swap' ? t.plan[p.bi]?.items.find((i) => i.uid === p.uid)?.exerciseId : undefined
  return id ? lib.exerciseById.get(id) : undefined
})
const pickerTitle = computed(() => (swapping.value ? tr('edit.insteadOf', { name: shownName(swapping.value) }) : tr('edit.addExercise')))
function picked(ex: Exercise) {
  const p = picking.value
  const e = t.editor
  picking.value = null
  if (!p || !e) return
  const already = tr('edit.already', { name: shownName(ex) })
  if (p.kind === 'swap') apply(t.applyEdit(e.swap(p.bi, p.uid, ex)), already)
  else if (p.kind === 'add') apply(t.applyEdit(e.add(p.bi, ex)), e.open(p.bi).length >= 8 ? tr('edit.blockFull') : already)
  else apply(t.applyEdit(e.addBlock(ex)))
}

const remove = (bi: number, uid: string) => apply(t.applyEdit(t.editor!.remove(bi, uid)), last())
const move = (bi: number, uid: string, dir: -1 | 1) => keepFocus(() => apply(t.applyEdit(t.editor!.move(bi, uid, dir))))
const moveBlock = (bi: number, dir: -1 | 1) => keepFocus(() => apply(t.applyEdit(t.editor!.moveBlock(bi, dir))))
const removeBlock = (bi: number) => apply(t.applyEdit(t.editor!.removeBlock(bi)), last())
const setRounds = (bi: number, n: number) => apply(t.applyEdit(t.editor!.setRounds(bi, n)), last())
/** A block can move past a neighbour only when neither has started. */
const canMoveBlock = (bi: number, dir: -1 | 1) => {
  const other = blocks.value[bi + dir]
  return !!other && !blocks.value[bi]!.started && !other.started && !other.finished
}
</script>

<template>
  <Sheet v-model:open="open" :title="tr('session.edit')" :description="tr('edit.body')">
    <TransitionGroup tag="ol" class="relative space-y-3 pb-2" move-class="motion-safe:transition-transform duration-300 ease-[var(--ease-spring)]"
      enter-active-class="motion-fade transition duration-300" enter-from-class="opacity-0 motion-safe:-translate-y-2"
      leave-active-class="motion-fade transition duration-200 absolute inset-x-0" leave-to-class="opacity-0">
      <li v-for="x in blocks" :key="x.key" :data-block="x.bi">
        <p v-if="x.finished" class="flex items-center gap-2 px-1 text-sm text-fg-muted">
          <Check class="size-4 text-accent-ink" aria-hidden="true" />
          <span class="truncate">{{ label(x.b, x.bi) }} · {{ x.b.items.map((i) => name(i.exerciseId)).filter((n, i, all) => all.indexOf(n) === i).join(', ') }}</span>
          <span class="sr-only">{{ tr('edit.doneSuffix') }}</span>
        </p>
        <section v-else class="rounded-2xl bg-surface/60 p-3 ring-1 ring-border" :aria-label="tr('plan.block', { n: x.bi + 1, label: label(x.b, x.bi) })">
          <header class="-mr-1.5 flex items-center">
            <p class="mr-2 min-w-0 flex-1 text-sm font-medium">
              {{ label(x.b, x.bi) }}
              <span v-if="x.started" class="text-fg-muted"> · {{ tr('edit.round', { n: x.current, total: x.b.rounds }) }}</span>
            </p>
            <template v-if="!x.started">
              <button class="-my-1 grid size-10 place-items-center rounded-lg text-fg-muted hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted" :aria-disabled="!canMoveBlock(x.bi, -1) || undefined" :aria-label="tr('edit.blockUp')" @click="canMoveBlock(x.bi, -1) && moveBlock(x.bi, -1)"><ArrowUp class="size-4" /></button>
              <button class="-my-1 grid size-10 place-items-center rounded-lg text-fg-muted hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted" :aria-disabled="!canMoveBlock(x.bi, 1) || undefined" :aria-label="tr('edit.blockDown')" @click="canMoveBlock(x.bi, 1) && moveBlock(x.bi, 1)"><ArrowDown class="size-4" /></button>
            </template>
            <button class="-my-1 grid size-10 place-items-center rounded-lg text-fg-muted hover:text-danger" :aria-label="tr('edit.removeBlock')" @click="removeBlock(x.bi)"><Trash2 class="size-4" /></button>
          </header>

          <TransitionGroup tag="ul" class="relative mt-2 space-y-1.5" move-class="motion-safe:transition-transform duration-300 ease-[var(--ease-spring)]"
            enter-active-class="motion-fade transition duration-300" enter-from-class="opacity-0 motion-safe:-translate-x-3"
            leave-active-class="motion-fade transition duration-200 absolute inset-x-0" leave-to-class="opacity-0 motion-safe:translate-x-3">
            <li
              v-for="(o, k) in x.open"
              :key="o.item.uid"
              class="flex items-center rounded-xl bg-bg-elev py-1 pr-0.5 pl-3 ring-1"
              :class="o.item.uid === currentUid ? 'ring-accent/60' : 'ring-border'"
            >
              <span class="mr-1 min-w-0 flex-1">
                <span class="block truncate font-medium">{{ name(o.item.exerciseId) }}</span>
                <span class="block truncate text-xs" :class="o.item.uid === currentUid ? 'text-accent-ink' : 'text-fg-muted'">
                  {{ o.item.uid === currentUid ? `${tr('plan.now')} · ` : '' }}{{ formatTarget(o.item, lib.exerciseById.get(o.item.exerciseId), { reps: true }) }}
                </span>
              </span>
              <button v-if="x.open.length > 1" class="grid size-10 place-items-center rounded-lg text-fg-muted hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted" :aria-disabled="k === 0 || undefined" :aria-label="tr('edit.up', { name: name(o.item.exerciseId) })" @click="k > 0 && move(x.bi, o.item.uid, -1)"><ArrowUp class="size-4" /></button>
              <button v-if="x.open.length > 1" class="grid size-10 place-items-center rounded-lg text-fg-muted hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted" :aria-disabled="k === x.open.length - 1 || undefined" :aria-label="tr('edit.down', { name: name(o.item.exerciseId) })" @click="k < x.open.length - 1 && move(x.bi, o.item.uid, 1)"><ArrowDown class="size-4" /></button>
              <button class="grid size-10 place-items-center rounded-lg text-fg-muted hover:text-fg" :aria-label="tr('edit.swap', { name: name(o.item.exerciseId) })" @click="picking = { kind: 'swap', bi: x.bi, uid: o.item.uid }"><ArrowLeftRight class="size-4" /></button>
              <button class="grid size-10 place-items-center rounded-lg text-fg-muted hover:text-danger" :aria-label="tr('edit.remove', { name: name(o.item.exerciseId) })" @click="remove(x.bi, o.item.uid)"><X class="size-4" /></button>
            </li>
          </TransitionGroup>

          <div class="mt-2 flex items-center gap-2">
            <button class="inline-flex items-center gap-1 rounded-full px-2 py-1 text-sm font-medium text-accent-ink transition active:scale-95" @click="picking = { kind: 'add', bi: x.bi }">
              <Plus class="size-4" /> {{ x.open.length > 1 ? tr('edit.addToSuperset') : tr('edit.makeSuperset') }}
            </button>
            <span class="flex-1" />
            <span class="text-sm text-fg-muted" :id="`rounds-${x.bi}`">{{ tr('plan.rounds', { n: x.b.rounds }) }}</span>
            <div class="flex items-center rounded-full bg-bg-elev ring-1 ring-border" role="group" :aria-labelledby="`rounds-${x.bi}`">
              <button class="grid size-10 place-items-center rounded-full text-fg-muted hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted" :aria-disabled="x.b.rounds <= x.min || undefined" :aria-label="tr('edit.roundLess')" @click="x.b.rounds > x.min && setRounds(x.bi, x.b.rounds - 1)"><Minus class="size-4" /></button>
              <button class="grid size-10 place-items-center rounded-full text-fg-muted hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted" :aria-disabled="x.b.rounds >= MAX_ROUNDS || undefined" :aria-label="tr('edit.roundMore')" @click="x.b.rounds < MAX_ROUNDS && setRounds(x.bi, x.b.rounds + 1)"><Plus class="size-4" /></button>
            </div>
          </div>
        </section>
      </li>
    </TransitionGroup>

    <button
      class="mt-1 mb-2 flex w-full items-center justify-center gap-1.5 rounded-2xl py-3 text-sm font-medium text-accent-ink border border-dashed border-border transition hover:border-accent/50 active:scale-[0.99]"
      @click="picking = { kind: 'block' }"
    >
      <Plus class="size-4" /> {{ tr('edit.addAnExercise') }}
    </button>
    <p v-if="notice" class="pb-3 text-sm text-danger" role="alert">{{ notice }}</p>

    <ExercisePicker v-model:open="pickerOpen" :title="pickerTitle" :like="swapping" @pick="picked" />
  </Sheet>
</template>
