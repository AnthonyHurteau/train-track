/**
 * Demo mode: "Try the demo" on the login screen. The app runs as usual, but every API call is answered
 * in the browser by a fake backend (`lib/demo/server`, loaded only once the demo starts: its own chunk).
 * No request leaves the browser. The demo lives in sessionStorage: it survives a reload, and closing the
 * tab or leaving the demo (Settings → Leave demo, which is the sign-out) wipes it.
 *
 * This file is in the main bundle: keep it tiny, with no import of `lib/demo/*`.
 */

/** sessionStorage: present while this tab is in the demo: '1', or 'empty' for a demo with no history (a new account). */
export const DEMO_KEY = 'tt.demo'
/** sessionStorage: the demo's data (library, logs, equipment, look), see `lib/demo/server`. */
export const DEMO_STATE_KEY = 'tt.demo.state'
/** The demo's account name: capitalised, so no real account (lowercase only) can ever have it. */
export const DEMO_USER = 'Demo'
/** sessionStorage: the device's look (theme, accent) before the demo, put back on leaving it. */
export const DEMO_LOOK_KEY = 'tt.demo.look'
/** localStorage keys of the look (`lib/theme`'s THEME_KEY, ACCENT_KEY; not imported: this file stays tiny). */
const LOOK_KEYS = ['tt-theme', 'tt-accent']

/**
 * Where the session in progress is kept (`lib/session` ACTIVE_KEY): this tab's sessionStorage in the demo,
 * so the demo never touches, or wipes, a real account's unfinished workout in localStorage.
 */
export function sessionStore(): Storage {
  return isDemo() ? sessionStorage : localStorage
}

function demoValue(): string | null {
  try {
    return sessionStorage.getItem(DEMO_KEY)
  } catch {
    return null
  }
}

export function isDemo(): boolean {
  const v = demoValue()
  return v === '1' || v === 'empty'
}

/** The demo started with no history: what a new account sees. */
export function isEmptyDemo(): boolean {
  return demoValue() === 'empty'
}

/** Starts the demo (with ~8 weeks of history, or `empty`: none): a full page load, so the app starts over against the fake backend. */
export function startDemo(opts: { empty?: boolean } = {}) {
  sessionStorage.setItem(DEMO_KEY, opts.empty ? 'empty' : '1')
  sessionStorage.removeItem(DEMO_STATE_KEY)
  sessionStorage.setItem(DEMO_LOOK_KEY, JSON.stringify(LOOK_KEYS.map((k) => localStorage.getItem(k))))
  window.location.replace('/')
}

/**
 * Forgets the demo (its data and session in progress too) and puts the device's look back as it was. The
 * caller then reloads (sign-out goes to /login).
 */
export function endDemo() {
  try {
    const look = JSON.parse(sessionStorage.getItem(DEMO_LOOK_KEY) ?? 'null')
    if (Array.isArray(look)) LOOK_KEYS.forEach((k, i) => (typeof look[i] === 'string' ? localStorage.setItem(k, look[i]) : localStorage.removeItem(k)))
  } catch {
    // keep the look as it is
  }
  for (const k of [DEMO_KEY, DEMO_STATE_KEY, DEMO_LOOK_KEY, 'tt.session']) sessionStorage.removeItem(k)
}
