<script setup lang="ts">
/** Edit the equipment: the modular handle, collars and plates of each size, and fixed dumbbells. */
import { ref, toRaw, watch } from 'vue'
import { Plus, Trash2 } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Stepper from '@/components/ui/Stepper.vue'
import Button from '@/components/ui/Button.vue'
import { formatKg, pairOptions } from '@/lib/plates'
import { useTraining } from '@/stores/training'
import { errorText, isStale } from '@/lib/api'
import type { PlateInventory } from '@/lib/types'
import { t } from '@/lib/i18n'

const open = defineModel<boolean>('open', { default: false })
const training = useTraining()
const draft = ref<PlateInventory | null>(null)
const newKg = ref(2.5)
const newFixedKg = ref(10)
const error = ref('')
const saving = ref(false)

watch(open, async (o) => {
  if (!o) return
  error.value = ''
  try {
    await training.loadInventory()
    // toRaw: structuredClone throws on the store's reactive proxy
    const inv = structuredClone(toRaw(training.inventory!))
    draft.value = { ...inv, fixed: inv.fixed ?? [] }
  } catch {
    error.value = t('gear.loadFailed')
  }
})

function addSize() {
  const kg = Math.round(newKg.value * 100) / 100
  if (!draft.value || kg <= 0 || draft.value.plates.some((p) => p.kg === kg)) return
  draft.value.plates = [...draft.value.plates, { kg, count: 4 }].sort((a, b) => b.kg - a.kg)
}

function addFixed() {
  const kg = Math.round(newFixedKg.value * 100) / 100
  const fixed = draft.value?.fixed
  if (!draft.value || !fixed || kg <= 0 || fixed.some((f) => f.kg === kg)) return
  draft.value.fixed = [...fixed, { kg, count: 2 }].sort((a, b) => a.kg - b.kg)
}

/** A number field left empty reads as '' (v-model.number): saved as 0, not as text the API refuses. */
const kgOf = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

async function save() {
  if (!draft.value) return
  saving.value = true
  error.value = ''
  try {
    await training.saveInventory({
      ...draft.value,
      handleKg: kgOf(draft.value.handleKg),
      collarsKg: kgOf(draft.value.collarsKg),
      plates: draft.value.plates.filter((p) => p.count > 0),
      fixed: (draft.value.fixed ?? []).filter((f) => f.count > 0),
    })
    open.value = false
  } catch (e) {
    // changed elsewhere: reloaded; saving again keeps this draft over it
    if (isStale(e) && draft.value) draft.value.updatedAt = training.inventory?.updatedAt
    error.value = errorText(e, t('error.save'))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Sheet v-model:open="open" :title="t('gear')" :description="t('gear.body')">
    <div v-if="draft" class="space-y-3 pb-4">
      <div class="grid grid-cols-2 gap-3">
        <label class="rounded-2xl bg-surface px-4 py-2.5 ring-1 ring-border">
          <span class="block text-xs text-fg-muted">{{ t('gear.handleKg') }}</span>
          <input v-model.number="draft.handleKg" type="number" step="0.1" min="0" inputmode="decimal" class="tabular w-full bg-transparent font-display text-lg font-semibold outline-none" />
        </label>
        <label class="rounded-2xl bg-surface px-4 py-2.5 ring-1 ring-border">
          <span class="block text-xs text-fg-muted">{{ t('gear.collarsKg') }}</span>
          <input v-model.number="draft.collarsKg" type="number" step="0.1" min="0" inputmode="decimal" class="tabular w-full bg-transparent font-display text-lg font-semibold outline-none" />
        </label>
      </div>
      <Stepper v-model="draft.dumbbells" :label="t('weight.dumbbells')" :min="1" :max="4" />

      <h3 class="pt-2 text-xs font-medium tracking-wide text-fg-muted uppercase">{{ t('weight.plates') }}</h3>
      <TransitionGroup tag="div" class="space-y-2" enter-active-class="motion-fade transition duration-300" enter-from-class="opacity-0 motion-safe:-translate-y-2" leave-active-class="motion-fade transition duration-150" leave-to-class="opacity-0">
        <div v-for="p in draft.plates" :key="p.kg" class="flex items-center gap-2">
          <Stepper v-model="p.count" :label="`${formatKg(p.kg)} kg`" :max="100" class="flex-1" />
          <button class="grid size-11 place-items-center rounded-2xl text-fg-muted transition hover:text-danger" :aria-label="t('gear.removePlates', { kg: formatKg(p.kg) })" @click="draft.plates = draft.plates.filter((x) => x !== p)">
            <Trash2 class="size-4" />
          </button>
        </div>
      </TransitionGroup>
      <div class="flex items-center gap-2">
        <label class="flex-1 rounded-2xl bg-surface px-4 py-2.5 ring-1 ring-border">
          <span class="block text-xs text-fg-muted">{{ t('gear.newPlate') }}</span>
          <input v-model.number="newKg" type="number" step="0.25" min="0.25" inputmode="decimal" class="tabular w-full bg-transparent font-display text-lg font-semibold outline-none" />
        </label>
        <Button variant="secondary" size="icon" :aria-label="t('gear.addPlate')" @click="addSize"><Plus class="size-5" /></Button>
      </div>

      <h3 class="pt-4 text-xs font-medium tracking-wide text-fg-muted uppercase">{{ t('gear.fixedTitle') }}</h3>
      <p v-if="!draft.fixed?.length" class="text-sm text-fg-muted">{{ t('gear.fixedHint') }}</p>
      <TransitionGroup tag="div" class="space-y-2" enter-active-class="motion-fade transition duration-300" enter-from-class="opacity-0 motion-safe:-translate-y-2" leave-active-class="motion-fade transition duration-150" leave-to-class="opacity-0">
        <div v-for="f in draft.fixed" :key="f.kg" class="flex items-center gap-2">
          <Stepper v-model="f.count" :label="`${formatKg(f.kg)} kg`" :max="10" class="flex-1" />
          <button class="grid size-11 place-items-center rounded-2xl text-fg-muted transition hover:text-danger" :aria-label="t('gear.removeFixed', { kg: formatKg(f.kg) })" @click="draft.fixed = draft.fixed!.filter((x) => x !== f)">
            <Trash2 class="size-4" />
          </button>
        </div>
      </TransitionGroup>
      <div class="flex items-center gap-2">
        <label class="flex-1 rounded-2xl bg-surface px-4 py-2.5 ring-1 ring-border">
          <span class="block text-xs text-fg-muted">{{ t('gear.newFixed') }}</span>
          <input v-model.number="newFixedKg" type="number" step="0.5" min="0.5" inputmode="decimal" class="tabular w-full bg-transparent font-display text-lg font-semibold outline-none" />
        </label>
        <Button variant="secondary" size="icon" :aria-label="t('gear.addFixed')" @click="addFixed"><Plus class="size-5" /></Button>
      </div>

      <p class="pt-2 text-xs text-fg-muted">
        {{ pairOptions(draft).length ? t('gear.pairs', { kg: pairOptions(draft).map((o) => formatKg(o.kg)).join(' · ') }) : t('gear.pairsNone') }}
      </p>
    </div>
    <p v-if="error" class="pb-3 text-sm text-danger" role="alert">{{ error }}</p>
    <template #footer>
      <Button variant="secondary" class="flex-1" @click="open = false">{{ t('action.cancel') }}</Button>
      <Button class="flex-1" :loading="saving" :disabled="!draft" @click="save">{{ t('action.save') }}</Button>
    </template>
  </Sheet>
</template>
