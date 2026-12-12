import { describe, expect, it } from 'vitest'
import { DIFFICULTY_GRADIENT, difficultyColor, difficultyLabel } from './difficulty'

describe('difficulty scale', () => {
  it('names each level and clamps out-of-range values', () => {
    expect(difficultyLabel(0)).toBe('Effortless')
    expect(difficultyLabel(2)).toBe('Moderate')
    expect(difficultyLabel(3)).toBe('Hard')
    expect(difficultyLabel(5)).toBe('Max effort')
    expect(difficultyLabel(9)).toBe('Max effort')
    expect(difficultyLabel(-1)).toBe('Effortless')
  })

  it('runs green to red, and the gradient holds every level', () => {
    expect(difficultyColor(0)).toContain(' 150)')
    expect(difficultyColor(5)).toContain(' 22)')
    for (let d = 0; d <= 5; d++) expect(DIFFICULTY_GRADIENT).toContain(difficultyColor(d))
  })
})
