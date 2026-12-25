import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import SessionView from './SessionView.vue'
import TimedSet from '@/components/session/TimedSet.vue'
import DifficultySlider from '@/components/session/DifficultySlider.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { mockFetch } from '@/__tests__/helpers'
import { block, exercise, workout, rotations } from '@/__tests__/fixtures'

// the session template calls blockLabel on each render: counting its calls counts the screen's renders
const renders = vi.hoisted(() => ({ blockLabel: 0 }))
vi.mock('@/lib/format', async (importOriginal) => {
  const m = await importOriginal<typeof import('@/lib/format')>()
  return { ...m, blockLabel: (...a: Parameters<typeof m.blockLabel>) => (renders.blockLabel++, m.blockLabel(...a)) }
})

const Stub = defineComponent({ render: () => null })
const INV = { handleKg: 1.6, collarsKg: 0.4, dumbbells: 2, plates: [{ kg: 2, count: 4 }, { kg: 1, count: 8 }] }
const LAST = {
  id: '1', workoutId: 'w1', workoutKey: 'A', workoutName: 'Push', startedAt: 1, endedAt: 2,
  entries: [{ exerciseId: 'press', block: 0, sets: [{ round: 1, reps: 13, weightKg: 8, platesPerSide: [2, 1], difficulty: 4 }] }],
}
let wrapper: VueWrapper | undefined

async function mountSession(blocks = [block(['press', 'push'], { rounds: 2, restSec: 60 })], opts: { slowLogs?: boolean; prepare?: (t: ReturnType<typeof useTraining>) => void; fetch?: (url: string) => unknown } = {}) {
  localStorage.clear()
  const pinia = createPinia()
  setActivePinia(pinia)
  const lib = useLibrary()
  lib.exercises = [exercise('press', { name: 'Floor press' }), exercise('push', { name: 'Push-ups', equipment: 'bodyweight' })]
  lib.workouts = [workout(blocks, { id: 'w1', name: 'Push' })]
  lib.rotations = rotations(['w1'])
  lib.loaded = true
  const t = useTraining()
  t.start('w1')
  opts.prepare?.(t)
  const calls = mockFetch({ status: 200, body: [LAST] }, { status: 200, body: INV })
  // the history answers when the test says (the inventory at once)
  let answerLogs = () => {}
  if (opts.slowLogs) {
    const gate = new Promise<void>((r) => (answerLogs = r))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/logs')) await gate
      return new Response(JSON.stringify(url.includes('/logs') ? [LAST] : INV), { status: 200 })
    }))
  }
  if (opts.fetch) vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(opts.fetch!(url)), { status: 200 })))
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Stub }, { path: '/session', component: SessionView }] })
  await router.push('/session')
  wrapper = mount(SessionView, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, t, calls, router, answerLogs }
}

const button = (w: VueWrapper, text: string) => {
  // the log button says "Logged" for a moment after each set
  if (text === 'Log set') return w.find('button[data-log]')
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

  it("shows the coach's hint and takes its weight", async () => {
    const press = { exerciseId: 'press', repMin: 10, repMax: 12, hint: { text: 'Go up: slow on the way down', weightKg: 10, since: 5 } }
    const { wrapper, t } = await mountSession([{ ...block(['press']), items: [press] }])
    expect(wrapper.text()).toContain('From the coach')
    expect(wrapper.text()).toContain('Go up: slow on the way down')
    await button(wrapper, 'Use 10 kg').trigger('click')
    await button(wrapper, 'Log set').trigger('click')
    expect(t.active!.done[0]).toMatchObject({ weightKg: 10, reps: 10 })
  })

  it('logs sets, rests after the round, and moves through the workout', async () => {
    const { wrapper, t } = await mountSession()
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(t.active!.done[0]).toMatchObject({ round: 1, reps: 13, weightKg: 8, platesPerSide: [2, 1], difficulty: 4 })
    expect(wrapper.find('h1').text()).toBe('Push-ups')
    // Bodyweight: no weight picker.
    expect(wrapper.find('[aria-label="Weight"]').exists()).toBe(false)

    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    const rest = document.querySelector('[aria-label="Rest"]')
    expect(rest?.querySelector('#up-next-title')?.textContent?.trim()).toBe('Up next · Superset')
    // which round of the superset comes after the rest
    expect(rest?.querySelector('[data-round]')?.textContent).toContain('Round 2 of 2')
    const rows = [...rest!.querySelectorAll('button[data-step]')].map((b) => b.textContent?.trim())
    expect(rows).toEqual(['1How to: Floor press10–12 reps · 8 kg last time', '2How to: Push-ups10–12 reps'])
    ;(document.querySelectorAll('[aria-label="Rest"] button')[2] as HTMLButtonElement).click()
    await flushPromises()
    expect(t.active!.restUntil).toBeNull()
    expect(wrapper.text()).toContain('Round 2 of 2')
  })

  it('says each set and the rest to screen readers; the rest takes focus, the set behind it is inert', async () => {
    const { wrapper } = await mountSession()
    const live = () => wrapper.find('p[aria-live="polite"]').text()
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(live()).toBe('Push-ups: 10–12 reps, round 1 of 2.')
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(live()).toBe('Rest, 1:00. Next: Floor press, Push-ups.')
    const rest = document.querySelector('[aria-label="Rest"]')!
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Skip the rest')
    expect(wrapper.find('footer').attributes('inert')).toBeDefined()
    ;(rest.querySelector('button[aria-label="Skip the rest"]') as HTMLButtonElement).click()
    await flushPromises()
    expect(live()).toBe('Floor press: 10–12 reps, round 2 of 2.')
    expect(wrapper.find('footer').attributes('inert')).toBeUndefined()
    expect(document.activeElement?.textContent).toBe('Floor press')
  })

  it("moving an exercise up in the edit sheet keeps focus on its button (the block isn't remounted)", async () => {
    const { wrapper } = await mountSession()
    await button(wrapper, 'Edit this session').trigger('click')
    await flushPromises()
    const sheet = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)!
    const up = sheet().querySelector<HTMLButtonElement>('[aria-label="Move Push-ups up"]')!
    up.focus()
    up.click()
    await flushPromises()
    expect(document.activeElement).toBe(up)
    expect(up.isConnected).toBe(true)
    expect(up.getAttribute('aria-disabled')).toBe('true')
  })

  it('the 1 s clock re-renders only the elapsed time, not the session screen', async () => {
    vi.useFakeTimers()
    try {
      localStorage.clear()
      const pinia = createPinia()
      setActivePinia(pinia)
      const lib = useLibrary()
      lib.exercises = [exercise('press', { name: 'Floor press' })]
      lib.workouts = [workout([block(['press'])], { id: 'w1', name: 'Push' })]
      lib.rotations = rotations(['w1'])
      lib.loaded = true
      useTraining().start('w1')
      mockFetch({ status: 200, body: [] }, { status: 200, body: INV })
      const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Stub }, { path: '/session', component: SessionView }] })
      await router.push('/session')
      wrapper = mount(SessionView, { global: { plugins: [pinia, router] }, attachTo: document.body })
      await vi.advanceTimersByTimeAsync(1000)
      const before = renders.blockLabel
      const clock = () => wrapper!.find('header .tabular').text()
      const shown = clock()
      await vi.advanceTimersByTimeAsync(5000)
      expect(clock()).not.toBe(shown)
      // the session's template (block label, targets) wasn't rendered again
      expect(renders.blockLabel).toBe(before)
    } finally {
      vi.useRealTimers()
    }
  })

  it('logging a set: a double tap, the button says Logged for a moment, then Log set again', async () => {
    const vibrate = vi.fn()
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    try {
      const { wrapper } = await mountSession()
      vi.useFakeTimers()
      await button(wrapper, 'Log set').trigger('click')
      await flushPromises()
      expect(vibrate).toHaveBeenCalledWith([14, 45, 22])
      expect(wrapper.find('button[data-log]').text()).toContain('Logged')
      expect(wrapper.find('button[data-log]').classes()).toContain('logged-sweep')
      // a second log within the moment replays the sweep (another animation name)
      await button(wrapper, 'Log set').trigger('click')
      await flushPromises()
      expect(wrapper.find('button[data-log]').classes()).toContain('logged-sweep-b')
      vi.advanceTimersByTime(700)
      await flushPromises()
      expect(wrapper.find('button[data-log]').text()).toContain('Log set')
      expect(wrapper.find('button[data-log]').text()).not.toContain('Logged')
    } finally {
      vi.useRealTimers()
      delete (navigator as { vibrate?: unknown }).vibrate
    }
  })

  it('a timed set that runs out waits for its difficulty and a tap on Log (no auto-log)', async () => {
    const plank = block(['push'], { rounds: 2, restSec: 60 })
    plank.items[0] = { exerciseId: 'push', durationSec: 30 }
    const { wrapper, t } = await mountSession([plank])
    const live = () => wrapper.find('p[aria-live="polite"]').text()
    vi.useFakeTimers()
    try {
      wrapper.findComponent(TimedSet).vm.$emit('done', 30)
      await flushPromises()
      vi.advanceTimersByTime(5000)
      await flushPromises()
      expect(t.active!.index).toBe(0)
      expect(t.active!.done[0]).toBeUndefined()
      expect(live()).toBe("Time's up. Rate the difficulty, then log the set.")
      expect(wrapper.find('[data-ready]').exists()).toBe(true)
      wrapper.findComponent(DifficultySlider).vm.$emit('update:modelValue', 5)
      await button(wrapper, 'Log set').trigger('click')
      await flushPromises()
      expect(t.active!.done[0]).toMatchObject({ durationSec: 30, difficulty: 5 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('a timed dumbbell set logs its weight, and starts from it next time; a timed bodyweight one has none', async () => {
    const hold = block(['press', 'push'], { rounds: 1, restSec: 0 })
    hold.items = [{ exerciseId: 'press', durationSec: 40 }, { exerciseId: 'push', durationSec: 40 }]
    const first = await mountSession([hold])
    expect(first.wrapper.findComponent(TimedSet).exists()).toBe(true)
    await first.wrapper.find('[role="radio"][aria-label="6 kg"]').trigger('click')
    await button(first.wrapper, 'Log set').trigger('click')
    await flushPromises()
    const set = { ...first.t.active!.done[0]! }
    expect(set).toMatchObject({ durationSec: 40, weightKg: 6, platesPerSide: [2] })
    expect(set.reps).toBeUndefined()
    expect(first.wrapper.find('h1').text()).toBe('Push-ups')
    expect(first.wrapper.find('[role="radiogroup"][aria-label="Weight"]').exists()).toBe(false)
    first.wrapper.unmount()

    const log = { ...LAST, id: '2', startedAt: 3, endedAt: 4, entries: [{ exerciseId: 'press', block: 0, sets: [set] }] }
    const again = await mountSession([hold], { fetch: (url) => (url.includes('/logs') ? [log] : INV) })
    expect(again.wrapper.text()).toContain('Last time: 6 kg × 0:40')
    await button(again.wrapper, 'Log set').trigger('click')
    expect(again.t.active!.done[0]).toEqual(set)
  })

  it('shows the next exercise of the superset, and the whole session in a sheet', async () => {
    const { wrapper } = await mountSession()
    const next = wrapper.find('button[data-next]')
    expect(next.text()).toBe('NextPush-ups · 10–12 reps')
    await next.trigger('click')
    await flushPromises()
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.querySelector('h2')?.textContent).toBe('This session')
    const rows = [...dialog.querySelectorAll('button[data-uid]')]
    expect(rows.map((r) => r.textContent?.trim())).toEqual(['How to: Floor pressNow10–12 reps · 8 kg last time', 'How to: Push-upsNext10–12 reps'])
    ;(rows[1] as HTMLButtonElement).click()
    await flushPromises()
    expect(dialog.querySelector('h2')?.textContent).toBe('Push-ups')
    const back = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('The plan'))!
    back.click()
    await flushPromises()
    expect(dialog.querySelectorAll('button[data-uid]')).toHaveLength(2)
  })

  it('no next line on the last exercise of the round', async () => {
    const { wrapper } = await mountSession()
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(wrapper.find('button[data-next]').exists()).toBe(false)
  })

  it('a rest that runs out says "Go", then ends; the Log button pulses once, not again after the next log', async () => {
    const { wrapper, t } = await mountSession()
    await button(wrapper, 'Log set').trigger('click')
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    t.active!.restUntil = Date.now()
    await vi.waitFor(() => expect(document.querySelector('[aria-label="Rest"] [data-go]')).not.toBeNull())
    expect(t.active!.restUntil).not.toBeNull() // "Go" holds a moment before the set
    await vi.waitFor(() => expect(t.active!.restUntil).toBeNull(), { timeout: 2000 })
    await flushPromises()
    expect(wrapper.find('[data-ready]').exists()).toBe(true)
    await button(wrapper, 'Log set').trigger('click')
    await new Promise((r) => setTimeout(r, 700)) // past the "Logged" moment
    expect(wrapper.find('[data-ready]').exists()).toBe(false)
  })

  it('the set sliding out is out of reach at once: one h1 for screen readers, not two', async () => {
    const { wrapper } = await mountSession()
    const leaving = wrapper.find('h1').element.closest('section') as HTMLElement
    await button(wrapper, 'Skip this set').trigger('click')
    // the leaving set (still in the page while it slides out, in a browser) is hidden and inert
    expect([leaving.getAttribute('aria-hidden'), leaving.inert]).toEqual(['true', true])
    const reachable = [...document.querySelectorAll('main h1')].filter((h) => !h.closest('[aria-hidden="true"], [inert]'))
    expect(reachable.map((h) => h.textContent?.trim())).toEqual(['Push-ups'])
    expect(wrapper.find('h1').element.closest('section')!.inert).toBe(false)
  })

  it('rests between blocks too, and says a new block comes', async () => {
    const { wrapper, t } = await mountSession([block(['press'], { rounds: 1, restAfterSec: 45 }), block(['push'], { rounds: 1 })])
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(t.active!.restTotal).toBe(45)
    const rest = document.querySelector('[aria-label="Rest"]')
    expect(rest?.querySelector('#up-next-title')?.textContent?.trim()).toBe('Next block · Straight sets')
    // one round: no round line
    expect(rest?.querySelector('[data-round]')).toBeNull()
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

  it('edits this session from the Edit button: swap (same muscles first), reorder, rounds, remove', async () => {
    const { wrapper, t } = await mountSession()
    const lib = useLibrary()
    lib.exercises.push(exercise('dip', { name: 'Bench dip', muscles: { main: ['triceps', 'chest'], helps: [] } }), exercise('row', { name: 'Row', muscles: { main: ['lats'], helps: [] } }))
    const saved = JSON.stringify(lib.workouts)
    await button(wrapper, 'Edit this session').trigger('click')
    await flushPromises()
    const sheet = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)!
    const press = (label: string) => {
      const b = [...sheet().querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === label || x.textContent?.trim() === label)
      if (!b) throw new Error(`no "${label}"`)
      b.click()
      return flushPromises()
    }
    expect(sheet().textContent).toContain('Edit this session')

    await press('Swap Floor press')
    expect(sheet().querySelector('h2')?.textContent).toBe('Instead of Floor press')
    const names = [...sheet().querySelectorAll('ul button .font-medium')].map((n) => n.textContent)
    expect(names[0]).toBe('Bench dip') // shares chest
    expect(names).not.toContain('Floor press')
    ;[...sheet().querySelectorAll<HTMLButtonElement>('ul button')].find((b) => b.textContent?.includes('Bench dip'))!.click()
    await flushPromises()
    expect(wrapper.find('h1').text()).toBe('Bench dip') // the current step, swapped

    await press('Move Push-ups up')
    expect(wrapper.find('h1').text()).toBe('Push-ups')
    await press('One round more')
    expect(t.steps).toHaveLength(6)
    expect(wrapper.text()).toContain('Round 1 of 3')
    await press('Remove Bench dip')
    expect(t.steps.map((s) => s.exerciseId)).toEqual(['push', 'push', 'push'])
    // removing the last one left would end the session: refused, with how to stop instead
    await press('Remove Push-ups')
    expect(sheet().textContent).toContain('Finish and save now')
    expect(t.steps).toHaveLength(3)

    expect(JSON.stringify(lib.workouts)).toBe(saved)
    expect(wrapper.find('button[aria-label="Edit this session"] .bg-accent').exists()).toBe(true) // edited
  })

  it('a history that comes in late fills an untouched set, but keeps one already changed', async () => {
    const late = await mountSession(undefined, { slowLogs: true })
    expect(late.wrapper.find('output').text()).not.toBe('13')
    late.answerLogs()
    await vi.waitFor(() => expect(late.t.logsLoaded).toBe(true))
    await flushPromises()
    expect(late.wrapper.find('output').text(), 'untouched: last time\'s numbers').toBe('13')
    late.wrapper.unmount()

    const { wrapper, t, answerLogs } = await mountSession(undefined, { slowLogs: true })
    const before = Number(wrapper.find('output').text())
    await button(wrapper, 'Increase Reps').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    answerLogs()
    await vi.waitFor(() => expect(t.logsLoaded).toBe(true))
    await flushPromises()
    expect(Number(wrapper.find('output').text())).toBe(before + 1)
  })

  it('back to a logged set shows what was logged (a copy: editing it changes nothing logged yet)', async () => {
    const { wrapper, t } = await mountSession()
    await button(wrapper, 'Increase Reps').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    const reps = wrapper.find('output').text()
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(wrapper.find('h1').text()).toBe('Push-ups')
    await button(wrapper, 'Previous set').trigger('click')
    await flushPromises()
    expect([wrapper.find('h1').text(), wrapper.find('output').text()]).toEqual(['Floor press', reps])
    await button(wrapper, 'Increase Reps').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(t.active!.done[0]!.reps).toBe(Number(reps))
  })

  it('an edit that only moves the current set keeps what was entered', async () => {
    const { wrapper, t } = await mountSession()
    await button(wrapper, 'Log set').trigger('click') // press 1 → now push-ups 1, step 2
    await flushPromises()
    const before = wrapper.find('output').text()
    await button(wrapper, 'Increase Reps').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    const reps = wrapper.find('output').text()
    expect(Number(reps)).toBe(Number(before) + 1)
    const e = t.editor!
    expect(t.applyEdit(e.move(0, t.step!.uid, -1))).toBe(true) // push-ups before press: now step 1
    await flushPromises()
    expect([t.active!.index, wrapper.find('h1').text(), wrapper.find('output').text()]).toEqual([0, 'Push-ups', reps])
  })

  it('the rest says the weight the next set opens at: last time’s, or the one changed today', async () => {
    const plan = [block(['press'], { rounds: 3, restSec: 60 })]
    const { wrapper, t } = await mountSession(plan)
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('8 kg last time')
    t.endRest()
    await flushPromises()
    await wrapper.find('[role="radio"][aria-label="6 kg"]').trigger('click')
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain(' · 6 kg')
    expect(document.body.textContent).not.toContain('8 kg last time')
  })

  it('no weight at all: logged as such, said for the next round, the hands empty in the how-to', async () => {
    const { wrapper, t } = await mountSession([block(['press'], { rounds: 2, restSec: 60 })])
    await wrapper.find('[role="radio"][aria-label="No weight"]').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'ExerciseHowTo' }).props('noWeight')).toBe(true)
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(t.active!.done[0]).toMatchObject({ weightKg: 0, platesPerSide: [] })
    expect(document.body.textContent).toContain(' · No weight')
    t.endRest()
    await flushPromises()
    expect(wrapper.find('[role="radio"][aria-checked="true"]').attributes('aria-label')).toBe('No weight')
  })

  it('next time, every round starts from what was logged: reps, weight, plates and difficulty', async () => {
    const plan = [block(['press'], { rounds: 3, restSec: 0 })]
    const first = await mountSession(plan)
    const change = async (kg: string, difficulty: number) => {
      await first.wrapper.find(`[role="radio"][aria-label="${kg} kg"]`).trigger('click')
      first.wrapper.findComponent(DifficultySlider).vm.$emit('update:modelValue', difficulty)
      await flushPromises()
    }
    await change('6', 2)
    await button(first.wrapper, 'Log set').trigger('click')
    await flushPromises()
    // round 2 follows the weight changed in round 1 (last time: 8 kg)
    expect(first.wrapper.find('[role="radio"][aria-checked="true"]').attributes('aria-label')).toBe('6 kg')
    await change('4', 5)
    await button(first.wrapper, 'Log set').trigger('click')
    await flushPromises()
    await button(first.wrapper, 'Log set').trigger('click')
    const sets = Object.values(first.t.active!.done).map((x) => ({ ...x }))
    expect(sets.map((x) => [x.weightKg, x.difficulty])).toEqual([[6, 2], [4, 5], [4, 5]])
    first.wrapper.unmount()

    const log = { ...LAST, id: '2', startedAt: 3, endedAt: 4, entries: [{ exerciseId: 'press', block: 0, sets }] }
    const again = await mountSession(plan, { fetch: (url) => (url.includes('/logs') ? [log, LAST] : INV) })
    for (let i = 0; i < 3; i++) {
      await button(again.wrapper, 'Log set').trigger('click')
      await flushPromises()
    }
    expect(Object.values(again.t.active?.done ?? {})).toEqual(sets)
  })

  it('saves at the end and shows the summary', async () => {
    const { wrapper, t, calls } = await mountSession()
    t.active!.done = { 0: { round: 1, reps: 10, weightKg: 8 }, 1: { round: 1, reps: 20 }, 2: { round: 2, reps: 9, weightKg: 8 } }
    t.active!.index = 3
    t.active!.restUntil = null
    await flushPromises()
    const saved = { ...LAST, id: '2', entries: [{ exerciseId: 'press', block: 0, sets: [{ round: 1, reps: 10, weightKg: 8 }, { round: 2, reps: 9, weightKg: 8 }] }] }
    const status = wrapper.find('[role="status"]').element // in place before it says anything
    const post = mockFetch({ status: 201, body: { log: saved, rotations: rotations(['w1']) } })
    await button(wrapper, 'Skip this set').trigger('click')
    await vi.waitFor(() => expect(t.active).toBeNull())
    await flushPromises()
    expect(wrapper.text()).toContain('Workout done')
    expect(wrapper.text()).toContain('152 kg')
    expect(calls.length).toBe(2)
    expect(post.map((c) => [c.init.method, c.url])).toEqual([['POST', '/api/logs?advance=true']])
    expect(JSON.parse(String(post[0]!.init.body)).entries[0].sets).toHaveLength(2)
    expect(wrapper.find('[role="status"]').element).toBe(status)
    expect(document.activeElement).toBe(wrapper.find('h1').element) // the done screen's title, said first
  })

  it('an add-on started from the done screen glints from its first set on', async () => {
    // the screen opens on a session at its end (a reload there): it saves, then the add-on starts at set 1
    const { wrapper, t } = await mountSession(undefined, {
      prepare: (t) => {
        const lib = useLibrary()
        lib.workouts = [{ ...lib.workouts[0]!, addons: ['w2'] }, workout([block(['push'], { rounds: 3, restSec: 0 })], { id: 'w2', key: 'C', name: 'Core' })]
        t.active!.done = { 0: { round: 1, reps: 10, weightKg: 8 }, 1: { round: 1, reps: 20 }, 2: { round: 2, reps: 9, weightKg: 8 }, 3: { round: 2, reps: 20 } }
        t.active!.index = 4
      },
      fetch: (url) => (url.includes('advance') ? { log: { ...LAST, id: '2' }, rotations: rotations(['w1']) } : url.includes('/logs') ? [LAST] : INV),
    })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Workout done'))
    const addon = wrapper.findAll('button').find((b) => b.text().includes('Core'))!
    await addon.trigger('click')
    await flushPromises()
    expect(t.active?.workoutId).toBe('w2')
    const glint = () => wrapper.find('[role="progressbar"] span[aria-hidden="true"]')
    expect(glint().exists()).toBe(false)
    await button(wrapper, 'Log set').trigger('click')
    await flushPromises()
    expect(t.active?.index).toBe(1)
    expect(glint().exists(), 'the bar moved on: a glint').toBe(true)
  })
})
