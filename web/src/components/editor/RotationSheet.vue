<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Button from '@/components/ui/Button.vue'
import KeyBadge from '@/components/KeyBadge.vue'
import { useLibrary } from '@/stores/library'
import { ApiError } from '@/lib/api'
import { keyOf } from '@/lib/workout-edit'

const open = defineModel<boolean>('open', { default: false })
const lib = useLibrary()

// Entries are objects so repeated workouts (A, B, C, B) keep distinct keys while moving.
const entries = ref<{ id: string }[]>([])
const pointer = ref(0)
const error = ref('')
const saving = ref(false)

watch(open, (o) => {
  if (!o) return
  entries.value = lib.rotation.order.map((id) => ({ id }))
  pointer.value = lib.rotation.pointer
  error.value = ''
})

const nextEntry = computed(() => entries.value[pointer.value])

function move(i: number, dir: -1 | 1) {
  const j = i + dir
  if (j < 0 || j >= entries.value.length) return
  const keep = nextEntry.value
  const [e] = entries.value.splice(i, 1)
  entries.value.splice(j, 0, e!)
  pointer.value = Math.max(0, entries.value.indexOf(keep!))
}
function remove(i: number) {
  const keep = nextEntry.value
  entries.value.splice(i, 1)
  const idx = keep ? entries.value.indexOf(keep) : -1
  pointer.value = idx >= 0 ? idx : Math.min(pointer.value, Math.max(0, entries.value.length - 1))
}
function add(id: string) {
  entries.value.push({ id })
}

async function save() {
  saving.value = true
  error.value = ''
  try {
    await lib.saveRotation({ order: entries.value.map((e) => e.id), pointer: pointer.value })
    open.value = false
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Could not save.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Sheet v-model:open="open" title="Rotation" description="Workouts repeat in this order. Tap one to make it next.">
    <TransitionGroup tag="ol" class="relative space-y-2" move-class="transition-transform duration-300 ease-[var(--ease-spring)]"
      enter-active-class="transition duration-300" enter-from-class="opacity-0 -translate-x-4"
      leave-active-class="transition duration-200 absolute inset-x-0" leave-to-class="opacity-0 translate-x-4">
      <li
        v-for="(e, i) in entries"
        :key="keyOf(e)"
        class="flex items-center gap-3 rounded-2xl p-2 pr-1 ring-1 transition-colors"
        :class="i === pointer ? 'bg-surface ring-accent/60' : 'ring-border'"
      >
        <button class="flex min-w-0 flex-1 items-center gap-3 text-left" :aria-pressed="i === pointer" @click="pointer = i">
          <KeyBadge :letter="lib.workoutById.get(e.id)?.key ?? '?'" size="sm" :muted="i !== pointer" />
          <span class="min-w-0">
            <span class="block truncate font-medium">{{ lib.workoutById.get(e.id)?.name }}</span>
            <span class="block text-xs" :class="i === pointer ? 'text-accent' : 'text-fg-muted'">
              {{ i === pointer ? 'Next up' : `Day ${i + 1}` }}
            </span>
          </span>
        </button>
        <button class="grid size-9 place-items-center rounded-xl text-fg-muted hover:text-fg disabled:opacity-30" :disabled="i === 0" aria-label="Move up" @click="move(i, -1)">
          <ArrowUp class="size-4" />
        </button>
        <button class="grid size-9 place-items-center rounded-xl text-fg-muted hover:text-fg disabled:opacity-30" :disabled="i === entries.length - 1" aria-label="Move down" @click="move(i, 1)">
          <ArrowDown class="size-4" />
        </button>
        <button class="grid size-9 place-items-center rounded-xl text-fg-muted hover:text-danger" aria-label="Remove" @click="remove(i)">
          <X class="size-4" />
        </button>
      </li>
    </TransitionGroup>

    <p class="mt-5 mb-2 text-sm font-medium text-fg-muted">Add</p>
    <div class="flex flex-wrap gap-2 pb-2">
      <button
        v-for="w in lib.workouts"
        :key="w.id"
        class="inline-flex items-center gap-2 rounded-full bg-surface py-1 pr-3 pl-1 text-sm ring-1 ring-border transition hover:ring-accent/50 active:scale-95 disabled:opacity-40"
        :disabled="entries.length >= 14"
        @click="add(w.id)"
      >
        <span class="grid size-7 place-items-center rounded-full bg-bg-elev font-display font-bold">{{ w.key }}</span>
        {{ w.name }}
        <Plus class="size-3.5 text-fg-muted" />
      </button>
    </div>
    <p v-if="error" class="mt-2 text-sm text-danger" role="alert">{{ error }}</p>

    <template #footer>
      <Button variant="secondary" class="flex-1" @click="open = false">Cancel</Button>
      <Button class="flex-1" :loading="saving" :disabled="entries.length === 0" @click="save">Save</Button>
    </template>
  </Sheet>
</template>
