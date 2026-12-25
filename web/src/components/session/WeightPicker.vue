<script setup lang="ts">
/**
 * Pick a dumbbell weight (always for one dumbbell): one you can build, or a fixed dumbbell you own. Shows the
 * plates to put on each side, on both bells when you load a pair, or the fixed bell; or no weight at all (first in
 * the strip, logged as 0 kg). `bells` is how many the
 * exercise uses (`dumbbellsUsed`): it picks the starting mode, so a one-bell exercise can take every plate.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Hexagon, PersonStanding, Settings2 } from 'lucide-vue-next'
import { usePreferredReducedMotion } from '@vueuse/core'
import Segmented from '@/components/ui/Segmented.vue'
import PlateStack from './PlateStack.vue'
import { radioKey, radioTab } from '@/lib/radio'
import { feel } from '@/lib/haptics'
import { NO_LOAD, formatKg, hasPair, loadOptions, nearestLoad, pairOptions, type Load } from '@/lib/plates'
import { t } from '@/lib/i18n'
import type { PlateInventory } from '@/lib/types'

const props = withDefaults(defineProps<{ inventory: PlateInventory; bells?: 1 | 2 }>(), { bells: 2 })
const weight = defineModel<number | undefined>('weight', { required: true })
const plates = defineModel<number[] | undefined>('plates', { required: true })
/** The weight is a fixed dumbbell (no plates). */
const fixed = defineModel<boolean | undefined>('fixed', { default: undefined })
defineEmits<{ editPlates: [] }>()

// a handle set to 0 kg is no weight: that choice is there already
const real = (opts: Load[]) => opts.filter((o) => o.kg > 0)
const pairOpts = computed(() => real(pairOptions(props.inventory)))
const pairable = computed(() => hasPair(props.inventory))
const pairCount = computed(() => (props.inventory.dumbbells > 1 ? props.inventory.dumbbells : 2))
const singleOpts = computed(() => real(loadOptions(props.inventory, 1)))
const has = (opts: Load[], kg?: number) => kg !== undefined && opts.some((o) => Math.abs(o.kg - kg) < 1e-6)

const mode = ref<'pair' | 'single'>(
  props.bells === 1 || (weight.value !== undefined && !has(pairOpts.value, weight.value) && has(singleOpts.value, weight.value)) ? 'single' : 'pair',
)
/** Bells being loaded (and drawn). */
const loading = computed<1 | 2>(() => (mode.value === 'pair' && pairable.value ? 2 : 1))
const options = computed(() => (loading.value === 2 ? pairOpts.value : singleOpts.value))
/** What the strip offers: no weight, then every weight. */
const choices = computed(() => [NO_LOAD, ...options.value])
const none = computed(() => weight.value === 0)

/** Chosen by hand (a tap, the arrows): a select tap if it's a change. */
function pick(o: Load) {
  if (selected.value?.kg !== o.kg) feel.select()
  choose(o)
}
function choose(o: Load) {
  weight.value = o.kg
  plates.value = [...o.platesPerSide]
  fixed.value = o.fixed ? true : undefined
}

// Keep the value buildable (new step, mode switch, inventory change).
watch(
  [options, weight],
  ([opts, kg], [was]) => {
    // no weight stays, whatever the dumbbells; only the user (or a hint) changes it
    if (kg === 0) {
      if (fixed.value || plates.value?.length) choose(NO_LOAD)
      return
    }
    // a weight set from outside (a hint) that only one bell can make: load one, don't change the weight
    if (opts === was && loading.value === 2 && !has(opts, kg) && has(singleOpts.value, kg)) return void (mode.value = 'single')
    const at = options.value.find((o) => weight.value !== undefined && Math.abs(o.kg - weight.value) < 1e-6)
    if (at) {
      // same weight, but a fixed bell now (or built again): take the option as listed
      if (!!at.fixed !== !!fixed.value) choose(at)
      return
    }
    const o = weight.value === undefined ? options.value[Math.min(1, options.value.length - 1)] : nearestLoad(options.value, weight.value)
    if (o) choose(o)
  },
  { immediate: true },
)

const strip = ref<HTMLElement>()
/**
 * Centres the chosen weight in the strip. Scrolls the strip only (never the page), from layout offsets, so
 * it is right even while the set slides in (a transform); the first moments after mounting jump there.
 */
let mountedAt = 0
const reducedMotion = usePreferredReducedMotion()
function center(smooth = true) {
  const s = strip.value
  const el = s?.querySelector<HTMLElement>('[aria-checked="true"]')
  if (!s || !el) return
  const left = el.offsetLeft - (s.clientWidth - el.offsetWidth) / 2
  const instant = !smooth || performance.now() - mountedAt < 500 || reducedMotion.value === 'reduce'
  s.scrollTo?.({ left, behavior: instant ? 'instant' : 'smooth' })
}
watch(weight, () => nextTick(() => center()))
onMounted(() => {
  mountedAt = performance.now()
  center(false)
})

const selected = computed(() => choices.value.find((o) => Math.abs(o.kg - (weight.value ?? -1)) < 1e-6))
const perSideLabel = computed(() => {
  if (none.value) return t('weight.noneHint')
  if (selected.value?.fixed) return loading.value === 2 ? t('weight.fixedPair') : t('weight.fixedOne')
  const p = selected.value?.platesPerSide ?? []
  if (!p.length) return t('weight.emptyHandle')
  const counts = new Map<number, number>()
  for (const kg of p) counts.set(kg, (counts.get(kg) ?? 0) + 1)
  return t(loading.value === 2 ? 'weight.perSideEach' : 'weight.perSide', { plates: [...counts].map(([kg, n]) => `${n} × ${formatKg(kg)} kg`).join(' + ') })
})
</script>

<template>
  <div class="rounded-2xl bg-surface pt-3 pb-3 ring-1 ring-border">
    <div class="mb-1 flex items-center justify-between px-4">
      <span class="text-sm font-medium text-fg-muted">{{ t('weight') }} <span v-if="!none" class="text-xs">({{ loading === 2 ? t('weight.each') : t('weight.one') }})</span></span>
      <button class="-mr-1 flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-fg-muted transition hover:text-fg" @click="$emit('editPlates')">
        <Settings2 class="size-3.5" /> {{ t('weight.plates') }}
      </button>
    </div>

    <div
      ref="strip"
      role="radiogroup"
      :aria-label="t('weight')"
      @keydown="radioKey($event, (i) => pick(choices[i]!), { preventScroll: true })"
      class="relative flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain scroll-smooth px-[calc(50%-2.25rem)] py-2 [scrollbar-width:none]"
    >
      <button
        v-for="(o, i) in choices"
        :key="o.kg"
        role="radio"
        :aria-checked="selected?.kg === o.kg"
        :tabindex="radioTab(i, selected ? choices.indexOf(selected) : -1)"
        :aria-label="o.kg ? `${formatKg(o.kg)} kg${o.fixed ? t('weight.fixedSuffix') : ''}` : t('weight.none')"
        class="tabular relative h-16 w-18 shrink-0 snap-center rounded-2xl font-display transition-all duration-300 ease-[var(--ease-spring)]"
        :class="selected?.kg === o.kg ? 'scale-105 bg-gradient-accent text-white shadow-glow' : 'bg-bg-elev text-fg-muted ring-1 ring-border hover:text-fg'"
        @click="pick(o)"
      >
        <template v-if="!o.kg">
          <PersonStanding class="mx-auto size-7" aria-hidden="true" />
          <span class="mt-0.5 block text-[10px] font-medium">{{ t('weight.noneShort') }}</span>
        </template>
        <span v-if="o.kg" class="text-2xl font-bold">{{ formatKg(o.kg) }}</span>
        <span v-if="o.kg" class="-mt-0.5 flex items-center justify-center gap-0.5 text-[10px] font-medium">
          <Hexagon v-if="o.fixed" class="size-2.5" aria-hidden="true" />kg
        </span>
      </button>
    </div>

    <!-- no weight: the dumbbells, and the pair switch, fold away -->
    <div class="grid transition-[grid-template-rows,opacity] duration-300 motion-reduce:transition-none" :class="none ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr]'" :inert="none || undefined">
      <div class="min-h-0 overflow-hidden">
        <PlateStack :plates="selected?.platesPerSide ?? []" :fixed-kg="selected?.fixed ? selected.kg : undefined" :count="loading" />
      </div>
    </div>
    <p class="text-center text-xs text-fg-muted">{{ perSideLabel }}</p>

    <div v-if="pairable" class="grid transition-[grid-template-rows,opacity] duration-300 motion-reduce:transition-none" :class="none ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr]'" :inert="none || undefined">
      <div class="min-h-0 overflow-hidden">
        <div class="mx-4 pt-3 pb-px">
          <Segmented
            v-model="mode"
            :label="t('weight.dumbbells')"
            :options="[{ value: 'pair', label: t('weight.pair', { n: pairCount }) }, { value: 'single', label: t('weight.oneDumbbell') }]"
          />
        </div>
      </div>
    </div>
  </div>
</template>
