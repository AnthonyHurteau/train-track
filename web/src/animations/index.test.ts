import { describe, expect, it } from 'vitest'
import program from '../../../api/seed/program.json'
import { BUILT_IN } from '.'
import { isAnimationSpec } from './validate'

describe('built-in animations', () => {
  it('every exercise of the catalog has one, and each is one the renderer can draw', () => {
    const ids = program.exercises.map((e) => e.id)
    expect(ids.filter((id) => !BUILT_IN[id]), 'catalog exercises without an animation').toEqual([])
    expect(Object.keys(BUILT_IN).filter((id) => !ids.includes(id)), 'animations of no catalog exercise').toEqual([])
    expect(Object.entries(BUILT_IN).filter(([, spec]) => !isAnimationSpec(spec)).map(([id]) => id)).toEqual([])
  })
})
