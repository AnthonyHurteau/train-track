import { describe, expect, it } from 'vitest'
import { blankExercise, cleanInput, cycleMuscle, exerciseProblem, inputToSave, toInput } from './exercise-edit'
import { setLanguage } from './i18n'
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

describe('editing a built-in in French', () => {
  const squat = exercise('goblet-squat', {
    name: 'Goblet squat', description: 'Hold one bell.', cues: ['Chest up'], builtIn: true,
    fr: { name: 'Squat gobelet', description: 'Tenez un haltère.', cues: ['Poitrine haute'] },
  })

  it('starts from the French, without the server-set fields', () => {
    setLanguage('fr')
    const input = toInput(squat)
    expect(input).toMatchObject({ name: 'Squat gobelet', description: 'Tenez un haltère.', cues: ['Poitrine haute'] })
    expect(input).not.toHaveProperty('fr')
    input.cues.push('b')
    expect(squat.fr!.cues).toEqual(['Poitrine haute'])
  })

  it('saves the texts left as shown as the catalog English (no edit), a changed one as typed', () => {
    setLanguage('fr')
    const shown = toInput(squat)
    // only the muscles changed: every text goes back as stored
    const muscles = { ...toInput(squat), muscles: { main: ['quads' as const], helps: [] } }
    expect(inputToSave(muscles, squat, shown)).toMatchObject({ name: 'Goblet squat', description: 'Hold one bell.', cues: ['Chest up'], muscles: { main: ['quads'] } })
    // the name changed (spaces trimmed), the cues touched but back as they were
    const named = { ...toInput(squat), name: ' Mon squat ', cues: ['Poitrine haute', ''] }
    expect(inputToSave(named, squat, shown)).toMatchObject({ name: 'Mon squat', description: 'Hold one bell.', cues: ['Chest up'] })
    // a cue changed: the cues save as typed
    const cue = { ...toInput(squat), cues: ['Poitrine haute', 'Talons au sol'] }
    expect(inputToSave(cue, squat, shown).cues).toEqual(['Poitrine haute', 'Talons au sol'])
  })

  it('the language changing mid-edit: still compared with what the editor showed', () => {
    setLanguage('fr')
    const shown = toInput(squat)
    setLanguage('en')
    expect(inputToSave(copy(shown), squat, shown)).toMatchObject({ name: 'Goblet squat', description: 'Hold one bell.', cues: ['Chest up'] })
  })

  it('in English, or for a field the user changed (no French for it): saved as typed', () => {
    const mine = { ...squat, name: 'Mon squat', edited: true, fr: { description: squat.fr!.description, cues: squat.fr!.cues } }
    setLanguage('fr')
    const shown = toInput(mine)
    expect(shown.name).toBe('Mon squat')
    expect(inputToSave({ ...shown, name: 'Mon squat 2' }, mine, shown).name).toBe('Mon squat 2')
    setLanguage('en')
    const en = toInput(squat)
    expect(en).toMatchObject({ name: 'Goblet squat', cues: ['Chest up'] })
    expect(inputToSave({ ...en, description: 'Mine.' }, squat, en)).toMatchObject({ name: 'Goblet squat', description: 'Mine.' })
  })
})

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

describe('search', () => {
  const list = [
    exercise('floor-press', { name: 'Floor press', muscles: { main: ['chest', 'triceps'], helps: ['frontDelts'] } }),
    exercise('rdl', { name: 'Romanian deadlift', muscles: { main: ['hamstrings', 'glutes'], helps: ['lowerBack'] } }),
    exercise('curl', { name: 'Biceps curl', muscles: { main: ['biceps'], helps: ['forearmFlexors'] } }),
  ]
  const ids = (q: string, m?: Muscle[]) => filterExercises(list, q, m).map((e) => e.id)

  it('matches names and muscle labels, all words, accent/case-insensitive', () => {
    expect(ids('')).toEqual(['curl', 'floor-press', 'rdl']) // by the name shown
    expect(ids('PRESS')).toEqual(['floor-press'])
    expect(ids('rómanian')).toEqual(['rdl'])
    expect(ids('front')).toEqual(['curl', 'floor-press']) // Front forearm, Front shoulders
    expect(ids('curl forearm')).toEqual(['curl'])
    expect(ids('zzz')).toEqual([])
  })

  it("in French: matches a built-in's French name and its English, sorted by the French", () => {
    const fr = [
      exercise('rdl', { name: 'Romanian deadlift', builtIn: true, fr: { name: 'Soulevé de terre roumain' } }),
      exercise('curl', { name: 'Biceps curl', builtIn: true, fr: { name: 'Curl biceps' } }),
      exercise('own', { name: 'Arnold press' }),
      // its name was changed by the user: no French name, shown (and found) as typed
      exercise('row', { name: 'Mon rowing', builtIn: true, edited: true, fr: { description: 'Tirez.' } }),
    ]
    const found = (q: string) => filterExercises(fr, q).map((e) => e.id)
    setLanguage('fr')
    expect(found('')).toEqual(['own', 'curl', 'row', 'rdl']) // Arnold, Curl, Mon, Soulevé
    expect(found('souleve')).toEqual(['rdl'])
    expect(found('deadlift')).toEqual(['rdl']) // the English still finds it
    expect(found('rowing')).toEqual(['row'])
    setLanguage('en')
    expect(found('')).toEqual(['own', 'curl', 'row', 'rdl']) // Arnold, Biceps, Mon, Romanian
    expect(found('souleve')).toEqual([]) // in English, the English
  })

  it('muscle filter uses main muscles only', () => {
    expect(ids('', ['glutes', 'quads'])).toEqual(['rdl'])
    expect(ids('', ['lowerBack'])).toEqual([])
  })
})
