<script setup lang="ts">
/**
 * Bottom sheet (mobile) / centered card (wide screens) on top of reka-ui Dialog. On a phone it drags down
 * by its top (the grabber and title): it follows the finger, the page behind clears as it goes, a tap says
 * when letting go would close it, and it closes on a far or quick enough pull (else it springs back).
 */
import { onBeforeUnmount, ref, watch } from 'vue'
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { X } from 'lucide-vue-next'
import { feel } from '@/lib/haptics'
import { t } from '@/lib/i18n'

defineProps<{ title: string; description?: string }>()
const open = defineModel<boolean>('open', { default: false })

/** Pulled this far down (px), or flicked, it closes; a press moves this far before it counts as a drag. */
const CLOSE_PX = 110
const FLICK = 0.6 // px/ms
const SLOP = 4
/**
 * The drag is set on the elements themselves, not through renders: a close by drag slides the sheet out
 * first and only then closes (a render that removes it would never apply a last style).
 */
const content = ref<{ $el: HTMLElement }>()
const overlay = ref<{ $el: HTMLElement }>()
const phase = ref<'idle' | 'press' | 'drag' | 'back' | 'close'>('idle')
let dragY = 0
let startY = 0
let lastY = 0
let lastT = 0
let speed = 0
let past = false
let timer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(timer))

function styles(sheet: Partial<CSSStyleDeclaration>, back: Partial<CSSStyleDeclaration>) {
  const a = content.value?.$el
  const b = overlay.value?.$el
  if (a instanceof HTMLElement) Object.assign(a.style, sheet)
  if (b instanceof HTMLElement) Object.assign(b.style, back)
}
// closed another way mid-drag (Escape, a tap outside): hand the sheet back to its leave transition
watch(open, (o) => {
  clearTimeout(timer)
  if (!o && phase.value !== 'close') styles({ transition: '' }, { opacity: '', transition: '' })
  phase.value = 'idle'
})

function down(e: PointerEvent) {
  // phones only (the centred card doesn't drag), not from the close button
  if (e.button !== 0 || matchMedia('(min-width: 640px)').matches || (e.target as HTMLElement).closest('button')) return
  if (phase.value === 'close') return
  clearTimeout(timer)
  phase.value = 'press'
  startY = lastY = e.clientY
  lastT = e.timeStamp
  speed = 0
  past = false
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
}
function move(e: PointerEvent) {
  if (phase.value !== 'press' && phase.value !== 'drag') return
  const dy = e.clientY - startY
  // a tap (or a press during the opening slide) doesn't take the sheet over
  if (phase.value === 'press' && Math.abs(dy) < SLOP) return
  phase.value = 'drag'
  // down follows the finger; up gives a little, then holds
  dragY = dy > 0 ? dy : -Math.min(24, -dy / 4)
  const dt = e.timeStamp - lastT
  if (dt > 0) speed = (e.clientY - lastY) / dt
  lastY = e.clientY
  lastT = e.timeStamp
  styles({ transform: `translateY(${dragY}px)`, transition: 'none' }, { opacity: String(Math.max(0.3, 1 - Math.max(0, dragY) / 400)), transition: 'none' })
  if (dragY > CLOSE_PX !== past) {
    past = !past
    if (past) feel.cross()
  }
}
function up() {
  if (phase.value === 'press') return void (phase.value = 'idle')
  if (phase.value !== 'drag') return
  if (dragY > CLOSE_PX || (speed > FLICK && dragY > 24)) {
    phase.value = 'close'
    styles({ transform: 'translateY(100%)', transition: 'transform 0.22s cubic-bezier(0.4, 0, 1, 1)' }, { opacity: '0', transition: 'opacity 0.22s' })
    // out of sight: close with no leave transition left to run
    timer = setTimeout(() => {
      styles({ transition: 'none' }, { transition: 'none' })
      open.value = false
    }, 230)
    return
  }
  phase.value = 'back'
  styles({ transform: 'translateY(0)', transition: 'transform 0.36s var(--ease-spring)' }, { opacity: '', transition: 'opacity 0.3s' })
  timer = setTimeout(() => {
    phase.value = 'idle'
    styles({ transform: '', transition: '' }, { transition: '' })
  }, 380)
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <Transition
        enter-active-class="motion-fade transition duration-300 ease-out"
        enter-from-class="opacity-0"
        leave-active-class="motion-fade transition duration-200 ease-in"
        leave-to-class="opacity-0"
      >
        <DialogOverlay v-if="open" class="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" ref="overlay" />
      </Transition>
      <Transition
        enter-active-class="motion-fade transition duration-[420ms] ease-[var(--ease-spring)]"
        enter-from-class="motion-safe:translate-y-full motion-safe:sm:translate-y-8 sm:opacity-0 motion-reduce:opacity-0"
        leave-active-class="motion-fade transition duration-200 ease-in"
        leave-to-class="motion-safe:translate-y-full motion-safe:sm:translate-y-8 sm:opacity-0 motion-reduce:opacity-0"
      >
        <DialogContent
          v-if="open"
          ref="content"
          class="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-[28px] bg-bg-elev shadow-2xl ring-1 ring-border outline-none sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-[28px]"
        >
          <!-- the handle: drag it (or the title) down to close -->
          <div class="shrink-0 touch-none select-none sm:touch-auto" data-sheet-handle @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up">
            <div class="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-border sm:hidden" aria-hidden="true" />
            <header class="flex items-start justify-between gap-4 px-6 pt-4 pb-2">
              <div>
                <DialogTitle class="font-display text-xl font-semibold tracking-tight">{{ title }}</DialogTitle>
                <DialogDescription v-if="description" class="mt-0.5 text-sm text-fg-muted">{{ description }}</DialogDescription>
              </div>
              <button
                class="-mr-2 grid size-10 shrink-0 place-items-center rounded-full text-fg-muted transition hover:bg-surface hover:text-fg"
                :aria-label="t('action.close')"
                @click="open = false"
              >
                <X class="size-5" />
              </button>
            </header>
          </div>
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
