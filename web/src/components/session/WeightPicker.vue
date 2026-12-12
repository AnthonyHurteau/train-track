<script setup lang="ts">
/**
 * Pick a buildable dumbbell weight (always for one dumbbell); shows the plates to put on each side, on
 * both bells when you load a pair. `bells` is how many the exercise uses (`dumbbellsUsed`): it picks the
 * starting mode, so a one-bell exercise can take every plate.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Settings2 } from 'lucide-vue-next'
import Segmented from '@/components/ui/Segmented.vue'
import PlateStack from './PlateStack.vue'
import { formatKg, loadOptions, nearestLoad, type Load } from '@/lib/plates'
import type { PlateInventory } from '@/lib/types'

const props = withDefaults(defineProps<{ inventory: PlateInventory; bells?: 1 | 2 }>(), { bells: 2 })
const weight = defineModel<number | undefined>('weight', { required: true })
const plates = defineModel<number[] | undefined>('plates', { required: true })
defineEmits<{ editPlates: [] }>()

const pairOpts = computed(() => loadOptions(props.inventory, props.inventory.dumbbells))
const singleOpts = computed(() => loadOptions(props.inventory, 1))
const has = (opts: Load[], kg?: number) => kg !== undefined && opts.some((o) => Math.abs(o.kg - kg) < 1e-6)

const mode = ref<'pair' | 'single'>(
  props.bells === 1 || (weight.value !== undefined && !has(pairOpts.value, weight.value) && has(singleOpts.value, weight.value)) ? 'single' : 'pair',
)
/** Bells being loaded (and drawn). */
const loading = computed<1 | 2>(() => (mode.value === 'pair' && props.inventory.dumbbells > 1 ? 2 : 1))
const options = computed(() => (mode.value === 'pair' || props.inventory.dumbbells < 2 ? pairOpts.value : singleOpts.value))

function choose(o: Load) {
  weight.value = o.kg
  plates.value = [...o.platesPerSide]
}

// Keep the value buildable (new step, mode switch, inventory change).
watch(
  [options, weight],
  () => {
    if (has(options.value, weight.value)) return
    const o = weight.value === undefined ? options.value[Math.min(1, options.value.length - 1)] : nearestLoad(options.value, weight.value)
    if (o) choose(o)
  },
  { immediate: true },
)

const strip = ref<HTMLElement>()
function center(smooth = true) {
  const el = strip.value?.querySelector<HTMLElement>('[aria-checked="true"]')
  el?.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: smooth ? 'smooth' : 'auto' })
}
watch(weight, () => nextTick(() => center()))
onMounted(() => center(false))

const selected = computed(() => options.value.find((o) => Math.abs(o.kg - (weight.value ?? -1)) < 1e-6))
const perSideLabel = computed(() => {
  const p = selected.value?.platesPerSide ?? []
  if (!p.length) return 'Empty handle'
  const counts = new Map<number, number>()
  for (const kg of p) counts.set(kg, (counts.get(kg) ?? 0) + 1)
  return [...counts].map(([kg, n]) => `${n} × ${formatKg(kg)} kg`).join(' + ') + (loading.value === 2 ? ' per side, on each bell' : ' per side')
})
</script>

<template>
  <div class="rounded-2xl bg-surface pt-3 pb-3 ring-1 ring-border">
    <div class="mb-1 flex items-center justify-between px-4">
      <span class="text-sm font-medium text-fg-muted">Weight <span class="text-xs">({{ loading === 2 ? 'each dumbbell' : 'one dumbbell' }})</span></span>
      <button class="-mr-1 flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-fg-muted transition hover:text-fg" @click="$emit('editPlates')">
        <Settings2 class="size-3.5" /> Plates
      </button>
    </div>

    <div
      ref="strip"
      role="radiogroup"
      aria-label="Weight"
      class="flex snap-x snap-mandatory gap-2 overflow-x-auto scroll-smooth px-[calc(50%-2.25rem)] py-2 [scrollbar-width:none]"
    >
      <button
        v-for="o in options"
        :key="o.kg"
        role="radio"
        :aria-checked="selected?.kg === o.kg"
        :aria-label="`${formatKg(o.kg)} kg`"
        class="tabular relative h-16 w-18 shrink-0 snap-center rounded-2xl font-display transition-all duration-300 ease-[var(--ease-spring)]"
        :class="selected?.kg === o.kg ? 'scale-105 bg-gradient-accent text-white shadow-glow' : 'bg-bg-elev text-fg-muted ring-1 ring-border hover:text-fg'"
        @click="choose(o)"
      >
        <span class="text-2xl font-bold">{{ formatKg(o.kg) }}</span>
        <span class="block text-[10px] font-medium opacity-80 -mt-0.5">kg</span>
      </button>
    </div>

    <PlateStack :plates="selected?.platesPerSide ?? []" :count="loading" />
    <p class="text-center text-xs text-fg-muted">{{ perSideLabel }}</p>

    <div v-if="inventory.dumbbells > 1" class="mx-4 mt-3">
      <Segmented
        v-model="mode"
        label="Dumbbells"
        :options="[{ value: 'pair', label: `Pair (${inventory.dumbbells})` }, { value: 'single', label: 'One dumbbell' }]"
      />
    </div>
  </div>
</template>
