<script setup lang="ts" generic="T extends string">
/** Segmented control with a sliding thumb. */
import { computed, type Component } from 'vue'
import { feel } from '@/lib/haptics'
import { radioKey, radioTab } from '@/lib/radio'

const props = defineProps<{ options: { value: T; label: string; icon?: Component; lang?: string }[]; label: string }>()
const model = defineModel<T>({ required: true })
const checked = computed(() => props.options.findIndex((o) => o.value === model.value))
const index = computed(() => Math.max(0, checked.value))
function choose(i: number) {
  const o = props.options[i]
  if (o && o.value !== model.value) ((model.value = o.value), feel.select())
}
</script>

<template>
  <div role="radiogroup" :aria-label="label" class="relative flex rounded-2xl bg-surface p-1 ring-1 ring-border" @keydown="radioKey($event, choose)">
    <div
      class="absolute inset-y-1 rounded-xl bg-bg-elev shadow-sm ring-1 ring-border transition-transform duration-300 ease-[var(--ease-spring)]"
      :style="{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }"
      aria-hidden="true"
    />
    <button
      v-for="(o, i) in options"
      :key="o.value"
      :lang="o.lang"
      type="button"
      role="radio"
      :aria-checked="o.value === model"
      :tabindex="radioTab(i, checked)"
      class="relative z-10 inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-medium transition-colors"
      :class="o.value === model ? 'text-fg' : 'text-fg-muted hover:text-fg'"
      @click="choose(i)"
    >
      <component :is="o.icon" v-if="o.icon" class="size-4" aria-hidden="true" />
      {{ o.label }}
    </button>
  </div>
</template>
