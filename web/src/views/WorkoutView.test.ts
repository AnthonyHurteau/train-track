import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, getActivePinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { defineComponent } from 'vue'
import WorkoutView from './WorkoutView.vue'
import { useLibrary } from '@/stores/library'
import { setLanguage } from '@/lib/i18n'
import { mockFetch } from '@/__tests__/helpers'
import { block, exercise, workout } from '@/__tests__/fixtures'

const Stub = defineComponent({ render: () => null })
let wrapper: VueWrapper | undefined

async function mountAt(id: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const lib = useLibrary()
  lib.exercises = [exercise('a', { name: 'Floor press' }), exercise('b', { name: 'Push-ups' })]
  lib.workouts = [workout([block(['a', 'b'])], { id: 'w1', key: 'A', name: 'Push' })]
  lib.loaded = true
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/workouts', component: Stub },
      { path: '/workouts/:id', component: WorkoutView, props: true },
      { path: '/exercises/:id', component: Stub },
    ],
  })
  await router.push(`/workouts/${id}`)
  wrapper = mount(WorkoutView, { props: { id }, global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, lib, router }
}

const button = (w: VueWrapper, text: string) => {
  const b = w.findAll('button').find((x) => x.text().trim() === text)
  if (!b) throw new Error(`no button "${text}"`)
  return b
}

afterEach(() => wrapper?.unmount())

describe('WorkoutView', () => {
  it('shows the workout with superset numbering', async () => {
    const { wrapper } = await mountAt('w1')
    expect(wrapper.text()).toContain('Push')
    expect(wrapper.text()).toContain('Superset')
    expect(wrapper.text()).toContain('1a')
    expect(wrapper.text()).toContain('1b')
    expect(wrapper.text()).toContain('3 × 10–12')
  })

  it('has the settings menu button', async () => {
    const { wrapper } = await mountAt('w1')
    expect(wrapper.find('button[aria-label="Settings"]').exists()).toBe(true)
  })

  it('split a superset and save sends the new block structure', async () => {
    const { wrapper, lib } = await mountAt('w1')
    await button(wrapper, 'Edit').trigger('click')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()

    await button(wrapper, 'Split').trigger('click')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeUndefined()
    expect(button(wrapper, 'Discard').exists()).toBe(true)

    const saved = workout([block(['a']), block(['b'])], { id: 'w1', key: 'A', name: 'Push' })
    const calls = mockFetch({ status: 200, body: saved })
    await button(wrapper, 'Save').trigger('click')
    // The request hashes its body with crypto.subtle, which settles outside the microtask queue,
    // so flushPromises() alone can return before the request is sent (flaky under load).
    await vi.waitFor(() => expect(wrapper.findAll('button').some((b) => b.text().trim() === 'Edit')).toBe(true))

    expect(calls[0]!.url).toBe('/api/workouts/w1')
    const body = JSON.parse(calls[0]!.init.body as string)
    expect(body.blocks.map((b: { items: { exerciseId: string }[] }) => b.items.map((i) => i.exerciseId))).toEqual([['a'], ['b']])
    expect(body).not.toHaveProperty('id')
    expect(lib.workoutById.get('w1')?.blocks).toHaveLength(2)
    expect(button(wrapper, 'Edit').exists()).toBe(true) // back to view mode
  })

  it('edited in French: shown and typed in French, the English of what was left alone kept', async () => {
    setLanguage('fr')
    const { wrapper, lib } = await mountAt('w1')
    lib.workouts = [workout([block(['a', 'b'])], { id: 'w1', key: 'A', name: 'Push', focus: 'Chest', notes: 'Slowly.', fr: { name: 'Poussée', focus: 'Pectoraux', notes: 'Lentement.' } })]
    await flushPromises()
    expect(wrapper.find('section h1').text()).toBe('Poussée')
    await button(wrapper, 'Modifier').trigger('click')
    expect(button(wrapper, 'Enregistrer').attributes('disabled')).toBeDefined() // nothing changed yet
    await wrapper.findAll('input').find((i) => i.element.value === 'Pectoraux')!.setValue('Triceps')
    const calls = mockFetch({ status: 200, body: lib.workouts[0] })
    await button(wrapper, 'Enregistrer').trigger('click')
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const body = JSON.parse(calls[0]!.init.body as string)
    expect([body.name, body.focus, body.notes, body.fr]).toEqual(['Push', 'Triceps', 'Slowly.', { name: 'Poussée', notes: 'Lentement.' }])
  })

  it('discard restores the saved workout without a request', async () => {
    const { wrapper } = await mountAt('w1')
    const calls = mockFetch()
    await button(wrapper, 'Edit').trigger('click')
    await button(wrapper, 'Split').trigger('click')
    await button(wrapper, 'Discard').trigger('click')
    expect(wrapper.text()).toContain('1b')
    expect(calls).toHaveLength(0)
  })

  it('new workout explains what is missing', async () => {
    const { wrapper } = await mountAt('new')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Add a short key')
  })

  it('shows a server error and stays in edit mode', async () => {
    const { wrapper } = await mountAt('w1')
    await button(wrapper, 'Edit').trigger('click')
    await button(wrapper, 'Split').trigger('click')
    mockFetch({ status: 400, body: { error: 'bad_request', message: "block 1: unknown exercise 'x'", reason: 'unknown_exercise', vars: { id: 'x', block: 1 } } })
    await button(wrapper, 'Save').trigger('click')
    // The request hashes its body with crypto.subtle, which settles outside the microtask queue.
    await vi.waitFor(() => expect(wrapper.text()).toContain('Block 1: An exercise in it no longer exists'))
    expect(button(wrapper, 'Save').exists()).toBe(true)
  })

  it('a failed duplicate says so (it used to fail silently)', async () => {
    const { wrapper, router } = await mountAt('w1')
    mockFetch({ status: 400, body: { error: 'bad_request', message: 'at most 60 workouts', reason: 'workouts_max', vars: { max: 60 } } })
    await wrapper.find('button[aria-label="Duplicate"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').text()).toBe('At most 60 workouts.'))
    expect(router.currentRoute.value.path).toBe('/workouts/w1')
  })

  it('a new workout with nothing typed leaves without asking; Discard never asks twice', async () => {
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    // through a RouterView: the leave guard belongs to the route
    const { wrapper: first, router } = await mountAt('new')
    first.unmount()
    const host = () => mount(RouterView, { global: { plugins: [getActivePinia()!, router] }, attachTo: document.body })
    wrapper = host()
    await flushPromises()
    await router.push('/workouts')
    expect(confirm).not.toHaveBeenCalled()

    await router.push('/workouts/new')
    await flushPromises()
    await wrapper.find('input').setValue('B')
    // typed: leaving another way asks (and No stays)
    await router.push('/workouts')
    expect(confirm).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.path).toBe('/workouts/new')
    // Discard is the answer already: no second question
    await button(wrapper, 'Discard').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.path).toBe('/workouts')
  })

  it("the save bar's status is there from the start (empty), so what comes into it is said", async () => {
    const { wrapper } = await mountAt('w1')
    await button(wrapper, 'Edit').trigger('click')
    const status = () => wrapper.find('[role="status"]')
    expect(status().exists()).toBe(true)
    expect(status().text()).toBe('')
    await wrapper.find('input').setValue('')
    expect(status().text()).toBe('Add a short key, like “E”')
  })

  it('the delete sheet opens again without the last error', async () => {
    const { wrapper } = await mountAt('w1')
    const { useTraining } = await import('@/stores/training')
    useTraining().start('w1')
    await wrapper.find('button[aria-label="Delete"]').trigger('click')
    await flushPromises()
    const del = () => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === 'Delete') as HTMLElement
    del().click()
    await flushPromises()
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('A session of this workout is in progress: finish or discard it first.')
    ;[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === 'Cancel')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    useTraining().discard()
    await wrapper.find('button[aria-label="Delete"]').trigger('click')
    await flushPromises()
    expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  it('an exercise moved out of its superset keeps focus on its move button (a new row)', async () => {
    const { wrapper, lib } = await mountAt('w1')
    lib.workouts = [workout([block(['a', 'b']), block(['a'])], { id: 'w1', key: 'A', name: 'Push' })]
    await flushPromises()
    await button(wrapper, 'Edit').trigger('click')
    const downs = () => wrapper.findAll<HTMLButtonElement>('button[aria-label="Move exercise down"]')
    const down = downs()[1]!
    down.element.focus()
    await down.trigger('click')
    await flushPromises()
    // Push-ups is a block of its own now (the second), and its button has focus
    const focused = document.activeElement as HTMLElement
    expect(focused.getAttribute('aria-label')).toBe('Move exercise down')
    expect(focused.closest('li[data-item]')!.textContent).toContain('Push-ups')
  })
})
