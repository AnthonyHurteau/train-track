import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import ExercisesView from './ExercisesView.vue'
import { useLibrary } from '@/stores/library'
import { exercise } from '@/__tests__/fixtures'
import { setLanguage } from '@/lib/i18n'

const Stub = defineComponent({ render: () => null })
let wrapper: VueWrapper | undefined

async function mountList() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const lib = useLibrary()
  // as the API sorts them: by the stored (English) name
  lib.exercises = [
    exercise('lateral-raise', { name: 'Lateral raise', builtIn: true, fr: { name: 'Élévations latérales' } }),
    exercise('plank', { name: 'Plank', builtIn: true, fr: { name: 'Planche' } }),
    exercise('push-up', { name: 'Push-ups', builtIn: true, fr: { name: 'Pompes' } }),
    exercise('abc123', { name: 'Wall sit' }),
  ]
  lib.loaded = true
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)*', component: Stub }] })
  wrapper = mount(ExercisesView, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}
const names = (w: VueWrapper) => w.findAll('li .truncate.font-medium').map((n) => n.text())

afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
})

describe('ExercisesView: language', () => {
  it('lists built-ins by their English name in English', async () => {
    const w = await mountList()
    expect(names(w)).toEqual(['Lateral raise', 'Plank', 'Push-ups', 'Wall sit'])
  })

  it('in French: French names, in French order, found by the French or the English', async () => {
    setLanguage('fr')
    const w = await mountList()
    expect(names(w)).toEqual(['Élévations latérales', 'Planche', 'Pompes', 'Wall sit'])
    await w.find('input').setValue('elevation')
    expect(names(w)).toEqual(['Élévations latérales'])
    await w.find('input').setValue('push')
    expect(names(w)).toEqual(['Pompes'])
  })
})
