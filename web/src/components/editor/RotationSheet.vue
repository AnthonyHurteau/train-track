<script setup lang="ts">
/** Edits one rotation (or makes a new one): name, order, which workout is next, active or not. */
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-vue-next'
import Sheet from '@/components/ui/Sheet.vue'
import Button from '@/components/ui/Button.vue'
import Switch from '@/components/ui/Switch.vue'
import TextField from '@/components/ui/TextField.vue'
import KeyBadge from '@/components/KeyBadge.vue'
import { useLibrary } from '@/stores/library'
import { workoutName } from '@/lib/workout-text'
import { errorText } from '@/lib/api'
import { t } from '@/lib/i18n'
import { keyOf } from '@/lib/workout-edit'
import { keepFocus } from '@/lib/utils'
import { cleanName, MAX_ROTATION_LENGTH, newRotationId, newRotationName } from '@/lib/rotations'

const open = defineModel<boolean>('open', { default: false })
/** The rotation to edit; null for a new one. */
const props = defineProps<{ rotationId: string | null }>()
const lib = useLibrary()

// Entries are objects so repeated workouts (A, B, C, B) keep distinct keys while moving.
const entries = ref<{ id: string }[]>([])
const pointer = ref(0)
const name = ref('')
const makeActive = ref(false)
const error = ref('')
const saving = ref(false)

const editing = computed(() => lib.rotations.rotations.find((r) => r.id === props.rotationId))
const isActive = computed(() => !!editing.value && editing.value.id === lib.rotations.active)
/** The first rotation of all is active whatever the switch says. */
const first = computed(() => !lib.rotations.rotations.some((r) => r.id !== props.rotationId))

watch(open, (o) => {
  if (!o) return
  const r = editing.value
  entries.value = (r?.order ?? []).map((id) => ({ id }))
  pointer.value = r?.pointer ?? 0
  opened = r ? { order: [...r.order], pointer: r.pointer } : null
  name.value = r?.name ?? newRotationName(lib.rotations)
  makeActive.value = false
  confirming.value = false
  error.value = ''
})

/** The rotation as this sheet opened it: its pointer is sent only if the user moved it (or the order). */
let opened: { order: string[]; pointer: number } | null = null

const nextEntry = computed(() => entries.value[pointer.value])
/** For the row's buttons: "Move Push up" (the day too when the workout is in the rotation twice). */
function entryName(e: { id: string }) {
  const name = workoutName(lib.workoutById.get(e.id)) ?? '?'
  const i = entries.value.indexOf(e)
  return entries.value.filter((x) => x.id === e.id).length > 1 ? `${name} (${t('home.day', { n: i + 1 })})` : name
}
const list = ref<{ $el: HTMLElement }>()

function move(i: number, dir: -1 | 1) {
  const j = i + dir
  if (j < 0 || j >= entries.value.length) return
  const keep = nextEntry.value
  keepFocus(() => {
    const [e] = entries.value.splice(i, 1)
    entries.value.splice(j, 0, e!)
  })
  pointer.value = Math.max(0, entries.value.indexOf(keep!))
}
function remove(i: number) {
  const keep = nextEntry.value
  entries.value.splice(i, 1)
  const idx = keep ? entries.value.indexOf(keep) : -1
  pointer.value = idx >= 0 ? idx : Math.min(pointer.value, Math.max(0, entries.value.length - 1))
  // focus stays in the sheet: on the next row's remove button (else the one before, else the name)
  const to = entries.value[i] ?? entries.value[i - 1]
  void nextTick(() => {
    const next = to && list.value?.$el.querySelector<HTMLElement>(`[data-entry="${keyOf(to)}"] [data-remove]`)
    ;(next || nameField.value?.$el.querySelector('input'))?.focus()
  })
}
const nameField = ref<{ $el: HTMLElement }>()
function add(id: string) {
  entries.value.push({ id })
}

async function run(call: () => Promise<void>) {
  saving.value = true
  error.value = ''
  try {
    await call()
    open.value = false
  } catch (e) {
    error.value = errorText(e, t('error.save'))
  } finally {
    saving.value = false
  }
}

const cleanedName = computed(() => cleanName(name.value))
function save() {
  const id = editing.value?.id ?? newRotationId(lib.rotations)
  const order = entries.value.map((e) => e.id)
  // left out when untouched: a session saved meanwhile (another device) may have moved it on, and stays
  const untouched = opened && opened.pointer === pointer.value && opened.order.join() === order.join()
  const r = { id, name: cleanedName.value, order, ...(untouched ? {} : { pointer: pointer.value }) }
  return run(() => lib.saveRotation(r, makeActive.value))
}
/** Delete asks first, in place. */
const confirming = ref(false)
function del() {
  if (!editing.value) return
  const id = editing.value.id
  return run(() => lib.deleteRotation(id))
}
</script>

<template>
  <Sheet v-model:open="open" :title="editing ? t('home.rotation') : t('rotation.new')" :description="t('rotation.body')">
    <div class="mb-4 space-y-3">
      <TextField ref="nameField" v-model="name" :label="t('rotation.name')" :error="name && !cleanedName ? t('rotation.nameLong') : undefined" />
      <p v-if="isActive" class="px-1 text-sm text-fg-muted">{{ t('rotation.isActive') }}</p>
      <Switch v-else-if="!first" v-model="makeActive" :label="t('rotation.makeActive')" :hint="t('rotation.makeActiveHint')" />
    </div>
    <TransitionGroup ref="list" tag="ol" class="relative space-y-2" move-class="motion-safe:transition-transform duration-300 ease-[var(--ease-spring)]"
      enter-active-class="motion-fade transition duration-300" enter-from-class="opacity-0 motion-safe:-translate-x-4"
      leave-active-class="motion-fade transition duration-200 absolute inset-x-0" leave-to-class="opacity-0 motion-safe:translate-x-4">
      <li
        v-for="(e, i) in entries"
        :key="keyOf(e)"
        :data-entry="keyOf(e)"
        class="flex items-center gap-3 rounded-2xl p-2 pr-1 ring-1 transition-colors"
        :class="i === pointer ? 'bg-surface ring-accent/60' : 'ring-border'"
      >
        <button class="flex min-w-0 flex-1 items-center gap-3 text-left" :aria-pressed="i === pointer" @click="pointer = i">
          <KeyBadge :letter="lib.workoutById.get(e.id)?.key ?? '?'" size="sm" :muted="i !== pointer" />
          <span class="min-w-0">
            <span class="block truncate font-medium">{{ workoutName(lib.workoutById.get(e.id)) }}</span>
            <span class="block text-xs" :class="i === pointer ? 'text-accent-ink' : 'text-fg-muted'">
              {{ i === pointer ? t('home.nextUp') : t('home.day', { n: i + 1 }) }}
            </span>
          </span>
        </button>
        <button class="grid size-9 place-items-center rounded-xl text-fg-muted hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted" :aria-disabled="i === 0 || undefined" :aria-label="t('edit.up', { name: entryName(e) })" @click="move(i, -1)">
          <ArrowUp class="size-4" />
        </button>
        <button class="grid size-9 place-items-center rounded-xl text-fg-muted hover:text-fg aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:text-fg-muted" :aria-disabled="i === entries.length - 1 || undefined" :aria-label="t('edit.down', { name: entryName(e) })" @click="move(i, 1)">
          <ArrowDown class="size-4" />
        </button>
        <button class="grid size-9 place-items-center rounded-xl text-fg-muted hover:text-danger" :aria-label="t('edit.remove', { name: entryName(e) })" data-remove @click="remove(i)">
          <X class="size-4" />
        </button>
      </li>
    </TransitionGroup>

    <p class="mt-5 mb-2 text-sm font-medium text-fg-muted">{{ t('action.add') }}</p>
    <div class="flex flex-wrap gap-2 pb-2">
      <button
        v-for="w in lib.workouts"
        :key="w.id"
        class="inline-flex items-center gap-2 rounded-full bg-surface py-1 pr-3 pl-1 text-sm ring-1 ring-border transition hover:ring-accent/50 active:scale-95 disabled:opacity-40"
        :disabled="entries.length >= MAX_ROTATION_LENGTH"
        @click="add(w.id)"
      >
        <span class="grid size-7 place-items-center rounded-full bg-bg-elev font-display font-bold">{{ w.key }}</span>
        {{ workoutName(w) }}
        <Plus class="size-3.5 text-fg-muted" />
      </button>
    </div>
    <template v-if="editing && !first">
      <div v-if="confirming" class="mt-4 rounded-2xl bg-danger/10 p-4 ring-1 ring-danger/30">
        <p class="flex gap-3 text-sm">
          <Trash2 class="mt-0.5 size-5 shrink-0 text-danger" />
          <span>{{ t('rotation.confirmDelete', { name: editing.name }) }}</span>
        </p>
        <div class="mt-3 grid grid-cols-2 gap-3">
          <Button variant="secondary" @click="confirming = false">{{ t('action.keep') }}</Button>
          <Button class="bg-none! bg-danger! text-bg! shadow-none!" :loading="saving" @click="del">{{ t('action.delete') }}</Button>
        </div>
      </div>
      <Button v-else variant="ghost" class="mt-4 w-full text-danger" :disabled="saving" @click="confirming = true">
        <Trash2 class="size-4" /> {{ t('rotation.delete') }}
      </Button>
    </template>
    <p v-if="error" class="mt-2 text-sm text-danger" role="alert">{{ error }}</p>

    <template #footer>
      <Button variant="secondary" class="flex-1" @click="open = false">{{ t('action.cancel') }}</Button>
      <Button class="flex-1" :loading="saving" :disabled="entries.length === 0 || !cleanedName" @click="save">{{ t('action.save') }}</Button>
    </template>
  </Sheet>
</template>
