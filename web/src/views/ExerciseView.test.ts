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
import { setLanguage } from '@/lib/i18n'

const Stub = defineComponent({ render: () => null })
let wrapper: VueWrapper | undefined

async function mountAt(id: string, from?: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const lib = useLibrary()
  lib.exercises = [
    exercise('plank', {
      name: 'Plank', description: 'Hold.', cues: ['Squeeze glutes'], builtIn: true,
      fr: { name: 'Planche', description: 'Tenez la position.', cues: ['Serrez les fessiers'] },
    }),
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

describe('ExerciseView: in French', () => {
  const edit = async (w: VueWrapper) => {
    await w.findAll('button').find((b) => b.text().trim() === 'Modifier')!.trigger('click')
    await flushPromises()
  }
  const saveBody = async (w: VueWrapper, lib: ReturnType<typeof useLibrary>) => {
    const calls = mockFetch({ status: 200, body: lib.exerciseById.get('plank') })
    await w.findAll('button').find((b) => b.text().trim() === 'Enregistrer')!.trigger('click')
    // the body is hashed first (crypto.subtle): not done within a flush under load
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    return JSON.parse(calls[0]!.init.body as string)
  }

  it("shows a built-in's French", async () => {
    setLanguage('fr')
    const { wrapper } = await mountAt('plank')
    expect(wrapper.find('h1').text()).toBe('Planche')
    expect(wrapper.text()).toContain('Tenez la position.')
    expect(wrapper.text()).toContain('Serrez les fessiers')
    expect(wrapper.text()).not.toContain('Squeeze')
  })

  it('an edit that leaves the texts alone saves the catalog English for them (no edit recorded)', async () => {
    setLanguage('fr')
    const { wrapper, lib } = await mountAt('plank')
    await edit(wrapper)
    const inputs = wrapper.findAll('form input')
    expect((inputs[0]!.element as HTMLInputElement).value).toBe('Planche')
    expect((wrapper.find('form textarea').element as HTMLTextAreaElement).value).toBe('Tenez la position.')
    // typed and put back: nothing to save
    await inputs[0]!.setValue('Planche 2')
    await inputs[0]!.setValue('Planche')
    const save = wrapper.findAll('button').find((b) => b.text().trim() === 'Enregistrer')!
    expect(save.attributes('disabled')).toBeDefined()
    // only "one side at a time" changed
    await wrapper.find('form [role="switch"]').trigger('click')
    const body = await saveBody(wrapper, lib)
    expect(body).toMatchObject({ name: 'Plank', description: 'Hold.', cues: ['Squeeze glutes'], perSide: true })
    expect(body).not.toHaveProperty('fr')
  })

  it('a text changed in French saves as typed, the others as the catalog English', async () => {
    setLanguage('fr')
    const { wrapper, lib } = await mountAt('plank')
    await edit(wrapper)
    await wrapper.find('form textarea').setValue('Tenez 30 s.')
    const body = await saveBody(wrapper, lib)
    expect(body).toMatchObject({ name: 'Plank', description: 'Tenez 30 s.', cues: ['Squeeze glutes'] })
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

describe('ExerciseView: the editor', () => {
  it('removing a cue removes its own row (stable keys) and keeps focus in the list', async () => {
    const { wrapper } = await mountAt('new')
    for (const text of ['One', 'Two', 'Three']) {
      await wrapper.findAll('button').find((b) => b.text() === 'Add cue')!.trigger('click')
      await flushPromises()
      const inputs = wrapper.findAll('form li input')
      await inputs.at(-1)!.setValue(text)
    }
    const rows = () => wrapper.findAll('form li').map((li) => li.element)
    const [, two, three] = rows()
    const remove = wrapper.findAll('form li button')[0]!
    ;(remove.element as HTMLElement).focus()
    await remove.trigger('click')
    await flushPromises()
    // the rows of Two and Three are the same elements as before: only One's row went
    expect(rows().filter((r) => !r.className.includes('absolute'))).toEqual([two, three])
    expect(wrapper.findAll('form li input').map((i) => (i.element as HTMLInputElement).value).filter(Boolean)).toEqual(['Two', 'Three'])
    expect(document.activeElement).toBe(two!.querySelector('button'))
  })

  it('a new exercise: Discard with nothing typed says Discard and leaves at once', async () => {
    const { wrapper, router } = await mountAt('new')
    expect(wrapper.find('[role="status"]').text()).toBe('Add a name')
    await wrapper.findAll('button').find((b) => b.text() === 'Discard')!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/exercises'))
  })
})
