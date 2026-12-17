import { describe, expect, it } from 'vitest'
import { dumbbellsUsed, formatKg, hasPair, loadOptions, nearestLoad, pairOptions } from './plates'
import type { PlateInventory } from './types'

const domyos: PlateInventory = { handleKg: 1.6, collarsKg: 0.4, dumbbells: 2, plates: [{ kg: 1, count: 8 }, { kg: 2, count: 4 }] }

describe('loadOptions', () => {
  it('lists symmetric pair loads with the fewest plates', () => {
    const opts = loadOptions(domyos, 2)
    // Per side on each of 2 dumbbells: up to 2 × 1 kg and 1 × 2 kg.
    expect(opts.map((o) => o.kg)).toEqual([2, 4, 6, 8, 10])
    expect(opts.find((o) => o.kg === 6)!.platesPerSide).toEqual([2])
    expect(opts.find((o) => o.kg === 10)!.platesPerSide).toEqual([2, 1, 1])
  })

  it('a single dumbbell can take all the plates', () => {
    const opts = loadOptions(domyos, 1)
    expect(opts.at(-1)!.kg).toBe(18)
    expect(opts.at(-1)!.platesPerSide).toEqual([2, 2, 1, 1, 1, 1])
    expect(opts).toHaveLength(9)
  })

  it('handles odd counts, fractional plates and an empty inventory', () => {
    const inv = { handleKg: 2, collarsKg: 0, dumbbells: 2, plates: [{ kg: 1.25, count: 5 }] }
    expect(loadOptions(inv, 2).map((o) => o.kg)).toEqual([2, 4.5])
    expect(loadOptions({ ...inv, plates: [] }, 2)).toEqual([{ kg: 2, platesPerSide: [] }])
  })
})

describe('fixed dumbbells', () => {
  const inv: PlateInventory = { ...domyos, fixed: [{ kg: 10, count: 2 }, { kg: 12.5, count: 2 }, { kg: 15, count: 1 }] }

  it('join the options; a pair needs two of them, one bell needs one', () => {
    expect(pairOptions(inv).map((o) => o.kg)).toEqual([2, 4, 6, 8, 10, 12.5])
    expect(loadOptions(inv, 1).filter((o) => o.fixed).map((o) => o.kg)).toEqual([10, 12.5, 15])
  })

  it('win over building the same weight: nothing to load', () => {
    expect(pairOptions(inv).find((o) => o.kg === 10)).toEqual({ kg: 10, platesPerSide: [], fixed: true })
    expect(pairOptions(domyos).find((o) => o.kg === 10)!.platesPerSide).toEqual([2, 1, 1])
  })

  it('make a pair with a single modular handle', () => {
    const one = { ...inv, dumbbells: 1 }
    expect(hasPair(one)).toBe(true)
    expect(pairOptions(one).map((o) => o.kg)).toEqual([10, 12.5]) // the one handle can't make a pair
    expect(hasPair({ ...domyos, dumbbells: 1 })).toBe(false)
  })
})

describe('nearestLoad', () => {
  it('picks the closest, lighter on ties', () => {
    const opts = loadOptions(domyos, 2)
    expect(nearestLoad(opts, 7)!.kg).toBe(6)
    expect(nearestLoad(opts, 7.2)!.kg).toBe(8)
    expect(nearestLoad(opts, 99)!.kg).toBe(10)
    expect(nearestLoad([], 5)).toBeUndefined()
  })
})

it('formats kg without float noise', () => {
  expect(formatKg(0.1 + 0.2)).toBe('0.3')
  expect(formatKg(10)).toBe('10')
})

describe('dumbbellsUsed', () => {
  const ex = (id: string, animation: Record<string, unknown> | null = null) => ({ id, animation })

  it('follows the built-in animation grip', () => {
    expect(dumbbellsUsed(ex('biceps-curl'))).toBe(2)
    expect(dumbbellsUsed(ex('farmer-hold'))).toBe(2)
    expect(dumbbellsUsed(ex('goblet-squat'))).toBe(1) // goblet: one bell, both hands
    expect(dumbbellsUsed(ex('single-leg-calf-raise'))).toBe(1) // near hand only
  })

  it("prefers the exercise's own animation", () => {
    const pose = { lean: 0, neck: 0, near: { upperArm: 0, forearm: 0, thigh: 0, shin: 0, foot: 0 } }
    const own = { anchor: 'feet', keyframes: [pose], dumbbell: { grip: 'near' } }
    expect(dumbbellsUsed(ex('biceps-curl', own))).toBe(1)
    expect(dumbbellsUsed(ex('one-arm-row', { ...own, dumbbell: { grip: 'pair' } }))).toBe(2)
  })

  it('knows the one-bell seed exercises without an animation, else assumes a pair', () => {
    for (const id of ['overhead-triceps-extension', 'one-arm-row'])
      expect(dumbbellsUsed(ex(id)), id).toBe(1)
    // wrist curls, hammer tilts, wrist rotations: one bell per arm
    for (const id of ['wrist-curl', 'reverse-wrist-curl', 'wrist-rotation', 'hammer-tilt', 'floor-press', 'seated-overhead-press', 'bulgarian-split-squat', 'my-custom-move'])
      expect(dumbbellsUsed(ex(id)), id).toBe(2)
  })
})
