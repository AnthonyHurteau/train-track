<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Stepper from '@/components/ui/Stepper.vue'
import Segmented from '@/components/ui/Segmented.vue'
import Button from '@/components/ui/Button.vue'
import { computed } from 'vue'
import { defaultRestAfter, restAfterOf } from '@/lib/session-plan'
import type { Block, BlockKind } from '@/lib/types'
import { t } from '@/lib/i18n'

const props = defineProps<{ block: Block | null }>()
const emit = defineEmits<{ remove: [] }>()
const open = defineModel<boolean>('open', { default: false })
const kinds = computed<{ value: BlockKind; label: string }[]>(() => [
  { value: 'warmup', label: t('block.warmup') },
  { value: 'main', label: t('block.main') },
  { value: 'finisher', label: t('block.finisher') },
])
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
  <Sheet v-model:open="open" :title="t('blockSheet.title')" :description="t('blockSheet.body')">
    <div v-if="block" class="space-y-3 pb-4">
      <Segmented v-model="block.kind" :options="kinds" :label="t('blockSheet.type')" />
      <Stepper v-model="block.rounds" :label="t('blockSheet.rounds')" :min="1" :max="20" />
      <Stepper v-model="block.restSec" :label="t('blockSheet.restRounds')" :max="600" :step="15" :suffix="t('unit.secSuffix')" />
      <Stepper v-model="restAfter" :label="t('blockSheet.restAfter')" :max="600" :step="15" :suffix="t('unit.secSuffix')" />
      <Button variant="ghost" class="w-full text-danger hover:text-danger" @click="emit('remove')">
        <Trash2 class="size-4" /> {{ t('blockSheet.remove') }}
      </Button>
    </div>
  </Sheet>
</template>
