<script setup lang="ts">
/**
 * The whole session at a glance, at any point of it: every block and exercise with what's done, now and
 * next (and last time's weight, to set up the next one). Tap an exercise for how to do it.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { Check, ChevronLeft, ChevronRight } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import ExerciseHowTo from '@/components/exercise/ExerciseHowTo.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { blockLabel, formatDuration, formatTarget } from '@/lib/format'
import { formatKg } from '@/lib/plates'
import { overview, prefill, type RoundState } from '@/lib/session'
import { restAfterOf, type PlanItem } from '@/lib/session-plan'
import { t as tr } from '@/lib/i18n' // `t` is the training store here
import { shownName } from '@/lib/exercise-text'

const open = defineModel<boolean>('open', { default: false })
const lib = useLibrary()
const t = useTraining()

const blocks = computed(() => (t.active ? overview(t.plan, t.steps, t.active.done, t.active.index) : []))
function detail(item: PlanItem, round: number) {
  const ex = lib.exerciseById.get(item.exerciseId)
  const l = t.active ? prefill(t.logs, t.active.workoutId, item.exerciseId, round, t.plan.findIndex((b) => b.items.some((x) => x.uid === item.uid))) : undefined
  const w = l?.weightKg !== undefined && ex?.equipment === 'dumbbell' ? ` · ${tr('session.kgLastTime', { kg: formatKg(l.weightKg) })}` : ''
  return `${formatTarget(item, ex, { reps: true })}${w}`
}
const name = (id: string) => shownName(lib.exerciseById.get(id)) ?? id
function restText(bi: number) {
  const b = blocks.value[bi]!.block
  const parts = []
  if (b.rounds > 1) parts.push(tr('plan.rounds', { n: b.rounds }))
  if (b.rounds > 1 && b.restSec) parts.push(tr('plan.rest', { time: formatDuration(b.restSec) }))
  if (bi < blocks.value.length - 1) {
    const after = restAfterOf(b)
    parts.push(after ? tr('plan.toNext', { time: formatDuration(after) }) : tr('plan.straightToNext'))
  }
  return parts.join(' · ')
}
const stateText = (s: RoundState) => tr(`plan.state.${s}`)

/** The exercise shown (how to do it) and its block's round, or the plan when none. */
const shown = ref<{ item: PlanItem; round: number } | null>(null)
const shownEx = computed(() => (shown.value ? lib.exerciseById.get(shown.value.item.exerciseId) : undefined))
const list = ref<HTMLElement>()
watch(open, async (o) => {
  if (!o) {
    shown.value = null
    lastUid = undefined
    return
  }
  // Open on where the session is.
  await nextTick()
  list.value?.querySelector('[data-now]')?.scrollIntoView({ block: 'center' })
})
/** Focus follows the swap (after the out-in transition has mounted the new view): onto the back button, or back onto the row. */
const backButton = ref<HTMLElement>()
let lastUid: string | undefined
function show(item: PlanItem, round: number) {
  lastUid = item.uid
  shown.value = { item, round }
}
function entered() {
  if (shown.value) backButton.value?.focus()
  else if (lastUid) list.value?.querySelector<HTMLElement>(`[data-uid="${lastUid}"]`)?.focus()
}
</script>

<template>
  <Sheet
    v-model:open="open"
    :title="shownName(shownEx) ?? tr('plan.title')"
    :description="shown ? detail(shown.item, shown.round) : tr('plan.hint')"
  >
    <Transition
      mode="out-in"
      enter-active-class="motion-fade transition duration-200 ease-out"
      :enter-from-class="shown ? 'opacity-0 motion-safe:translate-x-4' : 'opacity-0 motion-safe:-translate-x-4'"
      leave-active-class="motion-fade transition duration-150 ease-in"
      leave-to-class="opacity-0"
      @after-enter="entered"
    >
      <div v-if="shown && shownEx" key="howto" class="pb-4">
        <button ref="backButton" class="mb-3 -ml-1 inline-flex items-center gap-1 rounded-full px-2 py-1 text-sm font-medium text-accent-ink transition active:scale-95" @click="shown = null">
          <ChevronLeft class="size-4" aria-hidden="true" /> {{ tr('plan.back') }}
        </button>
        <ExerciseHowTo :exercise="shownEx" :tempo="shown.item.tempo" />
      </div>

      <ol v-else ref="list" key="plan" class="space-y-3 pb-4">
        <li v-for="b in blocks" :key="b.block.items[0]?.uid ?? b.bi" :data-now="b.state === 'now' ? '' : undefined">
          <section
            class="rounded-2xl p-3 ring-1 transition"
            :class="b.state === 'now' ? 'bg-accent/[0.06] ring-accent/40' : b.state === 'done' ? 'bg-surface/40 ring-border opacity-70' : 'bg-surface/60 ring-border'"
            :aria-label="tr('plan.block', { n: b.bi + 1, label: blockLabel({ ...b.block, items: b.roundItems }) })"
          >
            <header class="flex items-start gap-2 px-1">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium">{{ blockLabel({ ...b.block, items: b.roundItems }) }}</p>
                <p v-if="restText(b.bi)" class="text-xs text-fg-muted">{{ restText(b.bi) }}</p>
              </div>
              <span v-if="b.state === 'done'" class="flex items-center gap-1 text-xs font-medium text-accent-ink"><Check class="size-3.5" aria-hidden="true" /> {{ tr('action.done') }}</span>
              <span v-else-if="b.state === 'now' && b.block.rounds > 1" class="shrink-0 text-xs font-medium text-accent-ink">{{ tr('session.round', { n: b.round, total: b.block.rounds }) }}</span>
            </header>
            <ul class="mt-2 space-y-1.5">
              <li v-for="x in b.items" :key="x.item.uid">
                <button
                  class="flex w-full items-center gap-3 rounded-xl bg-bg-elev py-2 pr-2 pl-3 text-left ring-1 transition active:scale-[0.99]"
                  :class="x.now ? 'ring-accent/60' : 'ring-border'"
                  :data-uid="x.item.uid"
                  @click="show(x.item, b.round)"
                >
                  <span class="min-w-0 flex-1">
                    <span class="flex items-center gap-2">
                      <span class="truncate font-medium"><span class="sr-only">{{ tr('howto.prefix') }}</span>{{ name(x.item.exerciseId) }}</span>
                      <span v-if="x.now" class="shrink-0 rounded-full bg-gradient-accent px-2 py-px text-[0.7rem] font-semibold text-white">{{ tr('plan.now') }}</span>
                      <span v-else-if="x.next" class="shrink-0 rounded-full bg-accent/15 px-2 py-px text-[0.7rem] font-semibold text-accent-ink">{{ tr('session.nextLabel') }}</span>
                    </span>
                    <span class="block truncate text-xs text-fg-muted">{{ detail(x.item, b.round) }}</span>
                  </span>
                  <span v-if="x.rounds.length > 1" class="flex shrink-0 items-center gap-1" role="img" :aria-label="x.rounds.map((r) => tr('plan.roundState', { n: r.round, state: stateText(r.state) })).join(', ')">
                    <span
                      v-for="r in x.rounds"
                      :key="r.round"
                      class="h-1.5 rounded-full transition-all duration-300"
                      :class="{
                        'w-4 bg-accent': r.state === 'now',
                        'w-1.5 bg-accent': r.state === 'done',
                        'w-1.5 bg-fg-muted/40': r.state === 'skipped',
                        'w-1.5 bg-border': r.state === 'todo',
                      }"
                    />
                  </span>
                  <Check v-else-if="x.rounds[0]?.state === 'done'" class="size-4 shrink-0 text-accent-ink" :aria-label="stateText('done')" />
                  <span v-else-if="x.rounds[0]?.state === 'skipped'" class="shrink-0 text-xs text-fg-muted">{{ tr('item.skipped') }}</span>
                  <ChevronRight class="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
                </button>
              </li>
            </ul>
          </section>
        </li>
      </ol>
    </Transition>
  </Sheet>
</template>
