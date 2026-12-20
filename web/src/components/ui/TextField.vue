<script setup lang="ts">
import { useId } from 'vue'
defineProps<{ label: string; type?: string; autocomplete?: string; error?: string }>()
const model = defineModel<string>({ default: '' })
const id = useId()
</script>

<template>
  <div class="group relative">
    <input
      :id="id"
      v-model="model"
      :type="type ?? 'text'"
      :autocomplete="autocomplete"
      :aria-invalid="error ? true : undefined"
      :aria-describedby="error ? `${id}-error` : undefined"
      placeholder=" "
      class="peer h-14 w-full rounded-2xl bg-surface px-4 pt-5 text-base text-fg ring-1 ring-border outline-none transition-all duration-200 focus:bg-bg-elev focus:ring-2 focus:ring-accent"
      :class="error && 'ring-danger'"
    />
    <label
      :for="id"
      class="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-fg-muted transition-all duration-200 peer-focus:top-4 peer-focus:text-xs peer-focus:text-accent-ink peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-xs"
      >{{ label }}</label
    >
    <!-- tied to the field (aria-describedby): read with it when it's focused -->
    <p v-if="error" :id="`${id}-error`" class="mt-1.5 px-1 text-sm text-danger">{{ error }}</p>
  </div>
</template>
