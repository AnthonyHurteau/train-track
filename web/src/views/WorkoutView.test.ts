import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import WorkoutView from './WorkoutView.vue'
import { useLibrary } from '@/stores/library'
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
})
