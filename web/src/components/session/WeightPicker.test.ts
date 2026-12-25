import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import WeightPicker from './WeightPicker.vue'
import PlateStack from './PlateStack.vue'
import type { PlateInventory } from '@/lib/types'

const INV: PlateInventory = { handleKg: 1.6, collarsKg: 0.4, dumbbells: 2, plates: [{ kg: 2, count: 4 }, { kg: 1, count: 8 }] }
let wrapper: VueWrapper | undefined

function mountPicker(props: { bells?: 1 | 2; weight?: number; inventory?: PlateInventory } = {}) {
  const weight = ref<number | undefined>(props.weight)
  const plates = ref<number[] | undefined>()
  const fixed = ref<boolean | undefined>()
  const Host = defineComponent({
    render: () =>
      h(WeightPicker, {
        inventory: props.inventory ?? INV,
        bells: props.bells,
        weight: weight.value,
        plates: plates.value,
        'onUpdate:weight': (v: number | undefined) => (weight.value = v),
        'onUpdate:plates': (v: number[] | undefined) => (plates.value = v),
        fixed: fixed.value,
        'onUpdate:fixed': (v: boolean | undefined) => (fixed.value = v),
      }),
  })
  wrapper = mount(Host, { attachTo: document.body })
  return { wrapper, weight, plates, fixed }
}

const bells = (w: VueWrapper) => w.findAll('[data-bell]').map((b) => b.attributes('data-bell'))
const modeButton = (w: VueWrapper, label: RegExp) => w.find('[aria-label="Dumbbells"]').findAll('button').find((b) => label.test(b.text()))!

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

describe('WeightPicker', () => {
  it('draws both bells for a pair exercise, each with the same plates', async () => {
    const { wrapper } = mountPicker({ bells: 2, weight: 8 })
    await flushPromises()
    expect(bells(wrapper)).toEqual(['back', 'front'])
    for (const b of wrapper.findAll('[data-bell]')) expect(b.findAll('[data-plate]')).toHaveLength(4) // 2 + 1 per side
    expect(wrapper.text()).toContain('(each dumbbell)')
    expect(wrapper.text()).toContain('1 × 2 kg + 1 × 1 kg per side, on each bell')
  })

  it('starts a one-bell exercise on one dumbbell, so it can take every plate', async () => {
    const { wrapper, weight } = mountPicker({ bells: 1, weight: 8 })
    await flushPromises()
    expect(bells(wrapper)).toEqual(['front'])
    expect(weight.value).toBe(8) // the logged weight is untouched
    expect(wrapper.text()).toContain('(one dumbbell)')
    expect(wrapper.find('[aria-label="18 kg"]').exists()).toBe(true)
    expect(modeButton(wrapper, /One dumbbell/).attributes('aria-checked')).toBe('true')
  })

  it('switching modes adds or removes the second bell', async () => {
    const { wrapper } = mountPicker({ bells: 2, weight: 6 })
    await flushPromises()
    await modeButton(wrapper, /One dumbbell/).trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(PlateStack).props('count')).toBe(1)
    expect(wrapper.text()).toContain('1 × 2 kg per side')
    expect(wrapper.text()).not.toContain('on each bell')
    await modeButton(wrapper, /Pair/).trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(PlateStack).props('count')).toBe(2)
    expect(bells(wrapper)).toContain('back')
  })

  it('draws one bell when you only own one', async () => {
    const { wrapper } = mountPicker({ bells: 2, weight: 8, inventory: { ...INV, dumbbells: 1 } })
    await flushPromises()
    expect(bells(wrapper)).toEqual(['front'])
    expect(wrapper.find('[aria-label="Dumbbells"]').exists()).toBe(false)
  })

  it('offers fixed dumbbells, marks them, and picks the fixed pair over building the same weight', async () => {
    const inv = { ...INV, fixed: [{ kg: 10, count: 2 }, { kg: 12.5, count: 2 }] }
    const { wrapper, weight, plates, fixed } = mountPicker({ bells: 2, weight: 10, inventory: inv })
    await flushPromises()
    expect(weight.value).toBe(10)
    expect(fixed.value).toBe(true)
    expect(plates.value).toEqual([])
    expect(wrapper.find('[aria-label="10 kg, fixed"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.findAll('[data-hex]').length).toBe(4) // two heads on each bell of the pair
    expect(wrapper.text()).toContain('Fixed pair')
    await wrapper.find('[aria-label="8 kg"]').trigger('click')
    await flushPromises()
    expect(fixed.value).toBeUndefined()
    expect(plates.value).toEqual([2, 1])
  })

  it('a fixed pair gives the pair switch even with one modular handle', async () => {
    const { wrapper } = mountPicker({ bells: 2, weight: 12.5, inventory: { ...INV, dumbbells: 1, fixed: [{ kg: 12.5, count: 2 }] } })
    await flushPromises()
    expect(wrapper.find('[aria-label="Dumbbells"]').exists()).toBe(true)
    expect(bells(wrapper)).toEqual(['back', 'front'])
  })

  it('no weight at all: first in the strip, kept through the dumbbell changes, and back to a weight', async () => {
    const { wrapper, weight, plates, fixed } = mountPicker({ weight: 8 })
    await flushPromises()
    const radios = wrapper.find('[aria-label="Weight"]').findAll('[role="radio"]')
    expect(radios[0]!.attributes('aria-label')).toBe('No weight')
    await radios[0]!.trigger('click')
    await flushPromises()
    expect([weight.value, plates.value, fixed.value]).toEqual([0, [], undefined])
    expect(wrapper.find('[aria-label="No weight"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.text()).toContain('Just your body')
    expect(wrapper.text()).not.toContain('per side')
    await wrapper.find('[aria-label="6 kg"]').trigger('click')
    await flushPromises()
    expect([weight.value, plates.value]).toEqual([6, [2]])
  })

  it('opens on no weight when that is what the set starts from; a first time still opens on a weight', async () => {
    const { weight } = mountPicker({ weight: 0 })
    await flushPromises()
    expect(weight.value).toBe(0)
    wrapper!.unmount()
    const first = mountPicker({ inventory: { ...INV, handleKg: 0, collarsKg: 0 } })
    await flushPromises()
    expect(first.weight.value).toBeGreaterThan(0)
    expect(first.wrapper.findAll('[aria-label="No weight"]')).toHaveLength(1)
  })

  it('a weight set from outside that only one bell can make switches to one dumbbell, and stays', async () => {
    const { wrapper, weight } = mountPicker({ weight: 8 })
    weight.value = 14
    await flushPromises()
    expect(weight.value).toBe(14)
    expect(bells(wrapper)).toHaveLength(1)
    await modeButton(wrapper, /Pair/).trigger('click')
    await flushPromises()
    expect(weight.value).not.toBe(14) // by hand: the nearest a pair can make
  })
})
