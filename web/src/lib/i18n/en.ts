/**
 * English, the reference: every key here has its French twin in `fr.ts` (the type makes it so; `i18n.test.ts`
 * checks the plural forms match). Keys are grouped by screen, then by what they say. `{name}` = a value filled
 * in; `{ one, other }` = plural forms chosen by `n`.
 */
export type Msg = string | { one: string; other: string }

export const en = {
  // settings: language
  'settings.language': 'Language',
} satisfies Record<string, Msg>

export type Key = keyof typeof en
