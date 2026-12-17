import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import Segmented from '@/components/ui/Segmented.vue'
import { radioKey, radioTab } from './radio'

describe('radio groups', () => {
  it('one Tab stop: the checked option, or the first when none is', () => {
    expect([0, 1, 2].map((i) => radioTab(i, 1))).toEqual([-1, 0, -1])
    expect([0, 1, 2].map((i) => radioTab(i, -1))).toEqual([0, -1, -1])
  })

  it('arrows move, choose and wrap; Home/End go to the ends', async () => {
    const value = ref('a')
    const w = mount(Segmented, {
      props: { label: 'Look', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }], modelValue: value.value, 'onUpdate:modelValue': (v: string) => (value.value = v, w.setProps({ modelValue: v })) },
      attachTo: document.body,
    })
    const radios = () => w.findAll('[role="radio"]')
    expect(radios().map((r) => r.attributes('tabindex'))).toEqual(['0', '-1', '-1'])
    const key = async (k: string) => {
      const focused = radios().find((r) => r.element === document.activeElement) ?? radios()[0]!
      await focused.trigger('keydown', { key: k })
    }
    const first = radios()[0]!.element as HTMLElement
    first.focus()
    await key('ArrowRight')
    expect([value.value, document.activeElement]).toEqual(['b', radios()[1]!.element])
    expect(radios().map((r) => r.attributes('tabindex'))).toEqual(['-1', '0', '-1'])
    await key('End')
    expect(value.value).toBe('c')
    await key('ArrowRight') // wraps
    expect(value.value).toBe('a')
    await key('ArrowLeft')
    expect(value.value).toBe('c')
    await key('Home')
    expect(value.value).toBe('a')
    await key('Enter') // not ours
    expect(value.value).toBe('a')
    w.unmount()
  })

  it('manual: arrows move the focus only; a key with Alt/Ctrl/Meta is the browser\'s', () => {
    const group = document.createElement('div')
    group.innerHTML = '<button role="radio">A</button><button role="radio">B</button>'
    document.body.append(group)
    const [a, b] = [...group.querySelectorAll('button')]
    const chosen: number[] = []
    const press = (key: string, init: KeyboardEventInit = {}, manual = false) => {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
      group.addEventListener('keydown', (ev) => radioKey(ev, (i) => chosen.push(i), { manual }), { once: true })
      ;(document.activeElement as HTMLElement).dispatchEvent(e)
      return e.defaultPrevented
    }
    a!.focus()
    expect(press('ArrowRight', {}, true)).toBe(true)
    expect([document.activeElement, chosen]).toEqual([b, []])
    expect(press('ArrowLeft', { altKey: true })).toBe(false) // back in history, not the group
    expect([document.activeElement, chosen]).toEqual([b, []])
    group.remove()
  })
})
