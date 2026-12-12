<script setup lang="ts">
/** Edit the plate inventory: handle, collars, and how many plates of each size. */
import { ref, toRaw, watch } from 'vue'
import { Plus, Trash2 } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Stepper from '@/components/ui/Stepper.vue'
import Button from '@/components/ui/Button.vue'
import { formatKg, loadOptions } from '@/lib/plates'
import { useTraining } from '@/stores/training'
import type { PlateInventory } from '@/lib/types'

const open = defineModel<boolean>('open', { default: false })
const training = useTraining()
const draft = ref<PlateInventory | null>(null)
const newKg = ref(2.5)
const error = ref('')
const saving = ref(false)

watch(open, async (o) => {
  if (!o) return
  error.value = ''
  try {
    await training.loadInventory()
    // toRaw: structuredClone throws on the store's reactive proxy
    draft.value = structuredClone(toRaw(training.inventory!))
  } catch {
    error.value = 'Could not load your plates.'
  }
})

function addSize() {
  const kg = Math.round(newKg.value * 100) / 100
  if (!draft.value || kg <= 0 || draft.value.plates.some((p) => p.kg === kg)) return
  draft.value.plates = [...draft.value.plates, { kg, count: 4 }].sort((a, b) => b.kg - a.kg)
}

async function save() {
  if (!draft.value) return
  saving.value = true
  error.value = ''
  try {
    await training.saveInventory({ ...draft.value, plates: draft.value.plates.filter((p) => p.count > 0) })
    open.value = false
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Sheet v-model:open="open" title="Plates" description="What you own. Only weights you can build are offered.">
    <div v-if="draft" class="space-y-3 pb-4">
      <div class="grid grid-cols-2 gap-3">
        <label class="rounded-2xl bg-surface px-4 py-2.5 ring-1 ring-border">
          <span class="block text-xs text-fg-muted">Handle (kg)</span>
          <input v-model.number="draft.handleKg" type="number" step="0.1" min="0" inputmode="decimal" class="tabular w-full bg-transparent font-display text-lg font-semibold outline-none" />
        </label>
        <label class="rounded-2xl bg-surface px-4 py-2.5 ring-1 ring-border">
          <span class="block text-xs text-fg-muted">Collars, both (kg)</span>
          <input v-model.number="draft.collarsKg" type="number" step="0.1" min="0" inputmode="decimal" class="tabular w-full bg-transparent font-display text-lg font-semibold outline-none" />
        </label>
      </div>
      <Stepper v-model="draft.dumbbells" label="Dumbbells" :min="1" :max="4" />

      <h3 class="pt-2 text-xs font-medium tracking-wide text-fg-muted uppercase">Plates</h3>
      <TransitionGroup tag="div" class="space-y-2" enter-active-class="transition duration-300" enter-from-class="opacity-0 -translate-y-2" leave-active-class="transition duration-150" leave-to-class="opacity-0">
        <div v-for="p in draft.plates" :key="p.kg" class="flex items-center gap-2">
          <Stepper v-model="p.count" :label="`${formatKg(p.kg)} kg`" :max="100" class="flex-1" />
          <button class="grid size-11 place-items-center rounded-2xl text-fg-muted transition hover:text-danger" :aria-label="`Remove ${p.kg} kg plates`" @click="draft.plates = draft.plates.filter((x) => x !== p)">
            <Trash2 class="size-4" />
          </button>
        </div>
      </TransitionGroup>
      <div class="flex items-center gap-2">
        <label class="flex-1 rounded-2xl bg-surface px-4 py-2.5 ring-1 ring-border">
          <span class="block text-xs text-fg-muted">New plate size (kg)</span>
          <input v-model.number="newKg" type="number" step="0.25" min="0.25" inputmode="decimal" class="tabular w-full bg-transparent font-display text-lg font-semibold outline-none" />
        </label>
        <Button variant="secondary" size="icon" aria-label="Add plate size" @click="addSize"><Plus class="size-5" /></Button>
      </div>
      <p class="text-xs text-fg-muted">
        Pair loads: {{ loadOptions(draft, draft.dumbbells).map((o) => formatKg(o.kg)).join(' · ') }} kg
      </p>
    </div>
    <p v-if="error" class="pb-3 text-sm text-danger" role="alert">{{ error }}</p>
    <template #footer>
      <Button variant="secondary" class="flex-1" @click="open = false">Cancel</Button>
      <Button class="flex-1" :loading="saving" :disabled="!draft" @click="save">Save</Button>
    </template>
  </Sheet>
</template>
