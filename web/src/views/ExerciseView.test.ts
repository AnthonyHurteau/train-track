import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, createWebHistory } from 'vue-router'
import { defineComponent } from 'vue'
import ExerciseView from './ExerciseView.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { mockFetch } from '@/__tests__/helpers'
import { exercise } from '@/__tests__/fixtures'

const Stub = defineComponent({ render: () => null })
let wrapper: VueWrapper | undefined

async function mountAt(id: string, from?: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const lib = useLibrary()
  lib.exercises = [
    exercise('plank', { name: 'Plank', builtIn: true }),
    exercise('hammer-curl', { name: 'Neutral curl', builtIn: true, edited: true }),
    exercise('abc123', { name: 'Wall sit' }),
  ]
  lib.loaded = true
  useTraining().logsLoaded = true // Progress loads the logs on mount: no real request
  const router = createRouter({
    // the web history: Back reads the browser's state (whether there's a page of ours behind)
    history: from === undefined ? createMemoryHistory() : createWebHistory(),
    routes: [
      { path: '/', component: Stub },
      { path: '/exercises', component: Stub },
      { path: '/exercises/:id', component: ExerciseView, props: true },
    ],
  })
  if (from) await router.push(from)
  await router.push(`/exercises/${id}`)
  wrapper = mount(ExerciseView, { props: { id }, global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, lib, router }
}

const has = (w: VueWrapper, label: string) => w.find(`button[aria-label="${label}"]`).exists()

afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
})

describe('ExerciseView: built-in vs own exercises', () => {
  it('a built-in can be edited but not deleted', async () => {
    const { wrapper } = await mountAt('plank')
    expect(has(wrapper, 'Delete')).toBe(false)
    expect(has(wrapper, 'Reset to default')).toBe(false)
    expect(wrapper.findAll('button').some((b) => b.text().includes('Edit'))).toBe(true)
  })

  it("the user's own exercise can be deleted", async () => {
    const { wrapper } = await mountAt('abc123')
    expect(has(wrapper, 'Delete')).toBe(true)
  })

  it('an edited built-in resets to the catalog version', async () => {
    const { wrapper, lib } = await mountAt('hammer-curl')
    expect(has(wrapper, 'Delete')).toBe(false)
    const calls = mockFetch({ status: 200, body: exercise('hammer-curl', { name: 'Hammer curl', builtIn: true }) })
    await wrapper.find('button[aria-label="Reset to default"]').trigger('click')
    await flushPromises()
    const dialog = document.querySelector('[role="dialog"]')!
    const reset = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Reset')!
    reset.click()
    await flushPromises()
    expect(calls[0]!.url).toBe('/api/exercises/hammer-curl/edits')
    expect(calls[0]!.init.method).toBe('DELETE')
    expect(lib.exerciseById.get('hammer-curl')!.name).toBe('Hammer curl')
    expect(has(wrapper, 'Reset to default')).toBe(false)
  })
})

describe('ExerciseView: editing', () => {
  it('Edit opens the editor on the stored exercise (a copy: the store is untouched)', async () => {
    const { wrapper, lib } = await mountAt('plank')
    await wrapper.findAll('button').find((b) => b.text().trim() === 'Edit')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('form h1').text()).toBe('Edit exercise')
    const name = wrapper.find('form input')
    expect((name.element as HTMLInputElement).value).toBe('Plank')
    await name.setValue('Plank 2')
    expect(lib.exerciseById.get('plank')!.name).toBe('Plank')
  })
})

describe('ExerciseView: Back', () => {
  it('goes back to the page it came from', async () => {
    const { wrapper, router } = await mountAt('plank', '/')
    await wrapper.find('button[aria-label="Back"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  it('opened first (a link from outside): to the exercises, not out of the app', async () => {
    window.history.replaceState(null, '', '/elsewhere')
    const { wrapper, router } = await mountAt('plank', '')
    await wrapper.find('button[aria-label="Back"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/exercises'))
  })
})
