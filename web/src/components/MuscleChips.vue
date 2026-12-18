<script setup lang="ts">
import { muscleLabel } from '@/lib/muscles'
import { t } from '@/lib/i18n'
import type { Muscle } from '@/lib/types'
defineProps<{ main: Muscle[]; helps?: Muscle[]; size?: 'sm' | 'md' }>()
</script>

<template>
  <ul class="flex flex-wrap gap-1.5" :aria-label="t('muscles')">
    <li
      v-for="m in main"
      :key="m"
      class="rounded-full bg-accent/15 font-medium text-accent-ink"
      :class="size === 'md' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs'"
    >
      {{ muscleLabel(m) }}
    </li>
    <li
      v-for="m in helps ?? []"
      :key="m"
      class="rounded-full bg-surface text-fg-muted ring-1 ring-border"
      :class="size === 'md' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs'"
    >
      {{ muscleLabel(m) }}
    </li>
  </ul>
</template>
