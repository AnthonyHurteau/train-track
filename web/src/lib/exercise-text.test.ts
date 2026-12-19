import { describe, expect, it } from 'vitest'
import { searchNames, shownCues, shownDescription, shownName } from './exercise-text'
import { setLanguage } from './i18n'
import { catalog } from './demo/catalog'
import { exercise } from '@/__tests__/fixtures'

describe('exercise words as shown', () => {
  const plank = exercise('plank', {
    name: 'Plank', description: 'Hold.', cues: ['Squeeze'], builtIn: true,
    fr: { name: 'Planche', description: 'Tenez.', cues: ['Serrez'] },
  })

  it("a built-in's in the app's language", () => {
    expect([shownName(plank), shownDescription(plank), shownCues(plank)]).toEqual(['Plank', 'Hold.', ['Squeeze']])
    setLanguage('fr')
    expect([shownName(plank), shownDescription(plank), shownCues(plank)]).toEqual(['Planche', 'Tenez.', ['Serrez']])
    expect(searchNames(plank)).toEqual(['Planche', 'Plank'])
  })

  it('a field the user changed (no French for it), and their own exercises: as typed', () => {
    setLanguage('fr')
    const mine = { ...plank, name: 'Ma planche', edited: true, fr: { description: 'Tenez.', cues: ['Serrez'] } }
    expect([shownName(mine), shownDescription(mine)]).toEqual(['Ma planche', 'Tenez.'])
    expect(searchNames(mine)).toEqual(['Ma planche'])
    const own = exercise('abc', { name: 'Wall sit', description: 'Sit.' })
    expect([shownName(own), shownDescription(own), shownName(undefined)]).toEqual(['Wall sit', 'Sit.', undefined])
  })

  it('every built-in has its French: name, description, a cue for each English one', () => {
    for (const e of catalog()) {
      expect(e.fr?.name, e.id).toBeTruthy()
      expect(e.fr!.description, e.id).toBeTruthy()
      expect(e.fr!.cues?.length, e.id).toBe(e.cues.length)
      for (const text of [e.fr!.name!, e.fr!.description!, ...e.fr!.cues!]) {
        expect(text, e.id).not.toMatch(/'/) // typographic apostrophes
        // Québec usage (OQLF): a no-break space before ":" and inside « », none before ; ? !
        expect(text, e.id).not.toMatch(/[^\u00a0]:|\s[;?!]|«[^\u00a0]|[^\u00a0]»/)
      }
    }
  })
})
