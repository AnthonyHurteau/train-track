<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Stepper from '@/components/ui/Stepper.vue'
import Segmented from '@/components/ui/Segmented.vue'
import Button from '@/components/ui/Button.vue'
import { computed } from 'vue'
import { defaultRestAfter, restAfterOf } from '@/lib/session-plan'
import type { Block, BlockKind } from '@/lib/types'

const props = defineProps<{ block: Block | null }>()
const emit = defineEmits<{ remove: [] }>()
const open = defineModel<boolean>('open', { default: false })
const kinds: { value: BlockKind; label: string }[] = [
  { value: 'warmup', label: 'Warm-up' },
  { value: 'main', label: 'Main' },
  { value: 'finisher', label: 'Finisher' },
]
/** Stored only when it isn't the default (back to it: nothing to save). */
const restAfter = computed({
  get: () => (props.block ? restAfterOf(props.block) : 0),
  set: (v: number) => {
    const b = props.block
    if (!b) return
    if (v === defaultRestAfter(b)) delete b.restAfterSec
    else b.restAfterSec = v
  },
})
</script>

<template>
  <Sheet v-model:open="open" title="Block" description="Rounds go through every exercise in the block, then rest. After the last round, a rest before the next block.">
    <div v-if="block" class="space-y-3 pb-4">
      <Segmented v-model="block.kind" :options="kinds" label="Block type" />
      <Stepper v-model="block.rounds" label="Rounds" :min="1" :max="20" />
      <Stepper v-model="block.restSec" label="Rest between rounds" :max="600" :step="15" suffix="sec" />
      <Stepper v-model="restAfter" label="Rest before the next block" :max="600" :step="15" suffix="sec" />
      <Button variant="ghost" class="w-full text-danger hover:text-danger" @click="emit('remove')">
        <Trash2 class="size-4" /> Remove block
      </Button>
    </div>
  </Sheet>
</template>
