<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Search } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import MuscleChips from '@/components/MuscleChips.vue'
import { useLibrary } from '@/stores/library'
import { filterExercises } from '@/lib/search'
import type { Exercise } from '@/lib/types'

const emit = defineEmits<{ pick: [Exercise] }>()
const open = defineModel<boolean>('open', { default: false })
const lib = useLibrary()
const query = ref('')
watch(open, (o) => o && (query.value = ''))
const results = computed(() => filterExercises(lib.exercises, query.value))
</script>

<template>
  <Sheet v-model:open="open" title="Add exercise">
    <label class="sticky top-0 z-10 mb-3 flex items-center gap-2 rounded-2xl bg-surface px-4 ring-1 ring-border focus-within:ring-2 focus-within:ring-accent">
      <Search class="size-4 text-fg-muted" />
      <input v-model="query" class="h-12 flex-1 bg-transparent outline-none" placeholder="Search name or muscle" aria-label="Search exercises" />
    </label>
    <ul class="space-y-1 pb-4">
      <li v-for="e in results" :key="e.id">
        <button
          class="w-full rounded-2xl px-3 py-2.5 text-left transition hover:bg-surface active:scale-[0.99]"
          @click="emit('pick', e)"
        >
          <span class="block font-medium">{{ e.name }}</span>
          <MuscleChips :main="e.muscles.main" class="mt-1" />
        </button>
      </li>
      <li v-if="!results.length" class="py-8 text-center text-sm text-fg-muted">No match.</li>
    </ul>
  </Sheet>
</template>
