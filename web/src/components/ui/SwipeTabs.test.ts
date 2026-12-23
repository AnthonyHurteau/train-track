import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import SwipeTabs from './SwipeTabs.vue'

const TABS = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
]
function mountTabs() {
  const tab = ref('a')
  const Host = defineComponent({
    setup: () => () => h(SwipeTabs, { tabs: TABS, label: 'Pick', modelValue: tab.value, 'onUpdate:modelValue': (v: string) => (tab.value = v) }, { a: () => h('p', 'first'), b: () => h('p', 'second') }),
  })
  return { w: mount(Host, { attachTo: document.body }), tab }
}

afterEach(() => vi.useRealTimers())

describe('SwipeTabs', () => {
  it('picks the tab a swipe settles on, and moves the thumb with it', async () => {
    vi.useFakeTimers()
    const { w, tab } = mountTabs()
    const pager = w.find('[role="tabpanel"]').element.parentElement!
    // happy-dom lays nothing out: one panel = 1px of scroll (stride falls back to the width, at least 1)
    pager.scrollLeft = 0.6
    await w.find('[role="tabpanel"]').element.parentElement!.dispatchEvent(new Event('scroll'))
    await w.vm.$nextTick()
    const thumb = w.find('[data-thumb]').element as HTMLElement
    expect(thumb.style.transform).toBe('translateX(60%)')
    expect(tab.value).toBe('a') // not until it settles
    vi.advanceTimersByTime(150)
    await w.vm.$nextTick()
    expect(tab.value).toBe('b')
    expect(w.findAll('[role="tab"]')[1]!.attributes('aria-selected')).toBe('true')
    w.unmount()
  })

  it.each(['a finger takes over', 'the scroll just stops'])("a tap's scroll that never arrives (%s): the panel on screen is the live one", async (how) => {
    vi.useFakeTimers()
    const { w, tab } = mountTabs()
    const first = w.find('[role="tabpanel"]')
    const pager = first.element.parentElement!
    pager.scrollTo = () => {} // the smooth scroll to B, cut short before it moved
    await w.findAll('[role="tab"]')[1]!.trigger('click')
    expect(first.attributes('inert')).toBeDefined()
    if (how.startsWith('a finger')) pager.dispatchEvent(new Event('pointerdown'))
    pager.scrollLeft = 0.2
    pager.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(600)
    await w.vm.$nextTick()
    expect(tab.value).toBe('a')
    expect(first.attributes('inert')).toBeUndefined()
    w.unmount()
  })

  it('keeps the inactive panel out of reach (inert) and labels the panels by their tabs', () => {
    const { w } = mountTabs()
    const [p0, p1] = w.findAll('[role="tabpanel"]')
    expect(p0!.attributes('inert')).toBeUndefined()
    expect(p1!.attributes('inert')).toBeDefined()
    expect(p1!.attributes('aria-labelledby')).toBe(w.findAll('[role="tab"]')[1]!.attributes('id'))
    w.unmount()
  })
})
