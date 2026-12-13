import { describe, expect, it } from 'vitest'
import { blankExercise, cleanInput, cycleMuscle, exerciseProblem, toInput } from './exercise-edit'
import { filterExercises } from './search'
import { exercise } from '@/__tests__/fixtures'
import type { Muscle } from './types'

describe('muscle cycling', () => {
  it('none → main → helps → none', () => {
    let m = { main: [] as Muscle[], helps: [] as Muscle[] }
    m = cycleMuscle(m, 'chest')
    expect(m).toEqual({ main: ['chest'], helps: [] })
    m = cycleMuscle(m, 'chest')
    expect(m).toEqual({ main: [], helps: ['chest'] })
    m = cycleMuscle(m, 'chest')
    expect(m).toEqual({ main: [], helps: [] })
  })

  it('respects the 6-per-list cap', () => {
    const six: Muscle[] = ['chest', 'triceps', 'biceps', 'lats', 'abs', 'quads']
    expect(cycleMuscle({ main: six, helps: [] }, 'calves')).toEqual({ main: six, helps: ['calves'] })
    const full = { main: six, helps: ['glutes', 'calves', 'traps', 'grip', 'obliques', 'hamstrings'] as Muscle[] }
    expect(cycleMuscle(full, 'cardio')).toEqual(full)
  })
})

describe('exercise input', () => {
  it('validates and cleans', () => {
    const e = blankExercise()
    expect(exerciseProblem(e)).toBe('Add a name')
    e.name = '  Curl '
    expect(exerciseProblem(e)).toBe('Pick at least one main muscle')
    e.muscles.main = ['biceps']
    expect(exerciseProblem(e)).toBe('')
    e.cues = [' Elbows in ', '', '  ']
    expect(cleanInput(e)).toMatchObject({ name: 'Curl', cues: ['Elbows in'] })
  })

  it('toInput drops server fields and copies', () => {
    const src = exercise('x', { cues: ['a'], builtIn: true, edited: true })
    const input = toInput(src)
    expect(input).not.toHaveProperty('id')
    expect(input).not.toHaveProperty('builtIn')
    expect(input).not.toHaveProperty('edited')
    input.cues.push('b')
    expect(src.cues).toEqual(['a'])
  })
})

describe('search', () => {
  const list = [
    exercise('floor-press', { name: 'Floor press', muscles: { main: ['chest', 'triceps'], helps: ['frontDelts'] } }),
    exercise('rdl', { name: 'Romanian deadlift', muscles: { main: ['hamstrings', 'glutes'], helps: ['lowerBack'] } }),
    exercise('curl', { name: 'Biceps curl', muscles: { main: ['biceps'], helps: ['forearmFlexors'] } }),
  ]
  const ids = (q: string, m?: Muscle[]) => filterExercises(list, q, m).map((e) => e.id)

  it('matches names and muscle labels, all words, accent/case-insensitive', () => {
    expect(ids('')).toEqual(['floor-press', 'rdl', 'curl'])
    expect(ids('PRESS')).toEqual(['floor-press'])
    expect(ids('rómanian')).toEqual(['rdl'])
    expect(ids('front')).toEqual(['floor-press', 'curl']) // Front shoulders, Front forearm
    expect(ids('curl forearm')).toEqual(['curl'])
    expect(ids('zzz')).toEqual([])
  })

  it('muscle filter uses main muscles only', () => {
    expect(ids('', ['glutes', 'quads'])).toEqual(['rdl'])
    expect(ids('', ['lowerBack'])).toEqual([])
  })
})
