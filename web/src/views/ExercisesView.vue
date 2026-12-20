<script setup lang="ts">
import UserMenu from '@/components/UserMenu.vue'
import { computed, ref } from 'vue'
import { motion } from 'motion-v'
import { ChevronRight, Plus, Search, SearchX } from 'lucide-vue-next'
import EmptyState from '@/components/ui/EmptyState.vue'
import Button from '@/components/ui/Button.vue'
import MuscleChips from '@/components/MuscleChips.vue'
import { useLibrary } from '@/stores/library'
import { groupLabel, MUSCLE_GROUPS, type MuscleGroup } from '@/lib/muscles'
import { filterExercises } from '@/lib/search'
import { list, t } from '@/lib/i18n'
import { shownName } from '@/lib/exercise-text'

const lib = useLibrary()
const query = ref('')
const group = ref<MuscleGroup | null>(null)
const results = computed(() =>
  filterExercises(lib.exercises, query.value, MUSCLE_GROUPS.find((g) => g.id === group.value)?.muscles),
)
/** Clears the search when there is one (the group stays), else the group. */
function clearFilters() {
  if (query.value.trim()) query.value = ''
  else group.value = null
}
const keysUsing = (id: string) => lib.usedIn(id).map((w) => w.key)
</script>

<template>
  <main class="mx-auto max-w-lg px-5 pt-6 pb-32">
    <header class="mb-5 flex items-center justify-between">
      <h1 class="font-display text-3xl font-bold tracking-tight">{{ t('nav.exercises') }}</h1>
      <div class="flex gap-2">
        <RouterLink to="/exercises/new" class="grid size-11 place-items-center rounded-2xl bg-surface ring-1 ring-border transition hover:ring-accent/50 active:scale-95" :aria-label="t('exercises.new')">
          <Plus class="size-5" />
        </RouterLink>
        <UserMenu />
      </div>
    </header>

    <label class="mb-3 flex items-center gap-2 rounded-2xl bg-surface px-4 ring-1 ring-border transition focus-within:bg-bg-elev focus-within:ring-2 focus-within:ring-accent">
      <Search class="size-4 text-fg-muted" />
      <input v-model="query" class="h-12 flex-1 bg-transparent outline-none" :placeholder="t('exercises.search')" :aria-label="t('exercises.searchLabel')" />
    </label>
    <div class="-mx-5 -mt-1 mb-4 flex gap-2 overflow-x-auto px-5 py-1 [scrollbar-width:none]" role="group" :aria-label="t('exercises.filter')">
      <button
        v-for="g in MUSCLE_GROUPS"
        :key="g.id"
        class="shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition active:scale-95"
        :class="group === g.id ? 'bg-gradient-accent text-white ring-transparent' : 'bg-surface text-fg-muted ring-border hover:text-fg'"
        :aria-pressed="group === g.id"
        @click="group = group === g.id ? null : g.id"
      >
        {{ groupLabel(g.id) }}
      </button>
    </div>

    <TransitionGroup tag="ul" class="relative space-y-2" move-class="transition-transform duration-300 ease-out"
      enter-active-class="motion-fade transition duration-200" enter-from-class="opacity-0"
      leave-active-class="motion-fade transition duration-150 absolute inset-x-0" leave-to-class="opacity-0">
      <li v-for="e in results" :key="e.id">
        <RouterLink :to="`/exercises/${e.id}`" class="group flex items-center gap-3 rounded-[22px] bg-bg-elev p-4 ring-1 ring-border transition hover:ring-accent/40 active:scale-[0.99]">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="truncate font-medium">{{ shownName(e) }}</span>
              <span v-if="e.status === 'draft'" class="rounded-full bg-accent/15 px-2 text-xs font-medium text-accent-ink">{{ t('status.draft') }}</span>
            </div>
            <MuscleChips :main="e.muscles.main" class="mt-1.5" />
          </div>
          <span class="flex gap-1" :aria-label="keysUsing(e.id).length ? t('exercises.usedIn', { keys: list(keysUsing(e.id)) }) : t('exercises.usedInNone')">
            <span v-for="k in keysUsing(e.id)" :key="k" class="grid size-6 place-items-center rounded-lg bg-surface font-display text-xs font-bold text-fg-muted ring-1 ring-border">{{ k }}</span>
          </span>
          <ChevronRight class="size-4 text-fg-muted transition group-hover:translate-x-0.5" />
        </RouterLink>
      </li>
    </TransitionGroup>
    <EmptyState v-if="!results.length" :icon="SearchX" :title="t('exercises.noMatch')" :body="query.trim() ? (group ? t('exercises.noMatchNamedIn', { query: query.trim(), group: groupLabel(group) }) : t('exercises.noMatchNamed', { query: query.trim() })) : group ? t('exercises.noneIn', { group: groupLabel(group) }) : t('exercises.none')">
      <Button variant="secondary" class="w-full" @click="clearFilters">{{ query.trim() ? t('exercises.clearSearch') : t('exercises.showAll') }}</Button>
    </EmptyState>
  </main>
</template>
