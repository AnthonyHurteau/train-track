<script setup lang="ts">
import { feel } from '@/lib/haptics'

/**
 * `disabled`: it can't be changed (busy saving, or not allowed: the hint says why). Kept focusable
 * (`aria-disabled`, not `disabled`): focus stays on it while it saves, and the reason can be reached.
 */
const props = defineProps<{ label: string; hint?: string; disabled?: boolean }>()
const model = defineModel<boolean>({ default: false })
function toggle() {
  if (props.disabled) return
  model.value = !model.value
  feel.select()
}
</script>

<template>
  <label class="flex items-center justify-between gap-4 rounded-2xl bg-surface px-4 py-3 ring-1 ring-border transition-opacity" :class="disabled ? 'cursor-default opacity-60' : 'cursor-pointer'">
    <span>
      <span class="block text-sm font-medium">{{ label }}</span>
      <span v-if="hint" class="block text-xs text-fg-muted">{{ hint }}</span>
    </span>
    <button
      type="button"
      role="switch"
      :aria-checked="model"
      :aria-disabled="disabled || undefined"
      class="relative h-7 w-12 shrink-0 rounded-full transition-colors duration-300"
      :class="model ? 'bg-gradient-accent' : 'bg-border'"
      @click="toggle"
    >
      <span
        class="absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform duration-300 ease-[var(--ease-spring)]"
        :class="model && 'translate-x-5'"
      />
    </button>
  </label>
</template>
