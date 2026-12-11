<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Stepper from '@/components/ui/Stepper.vue'
import Segmented from '@/components/ui/Segmented.vue'
import Button from '@/components/ui/Button.vue'
import type { Block, BlockKind } from '@/lib/types'

defineProps<{ block: Block | null }>()
const emit = defineEmits<{ remove: [] }>()
const open = defineModel<boolean>('open', { default: false })
const kinds: { value: BlockKind; label: string }[] = [
  { value: 'warmup', label: 'Warm-up' },
  { value: 'main', label: 'Main' },
  { value: 'finisher', label: 'Finisher' },
]
</script>

<template>
  <Sheet v-model:open="open" title="Block" description="Rounds go through every exercise in the block, then rest.">
    <div v-if="block" class="space-y-3 pb-4">
      <Segmented v-model="block.kind" :options="kinds" label="Block type" />
      <Stepper v-model="block.rounds" label="Rounds" :min="1" :max="20" />
      <Stepper v-model="block.restSec" label="Rest between rounds" :max="600" :step="15" suffix="sec" />
      <Button variant="ghost" class="w-full text-danger hover:text-danger" @click="emit('remove')">
        <Trash2 class="size-4" /> Remove block
      </Button>
    </div>
  </Sheet>
</template>
