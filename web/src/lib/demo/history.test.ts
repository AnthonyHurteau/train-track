import { describe, expect, it } from 'vitest'
import { loadOptions, dumbbellsUsed } from '../plates'
import { weekStreak } from '../history'
import { catalog, seedRotations, seedWorkouts } from './catalog'
import { DEMO_INVENTORY, HISTORY_WEEKS, generateHistory } from './history'

const NOW = new Date(2026, 11, 15, 12) // a Tuesday
const make = (now = NOW) => {
  const workouts = seedWorkouts(0)
  return { workouts, ...generateHistory({ workouts, exercises: catalog(), rotation: seedRotations().rotations[0]!, inventory: DEMO_INVENTORY, now: now.getTime() }) }
}

describe('demo history', () => {
  it('about eight weeks, four days a week, all before today', () => {
    const { logs } = make()
    const today = new Date(NOW).setHours(0, 0, 0, 0) / 1000
    expect(logs.every((l) => l.endedAt < today + 86400 && l.startedAt < today)).toBe(true)
    const oldest = logs.at(-1)!.startedAt
    expect((today - oldest) / 86400).toBeGreaterThan(7 * HISTORY_WEEKS - 7) // its first days may be missed ones
    expect((today - oldest) / 86400).toBeLessThan(7 * (HISTORY_WEEKS + 1) + 1)
    const days = new Set(logs.map((l) => new Date(l.startedAt * 1000).toDateString()))
    expect(days.size / HISTORY_WEEKS).toBeGreaterThan(3)
    expect(days.size / HISTORY_WEEKS).toBeLessThanOrEqual(4.5)
    expect(new Set(logs.map((l) => l.id)).size).toBe(logs.length)
    expect(weekStreak(logs, NOW)).toBeGreaterThan(4)
  })

  it('follows the rotation, with the finisher and the circuit now and then', () => {
    const { logs, workouts } = make()
    const order = seedRotations().rotations[0]!.order
    const inRotation = [...logs].reverse().filter((l) => order.includes(l.workoutId)).map((l) => l.workoutId)
    expect(inRotation).toEqual(inRotation.map((_, i) => order[i % order.length]))
    const keys = new Set(logs.map((l) => l.workoutKey))
    expect(keys).toEqual(new Set(workouts.map((w) => w.key)))
  })

  it('every set is one the server would take, with weights the plates can make', () => {
    const { logs } = make()
    const byId = new Map(catalog().map((e) => [e.id, e]))
    for (const l of logs) {
      expect(l.endedAt - l.startedAt).toBeGreaterThan(5 * 60)
      expect(l.endedAt - l.startedAt).toBeLessThan(6 * 3600)
      expect(l.entries.length).toBeGreaterThan(0)
      for (const e of l.entries) {
        const ex = byId.get(e.exerciseId)!
        expect(ex).toBeDefined()
        const loads = new Set(loadOptions(DEMO_INVENTORY, dumbbellsUsed(ex)).map((o) => o.kg))
        for (const s of e.sets) {
          expect(s.round).toBeGreaterThanOrEqual(1)
          expect(s.round).toBeLessThanOrEqual(20)
          if (s.skipped) continue
          expect(s.reps !== undefined || s.durationSec !== undefined).toBe(true)
          expect(s.reps ?? 0).toBeLessThanOrEqual(500)
          expect(s.difficulty).toBeGreaterThanOrEqual(0)
          expect(s.difficulty).toBeLessThanOrEqual(5)
          if (s.weightKg !== undefined) expect(loads.has(s.weightKg)).toBe(true)
          if (ex.equipment !== 'dumbbell') expect(s.weightKg).toBeUndefined()
        }
      }
    }
  })

  it('lifts get heavier over the weeks', () => {
    const { logs } = make()
    const heaviest = (id: string, ls: typeof logs) => Math.max(0, ...ls.flatMap((l) => l.entries.filter((e) => e.exerciseId === id).flatMap((e) => e.sets.map((s) => s.weightKg ?? 0))))
    const half = Math.floor(logs.length / 2)
    const [recent, early] = [logs.slice(0, half), logs.slice(half)]
    const grew = ['floor-press', 'goblet-squat', 'bent-over-row', 'biceps-curl'].filter((id) => heaviest(id, recent) > heaviest(id, early))
    expect(grew.length).toBeGreaterThanOrEqual(3)
  })

  it('is the same every time for the same day', () => {
    expect(make().logs).toEqual(make().logs)
  })
})
