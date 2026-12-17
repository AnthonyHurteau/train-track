import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import SessionSheet from './SessionSheet.vue'
import { useLibrary } from '@/stores/library'
import { mockFetch } from '@/__tests__/helpers'
import { exercise } from '@/__tests__/fixtures'
import type { SessionLog } from '@/lib/types'

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
})

const log = (id: string): SessionLog => ({
  id, workoutId: 'w1', workoutKey: 'A', workoutName: 'Push', startedAt: Number(id), endedAt: Number(id) + 1800,
  entries: [{ exerciseId: 'press', block: 0, sets: [{ round: 1, reps: 10, weightKg: 8 }] }],
})
const buttonWith = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!
const click = async (text: string) => {
  buttonWith(text).click()
  await flushPromises()
}

describe('SessionSheet', () => {
  it("a failed delete says so; another session's sheet starts without it", async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    useLibrary().exercises = [exercise('press', { name: 'Floor press' })]
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)', component: defineComponent({ render: () => null }) }] })
    wrapper = mount(SessionSheet, { props: { log: log('1000') }, global: { plugins: [pinia, router] }, attachTo: document.body })
    await flushPromises()
    mockFetch({ status: 500 })
    await click('Delete session')
    await click('Delete for good')
    await expect.poll(() => document.querySelector('[role="alert"]')?.textContent).toBe('Could not delete this session.')

    await wrapper.setProps({ log: log('2000') })
    await flushPromises()
    expect(document.querySelector('[role="alert"]')).toBeNull()
    expect(buttonWith('Delete session')).toBeDefined()
  })
})
