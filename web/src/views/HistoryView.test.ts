import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import HistoryView from './HistoryView.vue'
import LineChart from '@/components/history/LineChart.vue'
import { useLibrary } from '@/stores/library'
import { mockFetch } from '@/__tests__/helpers'
import { exercise } from '@/__tests__/fixtures'
import type { SessionLog } from '@/lib/types'

const Stub = defineComponent({ render: () => null })
let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

const at = (d: number) => new Date(2026, 11, d, 18).getTime() / 1000
const log = (id: string, d: number, key = 'A'): SessionLog => ({
  id, workoutId: 'w', workoutKey: key, workoutName: key === 'A' ? 'Push' : 'Legs', startedAt: at(d), endedAt: at(d) + 2400,
  entries: [{ exerciseId: 'press', block: 0, sets: [{ round: 1, reps: 12, weightKg: 8, difficulty: 3 }] }],
})

async function mountHistory(logs: SessionLog[]) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 11, 12))
  const pinia = createPinia()
  setActivePinia(pinia)
  const lib = useLibrary()
  lib.exercises = [exercise('press', { name: 'Floor press' })]
  lib.loaded = true
  const calls = mockFetch({ status: 200, body: logs })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Stub }, { path: '/exercises/:id', component: Stub }] })
  wrapper = mount(HistoryView, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, calls }
}

describe('HistoryView', () => {
  it('marks session days with the workout key and sums the month', async () => {
    const { wrapper } = await mountHistory([log('2', 10, 'B'), log('1', 8)])
    expect(wrapper.text()).toContain('December 2026')
    const days = wrapper.findAll('button[aria-label*="Dec"]')
    expect(days.map((d) => d.text())).toEqual(['A 8', 'B 10'])
    expect(wrapper.text()).toContain('80minutes')
    expect(wrapper.text()).toContain('2sessions this month')
  })

  it('has the settings menu button', async () => {
    const { wrapper } = await mountHistory([])
    expect(wrapper.find('button[aria-label="Settings"]').exists()).toBe(true)
  })

  it('opens a session and deletes it', async () => {
    const { wrapper } = await mountHistory([log('1', 8)])
    await wrapper.findAll('button').find((b) => b.text().includes('Push'))!.trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('8 kg × 12')
    // difficulty under the reps: three of five pips and its word (the scale starts at 0: 3 = Hard)
    const diff = document.querySelector('[aria-label="Difficulty 3 of 5, Hard"]')!
    expect(diff.textContent).toContain('Hard')
    expect(diff.querySelectorAll('[data-on="true"]')).toHaveLength(3)
    expect(diff.querySelectorAll('[data-on="false"]')).toHaveLength(2)
    expect((diff as HTMLElement).style.getPropertyValue('--dc')).toContain('oklch')
    const calls = mockFetch({ status: 204 })
    const del = () => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Delete'))!
    del().click()
    await flushPromises()
    ;[...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Delete for good'))!.click()
    await flushPromises()
    expect(calls[0]!.url).toBe('/api/logs/1')
    expect(calls[0]!.init.method).toBe('DELETE')
    expect(wrapper.text()).toContain('No sessions this month.')
  })

  it('moves between months, not past this one', async () => {
    const { wrapper } = await mountHistory([])
    expect(wrapper.find('[aria-label="Next month"]').attributes('disabled')).toBeDefined()
    await wrapper.find('[aria-label="Previous month"]').trigger('click')
    expect(wrapper.text()).toContain('November 2026')
  })
})

describe('LineChart', () => {
  it('draws one marker per point, labels the peak and has a data table', () => {
    const points = [{ t: 1, value: 6, label: '6 kg × 12' }, { t: 2, value: 10, label: '10 kg × 8' }, { t: 3, value: 8, label: '8 kg × 12' }]
    const w = mount(LineChart, { props: { points, unit: 'kg', title: 'Top weight' } })
    expect(w.findAll('circle')).toHaveLength(3)
    expect(w.text()).toContain('10 kg')
    expect(w.findAll('table tr')).toHaveLength(4)
    w.unmount()
  })
})
