<script setup lang="ts">
/** Bottom sheet (mobile) / centered card (wide screens) on top of reka-ui Dialog. */
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { X } from 'lucide-vue-next'

defineProps<{ title: string; description?: string }>()
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <Transition
        enter-active-class="transition duration-300 ease-out"
        enter-from-class="opacity-0"
        leave-active-class="transition duration-200 ease-in"
        leave-to-class="opacity-0"
      >
        <DialogOverlay v-if="open" class="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
      </Transition>
      <Transition
        enter-active-class="transition duration-[420ms] ease-[var(--ease-spring)]"
        enter-from-class="translate-y-full sm:translate-y-8 sm:opacity-0"
        leave-active-class="transition duration-200 ease-in"
        leave-to-class="translate-y-full sm:translate-y-8 sm:opacity-0"
      >
        <DialogContent
          v-if="open"
          class="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-[28px] bg-bg-elev shadow-2xl ring-1 ring-border outline-none sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-[28px]"
        >
          <div class="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-border sm:hidden" aria-hidden="true" />
          <header class="flex items-start justify-between gap-4 px-6 pt-4 pb-2">
            <div>
              <DialogTitle class="font-display text-xl font-semibold tracking-tight">{{ title }}</DialogTitle>
              <DialogDescription v-if="description" class="mt-0.5 text-sm text-fg-muted">{{ description }}</DialogDescription>
            </div>
            <button
              class="-mr-2 grid size-10 shrink-0 place-items-center rounded-full text-fg-muted transition hover:bg-surface hover:text-fg"
              aria-label="Close"
              @click="open = false"
            >
              <X class="size-5" />
            </button>
          </header>
          <!-- pt-1: room for the first field's ring (and focus ring), which the scroll box would clip -->
          <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-1 pb-safe">
            <slot />
          </div>
          <footer v-if="$slots.footer" class="flex gap-3 border-t border-border px-6 pt-3 pb-safe">
            <slot name="footer" />
          </footer>
        </DialogContent>
      </Transition>
    </DialogPortal>
  </DialogRoot>
</template>
