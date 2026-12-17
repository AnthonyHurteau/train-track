import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import SessionDone from './SessionDone.vue'
import { useLibrary } from '@/stores/library'
import { useTraining } from '@/stores/training'
import { buzz, cue } from '@/lib/haptics'
import { exercise } from '@/__tests__/fixtures'
import type { SessionLog } from '@/lib/types'

vi.mock('@/lib/haptics', () => ({ buzz: vi.fn(), cue: { finish: vi.fn() } }))

const log = (id: string, startedAt: number, press: number, push: number): SessionLog => ({
  id, workoutId: 'w1', workoutKey: 'A', workoutName: 'Push', startedAt, endedAt: startedAt + 1810,
  entries: [
    { exerciseId: 'press', block: 0, sets: [{ round: 1, reps: 10, weightKg: press }] },
    { exerciseId: 'push', block: 0, sets: [{ round: 1, reps: push }] },
  ],
})

describe('SessionDone', () => {
  it('says the numbers at once (they only count up on screen), marks each record, a tap as each lands', async () => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const lib = useLibrary()
    lib.exercises = [exercise('press', { name: 'Floor press' }), exercise('push', { name: 'Push-ups', equipment: 'bodyweight' })]
    const now = log('2', 5000, 10, 12)
    // heavier press than last time: a record; push-ups the same: none
    useTraining().logs = [log('1', 1000, 8, 12), now]
    useTraining().logsAll = true
    const w = mount(SessionDone, { props: { log: now } })
    expect(cue.finish).toHaveBeenCalledOnce()
    // the counting digits are hidden; the value is there from the start
    expect(w.find('.sr-only').text()).toBe('30:10')
    expect(w.text()).toContain('100 kg')
    expect(w.findAll('[data-record]').map((r) => r.text())).toEqual([expect.stringContaining('Floor press')])
    expect(w.find('[data-record]').text()).toContain('a new personal record')
    expect(buzz).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2000)
    expect(buzz).toHaveBeenCalledTimes(1)
    w.unmount()
    vi.useRealTimers()
  })

  it('a record shown later (the whole history came in after the save) still gets its tap', async () => {
    vi.useFakeTimers()
    vi.mocked(buzz).mockClear()
    setActivePinia(createPinia())
    useLibrary().exercises = [exercise('press', { name: 'Floor press' }), exercise('push', { name: 'Push-ups', equipment: 'bodyweight' })]
    const now = log('2', 5000, 10, 12)
    const t = useTraining()
    t.logs = [now]
    const w = mount(SessionDone, { props: { log: now } })
    vi.advanceTimersByTime(2000)
    expect(buzz).not.toHaveBeenCalled()
    t.logs = [log('1', 1000, 8, 12), now]
    await flushPromises()
    expect(w.findAll('[data-record]'), 'older pages still to come: none yet').toHaveLength(0)
    t.logsAll = true
    await flushPromises()
    expect(w.findAll('[data-record]')).toHaveLength(1)
    vi.advanceTimersByTime(2000)
    expect(buzz).toHaveBeenCalledTimes(1)
    w.unmount()
    vi.useRealTimers()
  })
})
