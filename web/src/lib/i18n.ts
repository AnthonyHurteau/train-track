/**
 * The app's language. It follows the device (`navigator.languages`: French if French comes before English,
 * else English) until one is chosen in Settings; the choice is kept on this device (`tt-lang`, also read
 * pre-paint by `public/theme-init.js` for `<html lang>`) and in the account's preferences, so it follows the
 * account (`lib/theme` fetches them and hands the language here).
 *
 * `t(key, vars)`: the words for a key in the current language, `{name}` filled from `vars`. A message with
 * plural forms picks one by `vars.count`, else `vars.n` (`Intl.PluralRules`: in French 0 and 1 are "one"). Reading `locale` in
 * `t` makes every template and computed that calls it follow a change.
 */
import { computed, ref, watchEffect } from 'vue'
import { api } from './api'
import { queuePrefs } from './prefs-queue'
import { en, type Key, type Msg } from './i18n/en'
import { fr } from './i18n/fr'

export type Locale = 'en' | 'fr'
export const LOCALES: readonly Locale[] = ['en', 'fr']
export const LANG_KEY = 'tt-lang'
export type { Key }

const MESSAGES: Record<Locale, Record<Key, Msg>> = { en, fr }

/** The install manifest of each language (`public/`; `theme-init.js` picks it before the first paint too). */
export const MANIFEST: Record<Locale, string> = { en: '/manifest.webmanifest', fr: '/manifest.fr.webmanifest' }

const valid = (v: unknown): Locale | undefined => (LOCALES.includes(v as Locale) ? (v as Locale) : undefined)

/** The device's first language we have (by its order of preference), else English. */
export function deviceLocale(langs: readonly string[] = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language])): Locale {
  for (const l of langs) {
    const base = valid(l?.slice(0, 2).toLowerCase())
    if (base) return base
  }
  return 'en'
}

const stored = () => (typeof localStorage === 'undefined' ? undefined : valid(localStorage.getItem(LANG_KEY)))
/** Chosen in Settings (here or on another device of the account); unset: the device's. */
const chosen = ref<Locale | undefined>(stored())
const device = ref<Locale>(deviceLocale())
export const locale = computed<Locale>(() => chosen.value ?? device.value)

if (typeof document !== 'undefined') {
  watchEffect(() => {
    document.documentElement.lang = locale.value
    // what installing the app shows (name, description, screenshot labels): `public/manifest.<lang>.webmanifest`
    document.querySelector('link[rel="manifest"]')?.setAttribute('href', MANIFEST[locale.value])
  })
  window.addEventListener?.('languagechange', () => (device.value = deviceLocale()))
}

const rules = new Map<Locale, Intl.PluralRules>()
const pluralOf = (l: Locale, n: number) => {
  let r = rules.get(l)
  if (!r) rules.set(l, (r = new Intl.PluralRules(l)))
  return r.select(n) === 'one' ? 'one' : 'other'
}

export type Vars = Record<string, string | number>

/** Whether `key` is one of ours (for keys built at run time, e.g. from an API code). */
export const hasKey = (key: string): key is Key => Object.hasOwn(en, key)

/** The words for `key`, `{name}` filled from `vars` (numbers written the language's way). */
export function t(key: Key, vars?: Vars): string {
  const l = locale.value
  const m = MESSAGES[l][key] ?? MESSAGES.en[key]
  const text = typeof m === 'string' ? m : m[pluralOf(l, Number(vars?.count ?? vars?.n ?? 0))]
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (all, name: string) => {
    const v = vars[name]
    return v === undefined ? all : typeof v === 'number' ? num(v) : v
  })
}

const numbers = new Map<string, Intl.NumberFormat>()
/** A number the language's way: "12.5" / "12,5" (at most 2 decimals unless `opts` says otherwise). */
export function num(n: number, opts?: Intl.NumberFormatOptions): string {
  const k = locale.value + JSON.stringify(opts ?? {})
  let f = numbers.get(k)
  if (!f) numbers.set(k, (f = new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2, ...opts })))
  return f.format(n)
}

/** A date or time the language's way. */
export function date(d: Date | number, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale.value, opts).format(d)
}

/** A list the language's way: "a, b and c" / "a, b et c". */
export function list(items: string[], type: 'conjunction' | 'disjunction' = 'conjunction'): string {
  return new Intl.ListFormat(locale.value, { type }).format(items)
}

/*
 * Account sync, like the look's (`lib/theme`): a choice made here is saved to the account; the account's
 * comes in when signed in and wins unless one was made here meanwhile.
 */
let linked = false
let edits = 0
/** Counts choices made here (the account's fetched language doesn't replace a newer one). */
export const languageEdits = () => edits

function save(l: Locale): Promise<unknown> {
  return linked ? queuePrefs(() => api.put('/preferences', { language: l })) : Promise.resolve()
}

/** Chosen in Settings: used at once, kept here and saved to the account. */
export function setLanguage(l: Locale): Promise<unknown> {
  edits++
  chosen.value = l
  localStorage.setItem(LANG_KEY, l)
  return save(l)
}

/**
 * Signed in, the account's preferences fetched (`seen`: what they hold, if anything). The account's language
 * wins; if it has none and one was chosen on this device, the account takes it.
 */
export function receivedLanguage(seen: unknown, editsBefore = edits): Promise<unknown> {
  if (!linked) return Promise.resolve() // signed out meanwhile
  if (edits !== editsBefore) return Promise.resolve() // chosen here meanwhile: that one was saved
  const l = valid(seen)
  if (l) {
    chosen.value = l
    localStorage.setItem(LANG_KEY, l)
    return Promise.resolve()
  }
  return chosen.value ? save(chosen.value) : Promise.resolve()
}

/** Signed in: choices are saved to the account from now on (before its preferences are fetched). */
export function linkLanguage() {
  linked = true
}

/** Signed out: keep the language on this device, stop saving it to an account. */
export function unlinkLanguage() {
  linked = false
}

/** For tests: back to the device's language, nothing chosen. */
export function resetLanguage(deviceLangs?: readonly string[]) {
  chosen.value = undefined
  linked = false
  if (typeof localStorage !== 'undefined') localStorage.removeItem(LANG_KEY)
  device.value = deviceLocale(deviceLangs)
}
