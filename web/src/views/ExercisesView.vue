<script setup lang="ts">
import UserMenu from '@/components/UserMenu.vue'
import { computed, ref } from 'vue'
import { motion } from 'motion-v'
import { ChevronRight, Plus, Search, SearchX } from 'lucide-vue-next'
import EmptyState from '@/components/ui/EmptyState.vue'
import Button from '@/components/ui/Button.vue'
import MuscleChips from '@/components/MuscleChips.vue'
import { useLibrary } from '@/stores/library'
import { MUSCLE_GROUPS } from '@/lib/muscles'
import { filterExercises } from '@/lib/search'

const lib = useLibrary()
const query = ref('')
const group = ref<string | null>(null)
const results = computed(() =>
  filterExercises(lib.exercises, query.value, MUSCLE_GROUPS.find((g) => g.label === group.value)?.muscles),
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
      <h1 class="font-display text-3xl font-bold tracking-tight">Exercises</h1>
      <div class="flex gap-2">
        <RouterLink to="/exercises/new" class="grid size-11 place-items-center rounded-2xl bg-surface ring-1 ring-border transition hover:ring-accent/50 active:scale-95" aria-label="New exercise">
          <Plus class="size-5" />
        </RouterLink>
        <UserMenu />
      </div>
    </header>

    <label class="mb-3 flex items-center gap-2 rounded-2xl bg-surface px-4 ring-1 ring-border transition focus-within:bg-bg-elev focus-within:ring-2 focus-within:ring-accent">
      <Search class="size-4 text-fg-muted" />
      <input v-model="query" class="h-12 flex-1 bg-transparent outline-none" placeholder="Search" aria-label="Search exercises" />
    </label>
    <div class="-mx-5 -mt-1 mb-4 flex gap-2 overflow-x-auto px-5 py-1 [scrollbar-width:none]" role="group" aria-label="Filter by muscle group">
      <button
        v-for="g in MUSCLE_GROUPS"
        :key="g.label"
        class="shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition active:scale-95"
        :class="group === g.label ? 'bg-gradient-accent text-white ring-transparent' : 'bg-surface text-fg-muted ring-border hover:text-fg'"
        :aria-pressed="group === g.label"
        @click="group = group === g.label ? null : g.label"
      >
        {{ g.label }}
      </button>
    </div>

    <TransitionGroup tag="ul" class="relative space-y-2" move-class="transition-transform duration-300 ease-out"
      enter-active-class="transition duration-200" enter-from-class="opacity-0"
      leave-active-class="transition duration-150 absolute inset-x-0" leave-to-class="opacity-0">
      <li v-for="e in results" :key="e.id">
        <RouterLink :to="`/exercises/${e.id}`" class="group flex items-center gap-3 rounded-[22px] bg-bg-elev p-4 ring-1 ring-border transition hover:ring-accent/40 active:scale-[0.99]">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="truncate font-medium">{{ e.name }}</span>
              <span v-if="e.status === 'draft'" class="rounded-full bg-accent/15 px-2 text-xs font-medium text-accent-ink">Draft</span>
            </div>
            <MuscleChips :main="e.muscles.main" class="mt-1.5" />
          </div>
          <span class="flex gap-1" :aria-label="`Used in ${keysUsing(e.id).join(', ') || 'no workouts'}`">
            <span v-for="k in keysUsing(e.id)" :key="k" class="grid size-6 place-items-center rounded-lg bg-surface font-display text-xs font-bold text-fg-muted ring-1 ring-border">{{ k }}</span>
          </span>
          <ChevronRight class="size-4 text-fg-muted transition group-hover:translate-x-0.5" />
        </RouterLink>
      </li>
    </TransitionGroup>
    <EmptyState v-if="!results.length" :icon="SearchX" title="Nothing matches" :body="query.trim() ? `No exercise called “${query.trim()}”${group ? ` in ${group}` : ''}.` : group ? `No exercise in ${group} yet.` : 'No exercises yet.'">
      <Button variant="secondary" class="w-full" @click="clearFilters">{{ query.trim() ? 'Clear the search' : 'Show all' }}</Button>
    </EmptyState>
  </main>
</template>
