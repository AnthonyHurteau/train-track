import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { date, deviceLocale, list, locale, num, receivedLanguage, linkLanguage, languageEdits, resetLanguage, setLanguage, t, unlinkLanguage, LANG_KEY } from './i18n'
import { en } from './i18n/en'
import { fr } from './i18n/fr'
import { mockFetch } from '@/__tests__/helpers'

afterEach(() => {
  unlinkLanguage()
  vi.unstubAllGlobals()
})

describe('i18n', () => {
  it('every key has both languages, with the same plural forms and the same {values}', () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort())
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
    const forms = (m: unknown) => (typeof m === 'string' ? [m] : Object.values(m as object))
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(typeof fr[k], k).toBe(typeof en[k])
      const want = vars(forms(en[k]).join(' '))
      for (const f of forms(fr[k])) expect(f, k).not.toBe('')
      // each French form names the values the English uses (a plural's "one" may leave {n} out, in both)
      expect([...new Set(vars(forms(fr[k]).join(' ')))], k).toEqual([...new Set(want)])
    }
  })

  it('French punctuation is Québec’s: a no-break space before ":" and inside « », none before ; ? !', () => {
    const texts = Object.entries(fr).flatMap(([k, m]) => (typeof m === 'string' ? [[k, m]] : Object.values(m).map((f) => [k, f])))
    expect(texts.filter(([, s]) => /[^\u00a0]:(?!\/\/)|\s[;?!]|«[^\u00a0]|[^\u00a0]»/.test(s!)).map(([k]) => k)).toEqual([])
  })

  it("follows the device's first language we have, else English", () => {
    expect(deviceLocale(['fr-CA', 'en-US'])).toBe('fr')
    expect(deviceLocale(['de-DE', 'en-GB', 'fr'])).toBe('en')
    expect(deviceLocale(['de-DE', 'FR'])).toBe('fr')
    expect(deviceLocale(['de'])).toBe('en')
    expect(deviceLocale([])).toBe('en')
    resetLanguage(['fr-FR'])
    expect(locale.value).toBe('fr')
  })

  it('fills values, picks plural forms the language’s way, writes numbers its way', () => {
    setLanguage('fr')
    expect(num(12.5)).toBe('12,5')
    expect(num(1200)).toBe('1\u202f200') // a narrow no-break space between thousands
    expect(list(['a', 'b', 'c'])).toBe('a, b et c')
    expect(date(new Date(2026, 11, 17), { weekday: 'long' })).toBe('jeudi')
    setLanguage('en')
    expect(num(12.5)).toBe('12.5')
    expect(list(['a', 'b', 'c'])).toBe('a, b, and c')
    expect(t('history.sets', { n: 1 })).toBe('1 set')
    expect(t('history.sets', { n: 2 })).toBe('2 sets')
  })

  it('sets <html lang> and the install manifest, and a choice is kept on the device', async () => {
    const link = Object.assign(document.createElement('link'), { rel: 'manifest', href: '/manifest.webmanifest' })
    document.head.append(link)
    setLanguage('fr')
    await nextTick()
    expect(document.documentElement.lang).toBe('fr')
    expect(link.getAttribute('href')).toBe('/manifest.fr.webmanifest')
    expect(localStorage.getItem(LANG_KEY)).toBe('fr')
    expect(t('settings.language')).toBe('Langue')
    setLanguage('en')
    await nextTick()
    expect(document.documentElement.lang).toBe('en')
    expect(link.getAttribute('href')).toBe('/manifest.webmanifest')
    link.remove()
  })

  it("the account's language wins once fetched, unless one was chosen here meanwhile; a choice is saved to it", async () => {
    const calls = mockFetch({ status: 200, body: {} }, { status: 200, body: {} })
    linkLanguage()
    await receivedLanguage('fr')
    expect(locale.value).toBe('fr')
    expect(calls).toHaveLength(0)
    // chosen here while the fetch was in flight: kept
    const before = languageEdits()
    await setLanguage('en')
    await receivedLanguage('fr', before)
    expect(locale.value).toBe('en')
    expect(calls.map((c) => [c.init.method, c.url, JSON.parse(String(c.init.body))])).toEqual([['PUT', '/api/preferences', { language: 'en' }]])
  })

  it('an account with none takes the one chosen on this device; signed out, nothing is saved', async () => {
    const calls = mockFetch({ status: 200, body: {} })
    await setLanguage('fr')
    expect(calls).toHaveLength(0)
    linkLanguage()
    await receivedLanguage(undefined)
    expect(calls.map((c) => JSON.parse(String(c.init.body)))).toEqual([{ language: 'fr' }])
    resetLanguage(['en'])
    linkLanguage()
    await receivedLanguage(undefined)
    expect(calls).toHaveLength(1) // nothing chosen: nothing to give the account
  })
})
