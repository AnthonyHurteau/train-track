import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import ExerciseView from './ExerciseView.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { mockFetch } from '@/__tests__/helpers'
import { exercise } from '@/__tests__/fixtures'

const Stub = defineComponent({ render: () => null })
let wrapper: VueWrapper | undefined

async function mountAt(id: string) {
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
    history: createMemoryHistory(),
    routes: [
      { path: '/exercises', component: Stub },
      { path: '/exercises/:id', component: ExerciseView, props: true },
    ],
  })
  await router.push(`/exercises/${id}`)
  wrapper = mount(ExerciseView, { props: { id }, global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, lib }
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
