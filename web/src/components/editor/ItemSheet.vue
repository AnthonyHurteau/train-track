<script setup lang="ts">
/** Edits one block item's target in place (the caller owns a draft copy). */
import { computed } from 'vue'
import { Trash2 } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Stepper from '@/components/ui/Stepper.vue'
import Segmented from '@/components/ui/Segmented.vue'
import Switch from '@/components/ui/Switch.vue'
import TextField from '@/components/ui/TextField.vue'
import Button from '@/components/ui/Button.vue'
import type { BlockItem, Exercise } from '@/lib/types'
import { setTargetMode, targetMode } from '@/lib/workout-edit'
import { formatTempo } from '@/lib/format'

const props = defineProps<{ item: BlockItem | null; exercise?: Exercise }>()
const emit = defineEmits<{ remove: [] }>()
const open = defineModel<boolean>('open', { default: false })

const modes = computed(() =>
  props.exercise?.tracking === 'time'
    ? [{ value: 'time' as const, label: 'Timed' }]
    : [
        { value: 'range' as const, label: 'Reps' },
        { value: 'failure' as const, label: 'To failure' },
        { value: 'time' as const, label: 'Timed' },
      ],
)
const mode = computed({
  get: () => (props.item ? targetMode(props.item) : 'range'),
  set: (m) => props.item && setTargetMode(props.item, m),
})

/** Getter/setter pair for optional numeric fields. */
function num(key: 'repMin' | 'repMax' | 'durationSec' | 'restSec', fallback: number) {
  return computed({
    get: () => props.item?.[key] ?? fallback,
    set: (v: number) => {
      if (!props.item) return
      props.item[key] = v
      if (key === 'repMin' && (props.item.repMax ?? v) < v) props.item.repMax = v
      if (key === 'repMax' && (props.item.repMin ?? v) > v) props.item.repMin = v
    },
  })
}
const repMin = num('repMin', 10)
const repMax = num('repMax', 12)
const duration = num('durationSec', 30)
const restAfter = num('restSec', 20)

const hasTempo = computed({
  get: () => !!props.item?.tempo,
  set: (on) => {
    if (!props.item) return
    if (on) props.item.tempo = { down: 3, pauseBottom: 0, up: 1, pauseTop: 0 }
    else delete props.item.tempo
  },
})
const hasRest = computed({
  get: () => props.item?.restSec !== undefined,
  set: (on) => {
    if (!props.item) return
    if (on) props.item.restSec = 20
    else delete props.item.restSec
  },
})
const note = computed({
  get: () => props.item?.note ?? '',
  set: (v: string) => {
    if (!props.item) return
    if (v) props.item.note = v
    else delete props.item.note
  },
})
</script>

<template>
  <Sheet v-model:open="open" :title="exercise?.name ?? 'Exercise'" description="Target for each round">
    <div v-if="item" class="space-y-3 pb-4">
      <Segmented v-if="modes.length > 1" v-model="mode" :options="modes" label="Target type" />

      <Transition mode="out-in" enter-active-class="transition duration-200" enter-from-class="opacity-0 translate-y-1" leave-active-class="transition duration-100" leave-to-class="opacity-0">
        <div v-if="mode === 'range'" key="range" class="space-y-2">
          <Stepper v-model="repMin" label="Min reps" :min="1" :max="100" />
          <Stepper v-model="repMax" label="Max reps" :min="1" :max="100" />
        </div>
        <p v-else-if="mode === 'failure'" key="failure" class="rounded-2xl bg-surface px-4 py-3 text-sm text-fg-muted ring-1 ring-border">
          Stop 1–2 reps before your form breaks.
        </p>
        <Stepper v-else key="time" v-model="duration" label="Duration" :min="5" :max="3600" :step="5" suffix="sec" />
      </Transition>

      <Switch v-if="mode !== 'time'" v-model="hasTempo" label="Tempo" :hint="item.tempo ? `${formatTempo(item.tempo)} · down, pause, up, pause` : 'Seconds per phase of a rep'" />
      <div v-if="item.tempo && mode !== 'time'" class="grid grid-cols-2 gap-2">
        <Stepper v-model="item.tempo.down" label="Down" :max="10" suffix="s" />
        <Stepper v-model="item.tempo.pauseBottom" label="Pause" :max="10" suffix="s" />
        <Stepper v-model="item.tempo.up" label="Up" :max="10" suffix="s" />
        <Stepper v-model="item.tempo.pauseTop" label="Pause" :max="10" suffix="s" />
      </div>

      <Switch v-model="hasRest" label="Rest after" hint="Before the next exercise in the round" />
      <Stepper v-if="hasRest" v-model="restAfter" label="Rest" :max="600" :step="5" suffix="sec" />

      <TextField v-model="note" label="Note (optional)" />

      <Button variant="ghost" class="w-full text-danger hover:text-danger" @click="emit('remove')">
        <Trash2 class="size-4" /> Remove from workout
      </Button>
    </div>
  </Sheet>
</template>
