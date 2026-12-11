import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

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
  vi.stubGlobal('matchMedia', vi.fn(() => mql))
  return (next: boolean) => {
    mql.matches = next
    listeners.forEach((fn) => fn({ matches: next }))
  }
}

async function load() {
  vi.resetModules()
  const mod = await import('./theme')
  await nextTick()
  return mod.useTheme()
}

const isDark = () => document.documentElement.classList.contains('dark')
const themeColor = () => document.querySelector('meta[name="theme-color"]')!.getAttribute('content')

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.className = ''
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
})
