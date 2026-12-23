<script setup lang="ts">
/** One logged session in detail, with delete. */
import { computed, ref, watch } from 'vue'
import { difficultyColor, difficultyLabel, difficultyTextColor } from '@/lib/difficulty'
import { Trash2 } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Button from '@/components/ui/Button.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { formatSet } from '@/lib/history'
import { formatClock, summarize } from '@/lib/session'
import type { SessionLog } from '@/lib/types'
import { date, num, t } from '@/lib/i18n'
import { shownName } from '@/lib/exercise-text'
import { loggedName } from '@/lib/workout-text'

const props = defineProps<{ log: SessionLog | null }>()
const emit = defineEmits<{ close: [] }>()
const lib = useLibrary()
const training = useTraining()
const confirming = ref(false)
const busy = ref(false)
const error = ref('')

const open = computed({ get: () => !!props.log, set: (v) => !v && (emit('close'), (confirming.value = false)) })
const title = computed(() => (props.log ? `${props.log.workoutKey} · ${loggedName(props.log, lib.workoutById)}` : ''))
const when = computed(() =>
  props.log
    ? `${date(props.log.startedAt * 1000, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · ${formatClock(props.log.endedAt - props.log.startedAt)}`
    : '',
)
/** Sets, then reps and weight lifted when there are any (a timed-only session has neither). */
const statsLine = computed(() => {
  if (!props.log) return ''
  const s = summarize(props.log.entries)
  return [t('history.sets', { n: s.sets }), s.reps ? t('unit.reps', { n: s.reps }) : '', s.volumeKg ? t('history.lifted', { kg: num(s.volumeKg) }) : '']
    .filter(Boolean)
    .join(' · ')
})

// Another session (or none): its own sheet, without the last one's error or confirm.
watch(
  () => props.log?.id,
  () => {
    error.value = ''
    confirming.value = false
  },
)

async function remove() {
  if (!props.log) return
  const id = props.log.id
  busy.value = true
  error.value = ''
  try {
    await training.deleteLog(id)
    if (props.log?.id === id) emit('close')
  } catch {
    if (props.log?.id === id) error.value = t('history.deleteFailed')
  } finally {
    busy.value = false
    confirming.value = false
  }
}
</script>

<template>
  <Sheet v-model:open="open" :title="title" :description="when">
    <div v-if="log" class="space-y-3 pb-4">
      <p class="text-sm text-fg-muted">{{ statsLine }}</p>
      <div v-for="e in log.entries" :key="`${e.block}-${e.exerciseId}`" class="rounded-2xl bg-surface p-3 ring-1 ring-border">
        <RouterLink :to="`/exercises/${e.exerciseId}`" class="font-semibold hover:text-accent-ink">
          {{ shownName(lib.exerciseById.get(e.exerciseId)) ?? e.exerciseId }}
        </RouterLink>
        <ol class="mt-1.5 flex flex-wrap gap-1.5">
          <li
            v-for="(s, i) in e.sets"
            :key="i"
            class="tabular rounded-lg px-2 py-1 text-xs ring-1 ring-border"
            :class="s.skipped ? 'text-fg-muted line-through' : 'bg-bg-elev'"
          >
            {{ formatSet(s) }}
            <!-- difficulty under the reps: five pips up to the logged effort, in the slider's green → red -->
            <span
              v-if="s.difficulty !== undefined && !s.skipped" class="mt-1 flex items-center gap-1.5 text-[10px] font-medium"
              :style="{ '--dc': difficultyColor(s.difficulty), color: difficultyTextColor(s.difficulty) }" :aria-label="t('history.difficulty', { n: s.difficulty, label: difficultyLabel(s.difficulty) })"
            >
              <span class="flex gap-0.5" aria-hidden="true">
                <span v-for="k in 5" :key="k" class="h-1 w-2 rounded-full" :class="k <= s.difficulty ? 'bg-(--dc)' : 'bg-border'" :data-on="k <= s.difficulty" />
              </span>
              <span aria-hidden="true">{{ difficultyLabel(s.difficulty) }}</span>
            </span>
          </li>
        </ol>
      </div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <Button v-if="!confirming" variant="ghost" class="w-full text-danger" @click="confirming = true"><Trash2 class="size-4" /> {{ t('history.delete') }}</Button>
      <div v-else class="flex gap-3">
        <Button variant="secondary" class="flex-1" @click="confirming = false">{{ t('action.keepShort') }}</Button>
        <Button class="flex-1" :loading="busy" @click="remove">{{ t('history.deleteForGood') }}</Button>
      </div>
    </div>
  </Sheet>
</template>
