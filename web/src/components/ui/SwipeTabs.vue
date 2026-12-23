<script setup lang="ts" generic="T extends string">
/**
 * Tabs whose panels sit side by side and swipe like pages (native scroll snapping, so it has momentum
 * and follows the finger). The thumb under the tabs tracks the swipe as it happens, and the pager's
 * height eases between the two panels' heights, so a short panel never leaves a long empty scroll.
 * A tap on a tab (or the arrow keys) scrolls to its panel. Panels are slots named by each tab's value.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch, type Component } from 'vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { feel } from '@/lib/haptics'

const props = defineProps<{
  tabs: { value: T; label: string; icon?: Component }[]
  label: string
  /** Height (px) of a sticky header above: the tabs stick just under it. */
  stickyTop?: number
}>()
const model = defineModel<T>({ required: true })
const uid = useId()
const reduced = usePreferredReducedMotion()

const index = computed(() => Math.max(0, props.tabs.findIndex((t) => t.value === model.value)))
const pager = ref<HTMLElement>()
/** Just above the tabs: once it scrolls off, the tabs are stuck to the top and get their backdrop. */
const sentinel = ref<HTMLElement>()
const stuck = ref(false)
const panes = ref<HTMLElement[]>([])
/** Where the pager is, in panels (1.5 = halfway between the second and third). */
const pos = ref(index.value)
const heights = ref<number[]>([])

/** Distance between two panels' starts (panel width plus the gap). */
const stride = () => {
  const [a, b] = panes.value
  const d = a && b ? b.offsetLeft - a.offsetLeft : 0
  return d > 0 ? d : pager.value?.clientWidth || 1
}

let settle: ReturnType<typeof setTimeout> | undefined
/** Where a tap asked to go: while the smooth scroll runs there, its passing positions don't pick a tab. */
let heading: number | undefined
function onScroll() {
  if (!pager.value) return
  pos.value = Math.max(0, Math.min(props.tabs.length - 1, pager.value.scrollLeft / stride()))
  clearTimeout(settle)
  settle = setTimeout(settled, 120)
}
function settled() {
  const i = Math.round(pos.value)
  if (heading !== undefined && i !== heading) {
    // stopped short of it: a stutter, or something ended the scroll. Still here in a moment: this is the tab
    // (else the panel on screen would stay inert, dead to touch).
    heading = undefined
    settle = setTimeout(settled, 300)
    return
  }
  heading = undefined
  const t = props.tabs[i]
  // a swipe that lands on another tab (a tap's own scroll arrives at the tab already chosen)
  if (t && t.value !== model.value) {
    model.value = t.value
    feel.select()
  }
}
/** A tab chosen by hand (tap or arrow keys); one the parent sets (say, a new set opening on "Set") is silent. */
function pick(value: T) {
  if (value === model.value) return
  model.value = value
  feel.select()
}

/** A finger on the pager takes over from a tap's scroll: where it lets go is the tab. */
function grab() {
  if (heading === undefined) return
  heading = undefined
  clearTimeout(settle)
  settle = setTimeout(settled, 300)
}

function scrollTo(i: number, smooth = !reduced.value || reduced.value === 'no-preference') {
  const el = pager.value
  if (!el) return
  heading = i
  el.scrollTo({ left: i * stride(), behavior: smooth ? 'smooth' : 'auto' })
  // no scroll event when it is already there (or in a test DOM): settle now
  if (Math.abs(el.scrollLeft - i * stride()) < 1) {
    pos.value = i
    heading = undefined
  }
}
// a tap on a tab, the arrow keys, or the parent changing the value
watch(index, (i) => {
  if (Math.round(pos.value) !== i || heading !== undefined) scrollTo(i)
})

function onKey(e: KeyboardEvent) {
  const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
  if (!d) return
  e.preventDefault()
  const t = props.tabs[(index.value + d + props.tabs.length) % props.tabs.length]!
  pick(t.value)
  void nextTick(() => document.getElementById(`${uid}-tab-${t.value}`)?.focus())
}

let ro: ResizeObserver | undefined
let io: IntersectionObserver | undefined
/** Watches the line just above the tabs cross the bottom of the header above (or the top of the screen). */
function observeStuck() {
  io?.disconnect()
  if (typeof IntersectionObserver === 'undefined' || !sentinel.value) return
  const top = props.stickyTop ?? 0
  io = new IntersectionObserver(([e]) => (stuck.value = !!e && !e.isIntersecting && e.boundingClientRect.top < top + 1), {
    rootMargin: `${-top}px 0px 0px 0px`,
  })
  io.observe(sentinel.value)
}
watch(() => props.stickyTop, observeStuck)
onMounted(() => {
  observeStuck()
  const measure = () => (heights.value = panes.value.map((p) => p.offsetHeight))
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(measure)
    panes.value.forEach((p) => ro!.observe(p))
  }
  scrollTo(index.value, false)
})
onBeforeUnmount(() => {
  ro?.disconnect()
  io?.disconnect()
  clearTimeout(settle)
})

/** The pager's height: between the two panels it sits between, so it eases along with the swipe. */
const height = computed(() => {
  const h = heights.value
  if (h.length !== props.tabs.length || h.some((x) => !x)) return undefined
  const a = Math.floor(pos.value)
  const b = Math.min(h.length - 1, a + 1)
  const f = pos.value - a
  return h[a]! + (h[b]! - h[a]!) * f
})
</script>

<template>
  <div>
    <div ref="sentinel" aria-hidden="true" />
    <div
      role="tablist"
      :aria-label="label"
      class="sticky z-20 -mx-5 px-5 py-2 transition-[background-color,backdrop-filter,box-shadow] duration-300"
      :style="{ top: `calc(env(safe-area-inset-top, 0px) + ${stickyTop ?? 0}px)` }"
      :class="stuck ? 'bg-bg/85 shadow-[0_1px_0_var(--border)] backdrop-blur-md' : 'bg-transparent'"
      @keydown="onKey"
    >
      <div class="relative flex rounded-2xl bg-surface p-1 ring-1 ring-border">
        <div
          data-thumb
          class="absolute inset-y-1 rounded-xl bg-bg-elev shadow-sm ring-1 ring-border"
          :style="{ width: `calc((100% - 0.5rem) / ${tabs.length})`, transform: `translateX(${pos * 100}%)` }"
          aria-hidden="true"
        />
        <button
          v-for="(t, i) in tabs"
          :id="`${uid}-tab-${t.value}`"
          :key="t.value"
          type="button"
          role="tab"
          :aria-selected="i === index"
          :aria-controls="`${uid}-panel-${t.value}`"
          :tabindex="i === index ? 0 : -1"
          class="relative z-10 inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-medium transition-colors"
          :class="Math.round(pos) === i ? 'text-fg' : 'text-fg-muted hover:text-fg'"
          @click="pick(t.value)"
        >
          <component :is="t.icon" v-if="t.icon" class="size-4" :class="Math.round(pos) === i && 'text-accent-ink'" aria-hidden="true" />
          {{ t.label }}
        </button>
      </div>
    </div>

    <div
      ref="pager"
      class="-mx-5 flex snap-x snap-mandatory items-start gap-10 overflow-x-auto overflow-y-hidden overscroll-x-contain px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      :style="{ height: height !== undefined ? `${height}px` : undefined, scrollPaddingInline: '1.25rem' }"
      @scroll.passive="onScroll"
      @pointerdown.passive="grab"
    >
      <div
        v-for="(t, i) in tabs"
        :id="`${uid}-panel-${t.value}`"
        :key="t.value"
        ref="panes"
        role="tabpanel"
        :aria-labelledby="`${uid}-tab-${t.value}`"
        :inert="i !== index || undefined"
        class="w-full shrink-0 snap-start snap-always pt-3 pb-2"
      >
        <slot :name="t.value" />
      </div>
    </div>
  </div>
</template>
