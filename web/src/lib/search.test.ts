import { describe, expect, it } from 'vitest'
import { similarExercises } from './search'
import { exercise } from '@/__tests__/fixtures'

describe('similarExercises', () => {
  it('shares a main muscle, most shared first, itself left out', () => {
    const press = exercise('press', { name: 'Floor press', muscles: { main: ['chest', 'triceps'], helps: ['frontDelts'] } })
    const list = [
      press,
      exercise('ext', { name: 'Extension', muscles: { main: ['triceps'], helps: [] } }),
      exercise('dip', { name: 'Dip', muscles: { main: ['chest', 'triceps'], helps: [] } }),
      exercise('push', { name: 'Push-ups', muscles: { main: ['chest', 'triceps'], helps: ['frontDelts'] } }),
      exercise('fly', { name: 'Fly', muscles: { main: ['chest'], helps: [] } }),
      exercise('row', { name: 'Row', muscles: { main: ['lats'], helps: ['triceps'] } }),
    ]
    expect(similarExercises(list, press).map((e) => e.id)).toEqual(['push', 'dip', 'ext', 'fly'])
  })
})
