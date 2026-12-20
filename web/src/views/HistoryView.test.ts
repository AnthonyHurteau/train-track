import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent, nextTick } from 'vue'
import { setLanguage } from '@/lib/i18n'
import HistoryView from './HistoryView.vue'
import LineChart from '@/components/history/LineChart.vue'
import Sparkline from '@/components/history/Sparkline.vue'
import WeeklyVolume from '@/components/history/WeeklyVolume.vue'
import ExerciseProgress from '@/components/history/ExerciseProgress.vue'
import { useTraining } from '@/stores/training'
import { weeklyVolume } from '@/lib/history'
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
const log = (id: string, d: number, key = 'A', kg = 8): SessionLog => ({
  id, workoutId: 'w', workoutKey: key, workoutName: key === 'A' ? 'Push' : 'Legs', startedAt: at(d), endedAt: at(d) + 2400,
  entries: [{ exerciseId: 'press', block: 0, sets: [{ round: 1, reps: 12, weightKg: kg, difficulty: 3 }] }],
})

async function mountHistory(logs: SessionLog[], path = '/') {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 11, 12))
  const pinia = createPinia()
  setActivePinia(pinia)
  const lib = useLibrary()
  lib.exercises = [exercise('press', { name: 'Floor press' })]
  lib.loaded = true
  const calls = mockFetch({ status: 200, body: logs })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Stub }, { path: '/exercises/:id', component: Stub }] })
  await router.push(path)
  wrapper = mount(HistoryView, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, calls, router }
}

describe('HistoryView', () => {
  it('marks session days with the workout key and sums the month', async () => {
    const { wrapper } = await mountHistory([log('2', 10, 'B'), log('1', 8)])
    expect(wrapper.text()).toContain('December 2026')
    const days = wrapper.findAll('button').filter((b) => b.find('.sr-only').exists() && b.classes('aspect-square'))
    // shown: the key and the day; read out: the date and the workout's name
    expect(days.map((d) => [...d.findAll('[aria-hidden="true"]')].map((s) => s.text()).join(' '))).toEqual(['A 8', 'B 10'])
    expect(days[0]!.find('.sr-only').text()).toMatch(/8.*: Push$/)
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
    expect(wrapper.text()).toContain('No sessions yet')
  })

  it('moves between months, not past this one; Next month keeps focus at the end', async () => {
    const { wrapper } = await mountHistory([log('1', 8)])
    const next = () => wrapper.find<HTMLButtonElement>('[aria-label="Next month"]')
    expect(next().attributes('aria-disabled')).toBe('true')
    await wrapper.find('[aria-label="Previous month"]').trigger('click')
    expect(wrapper.text()).toContain('November 2026')
    // back to this month from the keyboard: the button stays focusable (not `disabled`), and does nothing more
    next().element.focus()
    await next().trigger('click')
    expect(wrapper.text()).toContain('December 2026')
    expect(next().attributes('disabled')).toBeUndefined()
    expect(document.activeElement).toBe(next().element)
    await next().trigger('click')
    expect(wrapper.text()).toContain('December 2026')
  })

  it('a day with two sessions offers both, in order; picking one opens it', async () => {
    const later = { ...log('2', 8, 'B'), startedAt: at(8) + 3 * 3600 }
    const { wrapper } = await mountHistory([later, log('1', 8)])
    const day = wrapper.findAll('button').find((b) => b.classes('aspect-square'))!
    expect(day.find('.sr-only').text()).toMatch(/Legs, Push|Legs and Push/)
    await day.trigger('click')
    await flushPromises()
    const dialog = () => document.querySelector('[role="dialog"]')!
    expect(dialog().textContent).toContain('Several sessions that day')
    const rows = [...dialog().querySelectorAll('li button')]
    expect(rows.map((b) => b.textContent!.includes('Push') ? 'Push' : 'Legs')).toEqual(['Push', 'Legs'])
    ;(rows[1] as HTMLElement).click()
    await flushPromises()
    await vi.waitFor(() => expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1))
    expect(dialog().textContent).toContain('B · Legs')
    expect(dialog().textContent).toContain('Delete session')
  })
})

describe('HistoryView progress', () => {
  it('opens on the calendar; the Progress tab goes in the URL', async () => {
    const { wrapper, router } = await mountHistory([log('1', 8)])
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map((t) => [t.text(), t.attributes('aria-selected')])).toEqual([['Calendar', 'true'], ['Progress', 'false']])
    await tabs[1]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.tab).toBe('progress')
    expect(wrapper.findAll('[role="tab"]')[1]!.attributes('aria-selected')).toBe('true')
  })

  it('lists exercises with their latest change and links to the exercise page', async () => {
    const { wrapper } = await mountHistory([log('3', 10, 'A', 10), log('2', 3, 'A', 9), log('1', 1, 'A', 8)], '/?tab=progress')
    const row = wrapper.find('[data-progress-row]')
    expect(row.attributes('href')).toBe('/exercises/press#progress')
    expect(row.text()).toContain('Floor press')
    expect(row.text()).toContain('+2 kg in 9 days')
    expect(row.text()).toContain('10 kg × 12')
    expect(row.find('circle').exists()).toBe(true)
    expect(wrapper.text()).toContain('Weekly volume')
  })

  it('a first session has no trend yet', async () => {
    const { wrapper } = await mountHistory([log('1', 8)], '/?tab=progress')
    expect(wrapper.find('[data-progress-row]').text()).toMatch(/First time (8 Dec|Dec 8)/)
    expect(wrapper.find('[data-progress-row] circle').exists()).toBe(false)
  })

  it('shows six exercises, then all of them on request', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    const many: SessionLog = { ...log('1', 8), entries: ids.map((id) => ({ exerciseId: id, block: 0, sets: [{ round: 1, reps: 10 }] })) }
    const { wrapper } = await mountHistory([many], '/?tab=progress')
    useLibrary().exercises = ids.map((id) => exercise(id))
    await flushPromises()
    expect(wrapper.findAll('[data-progress-row]')).toHaveLength(6)
    const more = wrapper.find('[data-show-all]')
    expect(more.text()).toContain('Show all 8 exercises')
    await more.trigger('click')
    expect(wrapper.findAll('[data-progress-row]')).toHaveLength(8)
    expect(more.text()).toContain('Show fewer')
    expect(more.attributes('aria-expanded')).toBe('true')
  })

  it('says what to do with no sessions', async () => {
    const { wrapper } = await mountHistory([], '/?tab=progress')
    expect(wrapper.text()).toContain('Your progress starts here')
  })

  it('the empty states offer the next workout, or the one in progress', async () => {
    const { wrapper } = await mountHistory([])
    const lib = useLibrary()
    const t = useTraining()
    lib.workouts = [{ id: 'a', key: 'A', name: 'Push', blocks: [], addons: [], createdAt: 0, updatedAt: 0 } as never]
    lib.rotations = { active: 'main', rotations: [{ id: 'main', name: 'Main', order: ['a'], pointer: 0 }] } as never
    await flushPromises()
    expect(wrapper.text()).toContain('Start A · Push')
    t.start('a')
    await flushPromises()
    expect(wrapper.text()).toContain('Resume A · Push')
  })

  it('a month with no sessions, when there are others, just says so', async () => {
    const { wrapper } = await mountHistory([log('1', 8)])
    await wrapper.find('[aria-label="Previous month"]').trigger('click')
    await flushPromises()
    const month = new Date(2026, 10, 1).toLocaleDateString(undefined, { month: 'long' })
    expect(wrapper.text()).toContain(`No sessions in ${month}.`)
    expect(wrapper.text()).not.toContain('No sessions yet')
  })
})

describe('ExerciseProgress', () => {
  const day = (d: number, kg: number, reps: number): SessionLog => ({
    id: String(d), workoutId: 'w', workoutKey: 'A', workoutName: 'Push', startedAt: new Date(2026, 11, d, 18).getTime() / 1000, endedAt: 0,
    entries: [{ exerciseId: 'press', block: 0, sets: [{ round: 1, reps, weightKg: kg }, { round: 2, reps, weightKg: kg }] }],
  })
  function mountProgress(ex = exercise('press')) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const t = useTraining()
    t.logs = [day(10, 10, 10), day(1, 8, 12)]
    t.logsLoaded = true
    return mount(ExerciseProgress, { props: { exercise: ex }, global: { plugins: [pinia] } })
  }

  it('dumbbell work switches between weight, reps and volume, each with its latest change', async () => {
    const w = mountProgress()
    expect(w.findAll('[role="radio"]').map((r) => r.text())).toEqual(['Weight', 'Reps', 'Volume'])
    expect(w.find('[data-latest]').text()).toBe('10 kg')
    expect(w.find('[data-trend]').text()).toBe('+2 kg in 9 days')
    await w.findAll('[role="radio"]')[1]!.trigger('click')
    expect(w.find('[data-latest]').text()).toBe('10 reps')
    expect(w.find('[data-trend]').text()).toBe('−2 reps in 9 days')
    await w.findAll('[role="radio"]')[2]!.trigger('click')
    expect(w.find('[data-latest]').text()).toBe('200 kg')
    expect(w.find('[data-trend]').text()).toBe('+8 kg in 9 days')
    expect(w.find('table').text()).toContain('192 kg total')
    expect(w.find('section').attributes('id')).toBe('progress')
    w.unmount()
  })

  it('bodyweight work has one chart and no switch', () => {
    const w = mountProgress(exercise('press', { equipment: 'bodyweight' }))
    expect(w.find('[role="radiogroup"]').exists()).toBe(false)
    expect(w.find('[data-latest]').text()).toBe('10 reps')
    w.unmount()
  })
})

describe('WeeklyVolume', () => {
  const at = (d: number, sets: { reps?: number; weightKg?: number }[]): SessionLog => ({
    id: String(d), workoutId: 'w', workoutKey: 'A', workoutName: 'Push', startedAt: new Date(2026, 11, d, 18).getTime() / 1000,
    endedAt: 0, entries: [{ exerciseId: 'x', block: 0, sets: sets.map((s, i) => ({ round: i + 1, ...s })) }],
  })
  const now = new Date(2026, 11, 11)

  it('bars for weeks with work, this week up top against last week, a data table', () => {
    const weeks = weeklyVolume([at(10, [{ reps: 10, weightKg: 15 }]), at(2, [{ reps: 10, weightKg: 10 }])], 8, now)
    const w = mount(WeeklyVolume, { props: { weeks } })
    expect(w.findAll('[data-bar]')).toHaveLength(2)
    expect(w.text()).toContain('150 kg')
    expect(w.find('[data-change]').text()).toContain('+50%')
    expect(w.findAll('table tr')).toHaveLength(9)
    w.unmount()
  })

  it("labels a peak past a thousand kg short, the language's way", () => {
    const weeks = weeklyVolume([at(10, [{ reps: 10, weightKg: 123.4 }])], 8, now)
    const w = mount(WeeklyVolume, { props: { weeks } })
    expect(w.find('svg text.font-semibold').text()).toBe('1.2K')
    setLanguage('fr')
    return nextTick().then(() => {
      expect(w.find('svg text.font-semibold').text()).toBe('1,2\u00a0k')
      w.unmount()
    })
  })

  it('counts sets when nothing carried weight', () => {
    const weeks = weeklyVolume([at(10, [{ reps: 10 }, { reps: 12 }])], 8, now)
    const w = mount(WeeklyVolume, { props: { weeks } })
    expect(w.text()).toContain('2 sets')
    expect(w.find('[data-change]').exists()).toBe(false)
    w.unmount()
  })
})

describe('Sparkline', () => {
  it('draws from two values up, hidden from screen readers', () => {
    expect(mount(Sparkline, { props: { values: [5] } }).find('svg').exists()).toBe(false)
    const w = mount(Sparkline, { props: { values: [5, 6, 6] } })
    expect(w.find('svg').attributes('aria-hidden')).toBe('true')
    expect(w.findAll('circle')).toHaveLength(1)
    w.unmount()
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
