<script setup lang="ts">
import { feel } from '@/lib/haptics'

defineProps<{ label: string; hint?: string }>()
const model = defineModel<boolean>({ default: false })
</script>

<template>
  <label class="flex cursor-pointer items-center justify-between gap-4 rounded-2xl bg-surface px-4 py-3 ring-1 ring-border">
    <span>
      <span class="block text-sm font-medium">{{ label }}</span>
      <span v-if="hint" class="block text-xs text-fg-muted">{{ hint }}</span>
    </span>
    <button
      type="button"
      role="switch"
      :aria-checked="model"
      class="relative h-7 w-12 shrink-0 rounded-full transition-colors duration-300"
      :class="model ? 'bg-gradient-accent' : 'bg-border'"
      @click="(model = !model), feel.select()"
    >
      <span
        class="absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform duration-300 ease-[var(--ease-spring)]"
        :class="model && 'translate-x-5'"
      />
    </button>
  </label>
</template>
