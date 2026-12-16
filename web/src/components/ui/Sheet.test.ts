import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import Sheet from './Sheet.vue'
import { feel } from '@/lib/haptics'

vi.mock('@/lib/haptics', () => ({ feel: { cross: vi.fn() } }))

const handle = () => document.querySelector('[data-sheet-handle]') as HTMLElement
const content = () => document.querySelector('[role="dialog"]') as HTMLElement | null
const pointer = (type: string, clientY: number, timeStamp = 0) => {
  const e = new PointerEvent(type, { bubbles: true, clientY, button: 0 })
  Object.defineProperty(e, 'timeStamp', { value: timeStamp })
  handle().dispatchEvent(e)
}

describe('Sheet', () => {
  afterEach(() => (document.body.innerHTML = ''))
  // a phone: the centred card on wide screens doesn't drag
  beforeEach(() => vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })))

  it('dragged down by its top: follows the finger, taps once past the line, closes when let go there', async () => {
    const w = mount(Sheet, { props: { title: 'Plates', open: true, 'onUpdate:open': (v: boolean) => w.setProps({ open: v }) }, attachTo: document.body })
    await flushPromises()
    pointer('pointerdown', 100, 0)
    pointer('pointermove', 160, 400)
    await flushPromises()
    expect(content()!.getAttribute('style')).toContain('translateY(60px)')
    expect(feel.cross).not.toHaveBeenCalled()
    pointer('pointermove', 240, 800)
    pointer('pointermove', 250, 1200)
    expect(feel.cross).toHaveBeenCalledOnce()
    pointer('pointerup', 250, 1300)
    // it slides out first, then closes
    expect(content()!.getAttribute('style')).toContain('translateY(100%)')
    expect(w.props('open')).toBe(true)
    await vi.waitFor(() => expect(w.props('open')).toBe(false))
    w.unmount()
  })

  it('a short, slow pull springs back and stays open', async () => {
    const w = mount(Sheet, { props: { title: 'Plates', open: true, 'onUpdate:open': (v: boolean) => w.setProps({ open: v }) }, attachTo: document.body })
    await flushPromises()
    pointer('pointerdown', 100, 0)
    pointer('pointermove', 150, 500)
    pointer('pointerup', 150, 600)
    await flushPromises()
    expect(w.props('open')).toBe(true)
    expect(content()!.getAttribute('style')).toContain('translateY(0)')
    w.unmount()
  })
  it('a tap on the title (no move) leaves the sheet alone', async () => {
    const w = mount(Sheet, { props: { title: 'Plates', open: true }, attachTo: document.body })
    await flushPromises()
    pointer('pointerdown', 100, 0)
    pointer('pointermove', 102, 50)
    pointer('pointerup', 102, 100)
    expect(content()!.getAttribute('style') ?? '').not.toContain('translateY')
    w.unmount()
  })
})
