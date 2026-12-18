import { computed, ref, watchEffect } from 'vue'
import { usePreferredDark } from '@vueuse/core'
import { api } from './api'
import { forgetGoal, goalEdits, receivedGoal } from './goal'
import { languageEdits, linkLanguage, receivedLanguage, unlinkLanguage } from './i18n'
import { queuePrefs } from './prefs-queue'

export type ThemeMode = 'light' | 'dark' | 'system'
export type AccentId = 'ember' | 'ocean' | 'jade' | 'iris' | 'berry'

/**
 * Accent palettes. The colours live in `styles/main.css` (`[data-accent='…']`, light and dark), so
 * `public/theme-init.js` can apply the saved one before the first paint. Any element with
 * `data-accent` takes that palette's tokens: the chooser's swatches use it to preview themselves.
 */
export const ACCENTS: { id: AccentId; label: string }[] = [
  { id: 'ember', label: 'Ember' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'jade', label: 'Jade' },
  { id: 'iris', label: 'Iris' },
  { id: 'berry', label: 'Berry' },
]

export const THEME_KEY = 'tt-theme'
export const ACCENT_KEY = 'tt-accent'
const MODES: ThemeMode[] = ['light', 'dark', 'system']
const ACCENT_IDS = ACCENTS.map((a) => a.id)

const valid = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined =>
  allowed.includes(v as T) ? (v as T) : undefined
const saved = <T extends string>(key: string, allowed: readonly T[], fallback: T): T =>
  valid(localStorage.getItem(key), allowed) ?? fallback

const mode = ref<ThemeMode>(saved(THEME_KEY, MODES, 'system'))
const accent = ref<AccentId>(saved(ACCENT_KEY, ACCENT_IDS, 'ember'))
const prefersDark = usePreferredDark()

const isDark = computed(() => mode.value === 'dark' || (mode.value === 'system' && prefersDark.value))

function apply() {
  const root = document.documentElement
  const dark = isDark.value
  root.classList.toggle('dark', dark)
  root.dataset.accent = accent.value
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0b0f' : '#fbf8f5')
  localStorage.setItem(THEME_KEY, mode.value)
  localStorage.setItem(ACCENT_KEY, accent.value)
}

// Also picks up the OS switching light/dark while in system mode.
watchEffect(apply)

/**
 * A user's change: cross-fades the whole page into the new look where the browser can (View
 * Transitions), then saves it to the account. The browser runs the transition's callback later (after
 * its "before" snapshot), so the save goes in there too: saved any earlier, it would send the old look.
 */
function change(update: () => void) {
  edits++ // now, so an account fetch already in flight doesn't overwrite it
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const run = () => {
    update()
    apply() // synchronously, so the transition's "after" snapshot has it
    void save()
  }
  if (doc.startViewTransition && !still) doc.startViewTransition(run)
  else run()
}

/*
 * Account sync. The local copy (localStorage, applied pre-paint by `public/theme-init.js`) always
 * comes first; when signed in, the account's saved look wins once it arrives, and every change is
 * saved to the account. Any failure just leaves the local look: theming never depends on the API.
 */
interface AccountPrefs {
  theme?: string
  accent?: string
  /** Not the look: handed to `lib/goal`. */
  weeklyGoal?: number
  /** Not the look: handed to `lib/i18n`. */
  language?: string
}

let linked = false
/** Counts local changes, so a fetch still in flight doesn't undo one the user just made. */
let edits = 0
let saving: Promise<unknown> = Promise.resolve()

/** Saves the current look to the account (in order with every preferences save, silently). */
function save(): Promise<unknown> {
  if (!linked) return saving
  const body = { theme: mode.value, accent: accent.value }
  saving = queuePrefs(() => api.put('/preferences', body))
  return saving
}

/**
 * Signed in: load the account's look and apply it (no transition), or seed the account with the
 * local one if it has none yet. From now on, changes are saved to the account.
 */
export async function linkAccount(): Promise<void> {
  linked = true
  linkLanguage()
  const before = edits
  const goalBefore = goalEdits()
  const languageBefore = languageEdits()
  let prefs: AccountPrefs
  try {
    prefs = await api.get<AccountPrefs>('/preferences')
  } catch {
    return
  }
  if (!linked) return // signed out meanwhile
  // a goal changed here meanwhile is newer than the one fetched
  if (goalEdits() === goalBefore) receivedGoal(prefs?.weeklyGoal)
  void receivedLanguage(prefs?.language, languageBefore)
  if (edits !== before) return // the user's newer change was saved
  const m = valid(prefs?.theme, MODES)
  const a = valid(prefs?.accent, ACCENT_IDS)
  if (m) mode.value = m
  if (a) accent.value = a
  apply()
  if (!m || !a) await save()
}

/** Signed out: keep the look, stop saving it to an account. */
export function unlinkAccount() {
  linked = false
  unlinkLanguage()
  forgetGoal()
}

export function useTheme() {
  const setMode = (m: ThemeMode) => m !== mode.value && change(() => (mode.value = m))
  const setAccent = (a: AccentId) => a !== accent.value && change(() => (accent.value = a))
  /**
   * Flip what you see. If the result matches the OS preference, go back to
   * following the OS, so the app tracks it again (e.g. automatic dark at night).
   */
  const toggle = () => {
    const wantDark = !isDark.value
    setMode(wantDark === prefersDark.value ? 'system' : wantDark ? 'dark' : 'light')
  }
  return { mode, accent, isDark, setMode, setAccent, toggle }
}
