import { describe, expect, it } from 'vitest'
import { setLanguage } from './i18n'
import type { Workout } from './types'
import { duplicateInput } from './workout-edit'
import { loggedName, shownWorkout, wordsToSave, workoutName } from './workout-text'

const legs: Workout = {
  id: 'legs', key: 'A', name: 'Legs', focus: 'Quads', notes: 'Slowly.', fr: { name: 'Jambes', notes: 'Lentement.' },
  blocks: [], addons: [], status: 'active', createdAt: 1, updatedAt: 1,
}
const words = (w: Pick<Workout, 'name' | 'focus' | 'notes'>) => [w.name, w.focus, w.notes]

describe('workout words', () => {
  it("shows the app's language, a field without French as stored", () => {
    expect(words(shownWorkout(legs))).toEqual(['Legs', 'Quads', 'Slowly.'])
    setLanguage('fr')
    expect(words(shownWorkout(legs))).toEqual(['Jambes', 'Quads', 'Lentement.'])
    expect([workoutName(legs), workoutName(undefined)]).toEqual(['Jambes', undefined])
  })

  it('saves untouched fields in both languages, a changed one as typed for both', () => {
    setLanguage('fr')
    const shown = shownWorkout(legs)
    expect(wordsToSave({ ...shown }, shown, legs)).toEqual(legs)
    const saved = wordsToSave({ ...shown, name: 'Mes jambes' }, shown, legs)
    expect(words(saved)).toEqual(['Mes jambes', 'Quads', 'Slowly.'])
    expect(saved.fr).toEqual({ notes: 'Lentement.' })
    // the language switched while editing: still what was shown at the start
    setLanguage('en')
    expect(wordsToSave({ ...shown }, shown, legs)).toEqual(legs)
    expect('fr' in wordsToSave({ ...shown, name: 'X', notes: 'Y' }, shown, legs)).toBe(false)
  })

  it('names a logged workout as shown, unless it was renamed since or is gone', () => {
    setLanguage('fr')
    const all = new Map([['legs', legs]])
    expect(loggedName({ workoutId: 'legs', workoutName: 'Legs' }, all)).toBe('Jambes')
    expect(loggedName({ workoutId: 'legs', workoutName: 'Old legs' }, all)).toBe('Old legs')
    expect(loggedName({ workoutId: 'gone', workoutName: 'Legs' }, all)).toBe('Legs')
  })

  it('a duplicate is named from the name shown, and keeps the other words', () => {
    setLanguage('fr')
    const copy = duplicateInput(legs, ['A'])
    expect(copy.name).toContain('Jambes')
    expect(copy.fr).toEqual({ notes: 'Lentement.' })
    expect('fr' in duplicateInput({ ...legs, fr: { name: 'Jambes' } }, ['A'])).toBe(false)
  })
})
