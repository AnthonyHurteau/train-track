<script setup lang="ts">
import { useId } from 'vue'
defineProps<{ label: string; rows?: number; maxlength?: number }>()
const model = defineModel<string>({ default: '' })
const id = useId()
</script>

<template>
  <div>
    <label :for="id" class="mb-1.5 block px-1 text-sm font-medium text-fg-muted">{{ label }}</label>
    <textarea
      :id="id"
      v-model="model"
      :rows="rows ?? 3"
      :maxlength="maxlength"
      class="w-full resize-none rounded-2xl bg-surface px-4 py-3 text-base text-fg ring-1 ring-border outline-none transition focus:bg-bg-elev focus:ring-2 focus:ring-accent"
    />
  </div>
</template>
