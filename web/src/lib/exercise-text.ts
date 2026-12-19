/**
 * An exercise's words as shown: a built-in's in the app's language (the catalog's French, sent by the API
 * as `fr` for the fields the user hasn't changed), else as stored (the user's own exercises, and what they
 * typed). Reading `locale` makes templates and computeds follow a language change.
 */
import { locale } from './i18n'
import type { Exercise } from './types'

type Words = Pick<Exercise, 'name' | 'description' | 'cues' | 'fr'>

const translated = (e: Pick<Exercise, 'fr'>) => (locale.value === 'fr' ? e.fr : undefined)

export function shownName(e: Pick<Exercise, 'name' | 'fr'>): string
export function shownName(e: Pick<Exercise, 'name' | 'fr'> | undefined): string | undefined
export function shownName(e: Pick<Exercise, 'name' | 'fr'> | undefined): string | undefined {
  return e && (translated(e)?.name ?? e.name)
}

export function shownDescription(e: Pick<Words, 'description' | 'fr'>): string {
  return translated(e)?.description ?? e.description
}

export function shownCues(e: Pick<Words, 'cues' | 'fr'>): string[] {
  return translated(e)?.cues ?? e.cues
}

/** The names to search an exercise by: the one shown, and the stored one (a built-in's English) if not the same. */
export function searchNames(e: Pick<Exercise, 'name' | 'fr'>): string[] {
  const shown = shownName(e)
  return shown === e.name ? [shown] : [shown, e.name]
}
