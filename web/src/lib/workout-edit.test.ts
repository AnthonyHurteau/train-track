import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import {
  addExercise, cloneWorkout, defaultItem, duplicateInput, keyOf, linkWithNext, moveBlock, moveItem, removeBlock,
  removeItem, sameWorkout, setTargetMode, targetMode, unlinkAfter,
} from './workout-edit'
import { block, exercise, shape, workout } from '@/__tests__/fixtures'

const ABC = () => workout([block(['a', 'b']), block(['c']), block(['d'], { kind: 'finisher' })])

describe('workout editing', () => {
  it('moves blocks within bounds', () => {
    const w = ABC()
    expect(moveBlock(w, 0, 1)).toBe(true)
    expect(shape(w)).toEqual([['c'], ['a', 'b'], ['d']])
    expect(moveBlock(w, 0, -1)).toBe(false)
    expect(moveBlock(w, 2, 1)).toBe(false)
  })

  it('moves items inside a superset, then out of it', () => {
    const w = ABC()
    expect(moveItem(w, 0, 0, 1)).toBe(true)
    expect(shape(w)).toEqual([['b', 'a'], ['c'], ['d']])
    // At the bottom edge: 'a' leaves the superset as its own block, keeping block settings.
    w.blocks[0]!.rounds = 4
    expect(moveItem(w, 0, 1, 1)).toBe(true)
    expect(shape(w)).toEqual([['b'], ['a'], ['c'], ['d']])
    expect(w.blocks[1]!.rounds).toBe(4)
    // A lone item at an edge swaps whole blocks.
    expect(moveItem(w, 1, 0, 1)).toBe(true)
    expect(shape(w)).toEqual([['b'], ['c'], ['a'], ['d']])
    expect(moveItem(w, 0, 0, -1)).toBe(false)
    expect(moveItem(w, 3, 0, 1)).toBe(false)
  })

  it('moving the first item of a superset up splits it off above', () => {
    const w = workout([block(['x']), block(['a', 'b'])])
    moveItem(w, 1, 0, -1)
    expect(shape(w)).toEqual([['x'], ['a'], ['b']])
  })

  it('links and splits supersets', () => {
    const w = ABC()
    w.blocks[1]!.rounds = 5
    expect(linkWithNext(w, 0)).toBe(true)
    expect(shape(w)).toEqual([['a', 'b', 'c'], ['d']])
    expect(w.blocks[0]!.rounds).toBe(5)
    expect(linkWithNext(w, 1)).toBe(false)

    expect(unlinkAfter(w, 0, 0)).toBe(true)
    expect(shape(w)).toEqual([['a'], ['b', 'c'], ['d']])
    expect(unlinkAfter(w, 0, 0)).toBe(false) // nothing after
    expect(unlinkAfter(w, 9, 0)).toBe(false)
  })

  it('removing the last item removes its block', () => {
    const w = ABC()
    removeItem(w, 0, 0)
    expect(shape(w)).toEqual([['b'], ['c'], ['d']])
    removeItem(w, 1, 0)
    expect(shape(w)).toEqual([['b'], ['d']])
    expect(removeItem(w, 5, 0)).toBe(false)
    expect(removeBlock(w, 0)).toBe(true)
    expect(shape(w)).toEqual([['d']])
  })

  it('adds exercises before finishers with a default target', () => {
    const w = ABC()
    addExercise(w, exercise('new'))
    expect(shape(w)).toEqual([['a', 'b'], ['c'], ['new'], ['d']])
    expect(w.blocks[2]!.items[0]).toEqual({ exerciseId: 'new', repMin: 10, repMax: 12 })
    const noFinisher = workout([block(['a'])])
    addExercise(noFinisher, exercise('t', { tracking: 'time' }))
    expect(noFinisher.blocks[1]!.items[0]).toEqual({ exerciseId: 't', durationSec: 30 })
    expect(defaultItem(exercise('x'))).toEqual({ exerciseId: 'x', repMin: 10, repMax: 12 })
  })

  it('switches target modes cleanly', () => {
    const item = { exerciseId: 'a', repMin: 8, repMax: 10, tempo: { down: 3, pauseBottom: 0, up: 1, pauseTop: 0 } }
    setTargetMode(item, 'failure')
    expect(item).toEqual({ exerciseId: 'a', toFailure: true, tempo: item.tempo })
    expect(targetMode(item)).toBe('failure')
    setTargetMode(item, 'time')
    expect(item).toMatchObject({ durationSec: 30 })
    expect(item).not.toHaveProperty('toFailure')
    expect(targetMode(item)).toBe('time')
    setTargetMode(item, 'range')
    expect(targetMode(item)).toBe('range')
  })

  it('keys are stable through reactive proxies and moves', () => {
    const w = reactive(ABC())
    const k = keyOf(w.blocks[1]!)
    moveBlock(w, 1, -1)
    expect(keyOf(w.blocks[0]!)).toBe(k)
    expect(keyOf(w.blocks[1]!)).not.toBe(k)
  })

  it('clones deeply and compares by value', () => {
    const w = reactive(ABC())
    const c = cloneWorkout(w)
    expect(sameWorkout(c, w)).toBe(true)
    c.blocks[0]!.items[0]!.repMin = 99
    expect(w.blocks[0]!.items[0]!.repMin).toBe(10)
    expect(sameWorkout(c, w)).toBe(false)
  })

  it('duplicate input gets a free key and drops server fields', () => {
    const input = duplicateInput(ABC(), ['A', 'A2', 'B'])
    expect(input.key).toBe('A3')
    expect(input.name).toBe('Push (copy)')
    expect(input).not.toHaveProperty('id')
    expect(input).not.toHaveProperty('createdAt')
    expect(duplicateInput(ABC(), ['B']).key).toBe('A')
    // a key is 1 to 3 characters: the number takes the place of the letters
    const taken = (key: string, upTo: number) => [key, ...Array.from({ length: upTo - 1 }, (_, i) => `${key}${i + 2}`)]
    expect(duplicateInput({ ...ABC(), key: 'AB' }, taken('AB', 9)).key).toBe('A10')
    expect(duplicateInput({ ...ABC(), key: 'A' }, ['A', ...Array.from({ length: 98 }, (_, i) => `A${i + 2}`)]).key).toBe('100')
    expect(duplicateInput({ ...ABC(), key: 'XYZ' }, ['XYZ']).key).toBe('XY2')
  })
})

describe('sameWorkout reactivity', () => {
  it('a computed using it updates when the draft changes', async () => {
    const { computed, ref } = await import('vue')
    const saved = ABC()
    const draft = ref(cloneWorkout(saved))
    const dirty = computed(() => !sameWorkout(draft.value, saved))
    expect(dirty.value).toBe(false)
    unlinkAfter(draft.value, 0, 0)
    expect(dirty.value).toBe(true)
  })
})
