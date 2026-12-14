import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import SessionView from './SessionView.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { mockFetch } from '@/__tests__/helpers'
import { block, exercise, workout, rotations } from '@/__tests__/fixtures'

const Stub = defineComponent({ render: () => null })
const INV = { handleKg: 1.6, collarsKg: 0.4, dumbbells: 2, plates: [{ kg: 2, count: 4 }, { kg: 1, count: 8 }] }
const LAST = {
  id: '1', workoutId: 'w1', workoutKey: 'A', workoutName: 'Push', startedAt: 1, endedAt: 2,
  entries: [{ exerciseId: 'press', block: 0, sets: [{ round: 1, reps: 13, weightKg: 8, platesPerSide: [2, 1], difficulty: 4 }] }],
}
let wrapper: VueWrapper | undefined

async function mountSession() {
  localStorage.clear()
  const pinia = createPinia()
  setActivePinia(pinia)
  const lib = useLibrary()
  lib.exercises = [exercise('press', { name: 'Floor press' }), exercise('push', { name: 'Push-ups', equipment: 'bodyweight' })]
  lib.workouts = [workout([block(['press', 'push'], { rounds: 2, restSec: 60 })], { id: 'w1', name: 'Push' })]
  lib.rotations = rotations(['w1'])
  lib.loaded = true
  const t = useTraining()
  t.start('w1')
  const calls = mockFetch({ status: 200, body: [LAST] }, { status: 200, body: INV })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Stub }, { path: '/session', component: SessionView }] })
  await router.push('/session')
  wrapper = mount(SessionView, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, t, calls, router }
}

const button = (w: VueWrapper, text: string) => {
  const b = w.findAll('button').find((x) => x.text().trim() === text || x.attributes('aria-label') === text)
  if (!b) throw new Error(`no button "${text}"`)
  return b
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

describe('SessionView', () => {
  it('has Set and How to tabs: the how-to (animation, cues, muscle map) sits beside the set', async () => {
    const { wrapper } = await mountSession()
    useLibrary().exercises[0]!.cues = ['Elbows at 45°']
    await flushPromises()
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map((t) => t.text())).toEqual(['Set', 'How to'])
    expect(tabs[0]!.attributes('aria-selected')).toBe('true')
    const panels = wrapper.findAll('[role="tabpanel"]')
    expect(panels[1]!.attributes('inert')).toBeDefined()
    await button(wrapper, 'How to').trigger('click')
    await flushPromises()
    expect(tabs[1]!.attributes('aria-selected')).toBe('true')
    expect(panels[1]!.attributes('inert')).toBeUndefined()
    expect(panels[0]!.attributes('inert')).toBeDefined()
    expect(panels[1]!.text()).toContain('Elbows at 45°')
    expect(panels[1]!.findAll('[data-weight]').length).toBeGreaterThan(0) // muscle map
    expect(wrapper.find('h1').text()).toBe('Floor press') // still on the set
  })

  it('opens How to from the exercise name, and each new step opens on Set', async () => {
    const { wrapper } = await mountSession()
    await wrapper.find('h1 button').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[role="tab"]')[1]!.attributes('aria-selected')).toBe('true')
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(wrapper.find('h1').text()).toBe('Push-ups')
    expect(wrapper.findAll('[role="tab"]')[0]!.attributes('aria-selected')).toBe('true')
  })

  it('switches tabs with the arrow keys', async () => {
    const { wrapper } = await mountSession()
    await wrapper.find('[role="tablist"]').trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(wrapper.findAll('[role="tab"]')[1]!.attributes('aria-selected')).toBe('true')
  })

  it('has the settings menu button during a session', async () => {
    const { wrapper } = await mountSession()
    expect(wrapper.find('button[aria-label="Settings"]').exists()).toBe(true)
  })

  it('prefills from last time and shows the plates', async () => {
    const { wrapper } = await mountSession()
    expect(wrapper.find('h1').text()).toBe('Floor press')
    expect(wrapper.text()).toContain('Last time: 8 kg × 13 reps · 4/5')
    expect(wrapper.find('[role="radio"][aria-checked="true"]').attributes('aria-label')).toBe('8 kg')
    expect(wrapper.text()).toContain('1 × 2 kg + 1 × 1 kg per side')
    expect(wrapper.find('output').text()).toBe('13')
    // Target is 10–12 and 13 reps were done, but at difficulty 4: no hint (only "go heavier" ever shows).
    expect(wrapper.text()).not.toContain('go heavier')
  })

  it('logs sets, rests after the round, and moves through the workout', async () => {
    const { wrapper, t } = await mountSession()
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(t.active!.done[0]).toMatchObject({ round: 1, reps: 13, weightKg: 8, platesPerSide: [2, 1], difficulty: 3 })
    expect(wrapper.find('h1').text()).toBe('Push-ups')
    // Bodyweight: no weight picker.
    expect(wrapper.find('[aria-label="Weight"]').exists()).toBe(false)

    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    const rest = document.querySelector('[aria-label="Rest"]')
    expect(rest?.textContent).toContain('Up next · superset of 2')
    const rows = [...rest!.querySelectorAll('button[data-step]')].map((b) => b.textContent?.trim())
    expect(rows).toEqual(['1How to: Floor press10–12 reps · 8 kg last time', '2How to: Push-ups10–12 reps'])
    ;(document.querySelectorAll('[aria-label="Rest"] button')[2] as HTMLButtonElement).click()
    await flushPromises()
    expect(t.active!.restUntil).toBeNull()
    expect(wrapper.text()).toContain('Round 2 of 2')
  })

  it('during the rest, each coming exercise opens its how-to while the clock keeps going', async () => {
    const { wrapper, t } = await mountSession()
    useLibrary().exercises[1]!.cues = ['Body in one line']
    await button(wrapper, 'Log set').trigger('click')
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    const until = t.active!.restUntil
    ;(document.querySelector('[aria-label="Rest"] button[data-step="3"]') as HTMLButtonElement).click()
    await flushPromises()
    const sheet = () => [...document.querySelectorAll('[role="dialog"]')].find((d) => d.getAttribute('aria-label') !== 'Rest')
    expect(sheet()!.querySelector('h2')?.textContent).toBe('Push-ups')
    expect(sheet()!.textContent).toContain('Body in one line')
    expect(sheet()!.textContent).toMatch(/rest \d:\d\d/)
    expect(t.active!.restUntil).toBe(until) // still resting
    expect(document.querySelector('[aria-label="Rest"]')).not.toBeNull()

    // The rest ends under it: the sheet stays, says so; closing it lands on the exercise.
    t.endRest()
    await flushPromises()
    expect(sheet()!.textContent).toContain('rest is over')
    ;(sheet()!.querySelector('button[aria-label="Close"]') as HTMLButtonElement).click()
    await vi.waitFor(() => expect(sheet()).toBeUndefined())
    await flushPromises()
    expect(document.activeElement?.textContent).toBe('Floor press')
  })

  it('saves at the end and shows the summary', async () => {
    const { wrapper, t, calls } = await mountSession()
    t.active!.done = { 0: { round: 1, reps: 10, weightKg: 8 }, 1: { round: 1, reps: 20 }, 2: { round: 2, reps: 9, weightKg: 8 } }
    t.active!.index = 3
    t.active!.restUntil = null
    await flushPromises()
    const saved = { ...LAST, id: '2', entries: [{ exerciseId: 'press', block: 0, sets: [{ round: 1, reps: 10, weightKg: 8 }, { round: 2, reps: 9, weightKg: 8 }] }] }
    mockFetch({ status: 201, body: { log: saved, rotations: rotations(['w1']) } })
    await button(wrapper, 'Skip this set').trigger('click')
    await vi.waitFor(() => expect(t.active).toBeNull())
    await flushPromises()
    expect(wrapper.text()).toContain('Workout done')
    expect(wrapper.text()).toContain('152 kg')
    expect(calls.length).toBe(2)
  })
})
