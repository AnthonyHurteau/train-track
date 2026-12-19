import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { readFileSync } from 'node:fs'
import initScript from '../../public/theme-init.js?raw'
import { ACCENTS } from './theme'
import { mockFetch, type Call } from '@/__tests__/helpers'

// read from disk: vitest stubs out CSS imports, `?raw` included
const css = readFileSync(`${__dirname}/../styles/main.css`, 'utf8')

/** Controllable `prefers-color-scheme: dark` media query. */
function stubMatchMedia(dark: boolean) {
  const listeners = new Set<(e: { matches: boolean }) => void>()
  const mql = {
    matches: dark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.delete(fn),
    addListener: () => {},
    removeListener: () => {},
  }
  const still = { ...mql, media: '(prefers-reduced-motion: reduce)', matches: false }
  vi.stubGlobal('matchMedia', vi.fn((q: string) => (q.includes('reduced-motion') ? still : mql)))
  return (next: boolean) => {
    mql.matches = next
    listeners.forEach((fn) => fn({ matches: next }))
  }
}

async function loadModule() {
  vi.resetModules()
  const mod = await import('./theme')
  await nextTick()
  return mod
}
const load = async () => (await loadModule()).useTheme()

const accentAttr = () => document.documentElement.dataset.accent
const isDark = () => document.documentElement.classList.contains('dark')
const themeColor = () => document.querySelector('meta[name="theme-color"]')!.getAttribute('content')

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.className = ''
    delete document.documentElement.dataset.accent
    delete (document as { startViewTransition?: unknown }).startViewTransition
    document.head.innerHTML = '<meta name="theme-color" content="">'
  })

  it('defaults to system and follows the OS preference', async () => {
    const setOs = stubMatchMedia(true)
    const { mode } = await load()
    expect(mode.value).toBe('system')
    expect(isDark()).toBe(true)
    expect(themeColor()).toBe('#0b0b0f')

    setOs(false)
    await nextTick()
    expect(isDark()).toBe(false)
    expect(themeColor()).toBe('#fbf8f5')
  })

  it('restores the saved mode', async () => {
    stubMatchMedia(true)
    localStorage.setItem('tt-theme', 'light')
    const { mode } = await load()
    expect(mode.value).toBe('light')
    expect(isDark()).toBe(false)
  })

  it('every toggle flips the look; matching the OS returns to system', async () => {
    stubMatchMedia(true) // OS is dark
    const { mode, toggle } = await load()
    const seen: string[] = []
    for (let i = 0; i < 3; i++) {
      toggle()
      await nextTick()
      seen.push(`${mode.value}:${isDark()}:${localStorage.getItem('tt-theme')}`)
    }
    expect(seen).toEqual(['light:false:light', 'system:true:system', 'light:false:light'])
  })

  it('from a forced mode that matches the OS, toggling still flips', async () => {
    stubMatchMedia(false) // OS is light
    localStorage.setItem('tt-theme', 'light')
    const { mode, toggle } = await load()
    toggle()
    await nextTick()
    expect([mode.value, isDark()]).toEqual(['dark', true])
    toggle()
    await nextTick()
    expect([mode.value, isDark()]).toEqual(['system', false])
  })

  it('setMode picks a mode outright, saved; system keeps following the OS', async () => {
    const setOs = stubMatchMedia(false)
    const { mode, setMode } = await load()
    setMode('dark')
    expect([mode.value, isDark(), localStorage.getItem('tt-theme')]).toEqual(['dark', true, 'dark'])
    setOs(false)
    await nextTick()
    expect(isDark()).toBe(true) // forced dark ignores the OS
    setMode('system')
    expect(isDark()).toBe(false)
    setOs(true)
    await nextTick()
    expect(isDark()).toBe(true)
  })

  it('accent defaults to ember, is saved, restored, and junk falls back', async () => {
    stubMatchMedia(false)
    let t = await load()
    expect([t.accent.value, accentAttr()]).toEqual(['ember', 'ember'])
    t.setAccent('jade')
    expect([accentAttr(), localStorage.getItem('tt-accent')]).toEqual(['jade', 'jade'])

    t = await load()
    expect(t.accent.value).toBe('jade')

    localStorage.setItem('tt-accent', 'neon')
    localStorage.setItem('tt-theme', 'sepia')
    t = await load()
    expect([t.accent.value, t.mode.value, accentAttr()]).toEqual(['ember', 'system', 'ember'])
  })

  it('cross-fades with a view transition, applying the change inside it', async () => {
    stubMatchMedia(false)
    const seen: string[] = []
    const startViewTransition = vi.fn((cb: () => void) => {
      cb()
      seen.push(`${accentAttr()}:${isDark()}`) // the "after" snapshot sees the new look
    })
    Object.assign(document, { startViewTransition })
    const { setAccent, setMode } = await load()
    setAccent('iris')
    setMode('dark')
    setMode('dark') // no change, no transition
    expect(seen).toEqual(['iris:false', 'iris:true'])
  })

  it('no view transition for reduced motion', async () => {
    stubMatchMedia(false)
    vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: q.includes('reduced-motion'), addEventListener() {}, removeEventListener() {} })))
    const startViewTransition = vi.fn()
    Object.assign(document, { startViewTransition })
    const { setAccent } = await load()
    setAccent('ocean')
    expect(startViewTransition).not.toHaveBeenCalled()
    expect(accentAttr()).toBe('ocean')
  })

  it('the pre-paint script picks the language: <html lang> and its install manifest', () => {
    stubMatchMedia(false)
    for (const [chosen, want] of [['fr', 'fr'], ['en', 'en'], [null, 'en']] as const) {
      document.head.innerHTML = '<link rel="manifest" href="/manifest.webmanifest">'
      localStorage.clear()
      if (chosen) localStorage.setItem('tt-lang', chosen)
      new Function(initScript)()
      expect(document.documentElement.lang).toBe(want)
      expect(document.querySelector('link[rel="manifest"]')!.getAttribute('href')).toBe(want === 'fr' ? '/manifest.fr.webmanifest' : '/manifest.webmanifest')
    }
    document.head.innerHTML = ''
  })

  it('the pre-paint script (no flash) matches what the app applies', async () => {
    for (const [theme, os, accent] of [['system', true, 'berry'], ['light', true, 'ocean'], ['dark', false, null], [null, false, null]] as const) {
      localStorage.clear()
      if (theme) localStorage.setItem('tt-theme', theme)
      if (accent) localStorage.setItem('tt-accent', accent)
      stubMatchMedia(os)
      document.documentElement.className = ''
      delete document.documentElement.dataset.accent
      new Function(initScript)()
      const before = [isDark(), accentAttr(), themeColor()]
      await load()
      expect([isDark(), accentAttr(), themeColor()]).toEqual(before)
    }
  })
})

describe('theme on the account', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.className = ''
    delete document.documentElement.dataset.accent
    delete (document as { startViewTransition?: unknown }).startViewTransition
    document.head.innerHTML = '<meta name="theme-color" content="">'
    stubMatchMedia(false)
  })

  const puts = (calls: Call[]) =>
    calls.filter((c) => c.init.method === 'PUT').map((c) => [c.url, JSON.parse(c.init.body as string)])
  const flush = () => new Promise((r) => setTimeout(r, 0))

  it("applies the account's look on sign-in, without a transition, and keeps it locally", async () => {
    localStorage.setItem('tt-theme', 'light')
    const startViewTransition = vi.fn()
    Object.assign(document, { startViewTransition })
    const calls = mockFetch({ status: 200, body: { theme: 'dark', accent: 'ocean' } })
    const mod = await loadModule()
    const t = mod.useTheme()
    await mod.linkAccount()
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([['GET', '/api/preferences']])
    expect([t.mode.value, t.accent.value, isDark(), accentAttr()]).toEqual(['dark', 'ocean', true, 'ocean'])
    expect([localStorage.getItem('tt-theme'), localStorage.getItem('tt-accent')]).toEqual(['dark', 'ocean'])
    expect(startViewTransition).not.toHaveBeenCalled()
  })

  it("hands the account's weekly goal on, and forgets it on sign-out", async () => {
    mockFetch({ status: 200, body: { theme: 'dark', accent: 'ocean', weeklyGoal: 5 } })
    const mod = await loadModule()
    const goal = await import('./goal')
    await mod.linkAccount()
    expect(goal.weeklyGoal.value).toBe(5)
    mod.unlinkAccount()
    expect(goal.weeklyGoal.value).toBeUndefined()
  })

  it('a goal changed while the account is fetched stays: the fetched one is older', async () => {
    let answer!: (r: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => (answer = r))))
    const mod = await loadModule()
    const goal = await import('./goal')
    const linking = mod.linkAccount()
    void goal.setWeeklyGoal(5, 60_000)
    answer(new Response(JSON.stringify({ theme: 'dark', accent: 'ocean', weeklyGoal: 3 }), { status: 200 }))
    await linking
    expect(goal.weeklyGoal.value).toBe(5)
    goal.forgetGoal()
  })

  it('seeds an account that has nothing yet with the local look', async () => {
    localStorage.setItem('tt-theme', 'dark')
    localStorage.setItem('tt-accent', 'iris')
    const calls = mockFetch({ status: 200, body: {} }, { status: 200, body: { theme: 'dark', accent: 'iris' } })
    const mod = await loadModule()
    await mod.linkAccount()
    expect(puts(calls)).toEqual([['/api/preferences', { theme: 'dark', accent: 'iris' }]])
    expect(calls[1]!.init.headers).toMatchObject({ 'x-requested-with': 'train-track' })
    expect([isDark(), accentAttr()]).toEqual([true, 'iris'])
  })

  it('keeps a known half of the account, pushes the whole look back up', async () => {
    localStorage.setItem('tt-accent', 'jade')
    const calls = mockFetch({ status: 200, body: { theme: 'light', accent: 'neon' } }, { status: 200, body: {} })
    const mod = await loadModule()
    await mod.linkAccount()
    expect(puts(calls)).toEqual([['/api/preferences', { theme: 'light', accent: 'jade' }]])
  })

  it('saves changes to the account only while signed in, in order', async () => {
    const calls = mockFetch({ status: 200, body: { theme: 'system', accent: 'ember' } })
    const mod = await loadModule()
    const t = mod.useTheme()
    t.setAccent('berry') // signed out: local only
    await flush()
    expect(calls).toHaveLength(0)

    await mod.linkAccount() // the account's ember wins
    expect(t.accent.value).toBe('ember')
    t.setMode('dark')
    t.setAccent('jade')
    t.setAccent('jade') // no change, no save
    t.toggle()
    await vi.waitFor(() => expect(puts(calls)).toHaveLength(3)) // each save hashes its body first
    expect(puts(calls).map(([, b]) => b)).toEqual([
      { theme: 'dark', accent: 'ember' },
      { theme: 'dark', accent: 'jade' },
      { theme: 'system', accent: 'jade' },
    ])

    mod.unlinkAccount()
    t.setMode('light')
    await flush()
    expect(puts(calls)).toHaveLength(3)
  })

  it('saves the new look, not the old one, when the view transition runs its callback later', async () => {
    // Browsers call the update callback after taking the "before" snapshot, not synchronously.
    const pending: (() => void)[] = []
    Object.assign(document, { startViewTransition: vi.fn((cb: () => void) => pending.push(cb)) })
    const calls = mockFetch({ status: 200, body: { theme: 'system', accent: 'ember' } })
    const mod = await loadModule()
    const t = mod.useTheme()
    await mod.linkAccount()
    t.setAccent('jade')
    pending.splice(0).forEach((cb) => cb())
    await vi.waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls).map(([, b]) => b)).toEqual([{ theme: 'system', accent: 'jade' }])
  })

  it("a change made while the account's look loads is not undone", async () => {
    const calls = mockFetch({ status: 200, body: { theme: 'dark', accent: 'ocean' } }, { status: 200, body: {} })
    const mod = await loadModule()
    const t = mod.useTheme()
    const linking = mod.linkAccount()
    t.setAccent('berry')
    await linking
    await vi.waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect([t.mode.value, t.accent.value]).toEqual(['system', 'berry'])
    expect(puts(calls).map(([, b]) => b)).toEqual([{ theme: 'system', accent: 'berry' }])
  })

  it('failures leave the local look and never throw', async () => {
    localStorage.setItem('tt-accent', 'iris')
    mockFetch({ status: 500 }, { status: 500 })
    const mod = await loadModule()
    const t = mod.useTheme()
    await expect(mod.linkAccount()).resolves.toBeUndefined()
    expect(accentAttr()).toBe('iris')
    t.setMode('dark') // the save fails silently
    await flush()
    expect([isDark(), localStorage.getItem('tt-theme')]).toEqual([true, 'dark'])

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    await expect(mod.linkAccount()).resolves.toBeUndefined()
    t.setAccent('jade')
    await flush()
    expect(accentAttr()).toBe('jade')
  })
})

/** Linear sRGB (gamut-clipped) of an `oklch(L C H)` colour. */
function linear(c: number[]) {
  const [L = 0, C = 0, H = 0] = c
  const h = (H * Math.PI) / 180
  const a = C * Math.cos(h), b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clip = (x: number) => Math.min(1, Math.max(0, x))
  return [
    clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ] as const
}
const lumOf = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
/** WCAG relative luminance of an `oklch(L C H)` colour, or of linear sRGB given as `{ rgb }`. */
function luminance(c: number[] | { rgb: readonly number[] }) {
  return lumOf(Array.isArray(c) ? linear(c) : c.rgb)
}
/** `bg-x/15` over a background, as the browser paints it: blended in gamma-encoded sRGB. */
function overlay(c: number[], alpha: number, over: number[]) {
  const enc = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
  const dec = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  const [a, b] = [linear(c), linear(over)]
  return { rgb: a.map((v, i) => dec(alpha * enc(v) + (1 - alpha) * enc(b[i]!))) }
}

const contrast = (x: number[] | { rgb: readonly number[] }, y: number[] | { rgb: readonly number[] }) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** The `--name: oklch(...)` values of every rule whose selector list contains `selector` (later rules win). */
function tokens(selector: string) {
  const out: Record<string, number[]> = {}
  for (const [, sel = '', body = ''] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^}]*)\}/g)) {
    if (!sel.split(',').some((s) => s.trim() === selector)) continue
    for (const [, k = '', v = ''] of body.matchAll(/(--[\w-]+):\s*oklch\(([\d.\s]+)\)/g)) out[k] = v.trim().split(/\s+/).map(Number)
  }
  return out
}
/** One colour token of a rule; fails the test if the rule doesn't set it. */
function color(selector: string, name: string) {
  const c = tokens(selector)[name]
  expect(c, `${selector} ${name}`).toHaveLength(3)
  return c!
}

describe('accent palettes', () => {
  const white = [0.99, 0, 0]

  it.each(ACCENTS.map((a) => a.id))('%s has light and dark colours that read', (id) => {
    const [lightBg, darkBg] = [color(':root', '--bg-elev'), color('.dark', '--bg-elev')]
    const light = (n: string) => color(`[data-accent='${id}']`, n)
    const dark = (n: string) => color(`.dark[data-accent='${id}']`, n)
    // light: white button text on both gradient ends, accent text/links on the cards
    expect(contrast(white, light('--accent'))).toBeGreaterThanOrEqual(3)
    expect(contrast(white, light('--accent-2'))).toBeGreaterThanOrEqual(3)
    expect(contrast(light('--accent'), lightBg)).toBeGreaterThanOrEqual(3)
    // dark: accent text on the cards; white button text no worse than the original ember
    expect(contrast(dark('--accent'), darkBg)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(dark('--accent-2'), darkBg)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(white, dark('--accent'))).toBeGreaterThanOrEqual(2.55)
    // text in the accent colour (--accent-ink): small text, so >= 4.5 on every light background and tint
    const lights = [lightBg, color(':root', '--bg'), color(':root', '--surface')]
    for (const bg of [...lights, ...lights.map((b) => overlay(light('--accent'), 0.15, b))]) {
      expect(contrast(light('--accent-ink'), bg)).toBeGreaterThanOrEqual(4.5)
    }
    expect(dark('--accent-ink')).toEqual(dark('--accent'))
  })

  it('danger text reads (>= 4.5) on the cards and surfaces of both looks', () => {
    for (const [mode, bgs] of [[':root', ['--bg', '--bg-elev', '--surface']], ['.dark', ['--bg', '--bg-elev', '--surface']]] as const) {
      const danger = color(mode, '--danger')
      for (const bg of bgs) {
        // plain, and on its own tint (badges: `bg-danger/15 text-danger`)
        expect(contrast(danger, color(mode, bg)), `${mode} ${bg}`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(danger, overlay(danger, 0.15, color(mode, bg))), `${mode} ${bg} tint`).toBeGreaterThanOrEqual(4.5)
      }
      // Delete buttons: the page colour on solid danger
      expect(contrast(color(mode, '--bg'), danger), `${mode} button`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('every palette in the CSS is offered, and ember is the default', () => {
    const ids = [...css.matchAll(/^\[data-accent='(\w+)'\]/gm)].map((m) => m[1])
    expect(ids.sort()).toEqual(ACCENTS.map((a) => a.id).sort())
    expect(color(':root', '--accent')).toEqual(color(`[data-accent='ember']`, '--accent'))
    expect(color('.dark', '--accent')).toEqual(color(`.dark[data-accent='ember']`, '--accent'))
  })
})
