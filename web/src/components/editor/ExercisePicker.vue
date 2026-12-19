<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Search } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import MuscleChips from '@/components/MuscleChips.vue'
import { useLibrary } from '@/stores/library'
import { filterExercises, similarExercises } from '@/lib/search'
import type { Exercise } from '@/lib/types'
import { t } from '@/lib/i18n'
import { shownName } from '@/lib/exercise-text'

const emit = defineEmits<{ pick: [Exercise] }>()
/** `like`: picking a replacement for it, so the ones working the same muscles come first, and not itself. */
const props = defineProps<{ title?: string; like?: Exercise }>()
const open = defineModel<boolean>('open', { default: false })
const lib = useLibrary()
const query = ref('')
watch(open, (o) => o && (query.value = ''))
const pool = computed(() => (props.like ? lib.exercises.filter((e) => e.id !== props.like!.id) : lib.exercises))
const similar = computed(() => (props.like && !query.value.trim() ? similarExercises(lib.exercises, props.like) : []))
const groups = computed(() =>
  [
    { label: t('picker.same'), items: similar.value },
    { label: similar.value.length ? t('picker.rest') : t('nav.exercises'), items: results.value },
  ].filter((g) => g.items.length),
)
const results = computed(() => {
  const all = filterExercises(pool.value, query.value)
  return similar.value.length ? all.filter((e) => !similar.value.includes(e)) : all
})
</script>

<template>
  <Sheet v-model:open="open" :title="title ?? t('edit.addExercise')">
    <label class="sticky top-0 z-10 mb-3 flex items-center gap-2 rounded-2xl bg-surface px-4 ring-1 ring-border focus-within:ring-2 focus-within:ring-accent">
      <Search class="size-4 text-fg-muted" />
      <input v-model="query" class="h-12 flex-1 bg-transparent outline-none" :placeholder="t('picker.search')" :aria-label="t('exercises.searchLabel')" />
    </label>
    <template v-for="group in groups" :key="group.label">
      <h3 v-if="groups.length > 1" class="px-3 pt-2 pb-1 text-xs font-medium tracking-wide text-fg-muted uppercase">{{ group.label }}</h3>
      <ul class="space-y-1 pb-2">
        <li v-for="e in group.items" :key="e.id">
          <button
            class="w-full rounded-2xl px-3 py-2.5 text-left transition hover:bg-surface active:scale-[0.99]"
            @click="emit('pick', e)"
          >
            <span class="block font-medium">{{ shownName(e) }}</span>
            <MuscleChips :main="e.muscles.main" class="mt-1" />
          </button>
        </li>
      </ul>
    </template>
    <p v-if="!similar.length && !results.length" class="py-8 text-center text-sm text-fg-muted">{{ t('picker.none') }}</p>
    <div class="pb-2" />
  </Sheet>
</template>
