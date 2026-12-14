import { describe, expect, it } from 'vitest'
import { cleanName, newRotationId, newRotationName } from './rotations'
import type { Rotation, Rotations } from './types'

const r = (id: string, name = id, order = ['a']): Rotation => ({ id, name, order, pointer: 0 })
const set = (active: string, ...rs: Rotation[]): Rotations => ({ active, rotations: rs })

describe('rotations', () => {
  it('new ids are API-safe and unique in the set', () => {
    const s = set('r000000', r('r000000'))
    const seq = [0, 0, 0.5]
    const id = newRotationId(s, () => seq.shift()!)
    expect(id).not.toBe('r000000')
    expect(id).toMatch(/^[a-z0-9-]{1,64}$/)
  })

  it('new names count up past the ones taken', () => {
    expect(newRotationName(set(''))).toBe('Rotation 1')
    expect(newRotationName(set('m', r('m', 'Main')))).toBe('Rotation 2')
    expect(newRotationName(set('m', r('m', 'Main'), r('x', 'rotation 3')))).toBe('Rotation 4')
  })

  it('names are trimmed and at most 40 characters', () => {
    expect(cleanName('  Light week ')).toBe('Light week')
    expect(cleanName('   ')).toBe('')
    expect(cleanName('é'.repeat(40))).toBe('é'.repeat(40))
    expect(cleanName('x'.repeat(41))).toBe('')
  })
})
