import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import ExerciseAnimation from './ExerciseAnimation.vue'
import { BUILT_IN } from '@/animations'
import { setLanguage } from '@/lib/i18n'

// in view, and motion as the test says (happy-dom has no IntersectionObserver or media queries)
const motion = vi.hoisted(() => ({ reduce: false }))
vi.mock('@vueuse/core', async (importOriginal) => {
  const m = await importOriginal<typeof import('@vueuse/core')>()
  return { ...m, useElementVisibility: () => ref(true), usePreferredReducedMotion: () => ref(motion.reduce ? 'reduce' : 'no-preference') }
})

afterEach(() => {
  vi.useRealTimers()
  motion.reduce = false
})

const TEMPO = { down: 2, pauseBottom: 0.5, up: 1, pauseTop: 1 }
type Frame = { phase: string; phaseT: number; repT: number }

describe('ExerciseAnimation', () => {
  it('paused, then played: it goes on from where it stopped (the paused time does not count)', async () => {
    vi.useFakeTimers()
    const w = mount(ExerciseAnimation, { props: { spec: BUILT_IN['biceps-curl']!, tempo: TEMPO } })
    const frame = () => (w.vm as unknown as { frame: Frame }).frame
    await vi.advanceTimersByTimeAsync(1200)
    await w.find('button').trigger('click')
    const before = { ...frame() }
    expect(w.find('button').attributes('aria-label')).toBe('Play animation')
    // 1.7 s paused: a third of the way through another phase if it counted
    await vi.advanceTimersByTimeAsync(1700)
    await w.find('button').trigger('click')
    await vi.advanceTimersByTimeAsync(16)
    expect(frame().phase).toBe(before.phase)
    expect(Math.abs(frame().repT - before.repT)).toBeLessThan(0.02)
    w.unmount()
  })

  it('under reduced motion the figure holds still, with no play/pause button that would do nothing', () => {
    motion.reduce = true
    const w = mount(ExerciseAnimation, { props: { spec: BUILT_IN['biceps-curl']!, tempo: TEMPO } })
    expect(w.find('button').exists()).toBe(false)
    expect(w.find('svg').exists()).toBe(true)
    w.unmount()
  })

  it("the tempo bars write seconds the language's way", async () => {
    const w = mount(ExerciseAnimation, { props: { spec: BUILT_IN['biceps-curl']!, tempo: TEMPO } })
    expect(w.text()).toContain('0.5s')
    setLanguage('fr')
    await w.vm.$nextTick()
    expect(w.text()).toContain('0,5 s')
    w.unmount()
  })
})
