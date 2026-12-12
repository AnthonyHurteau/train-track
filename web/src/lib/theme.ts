import { computed, ref, watchEffect } from 'vue'
import { usePreferredDark } from '@vueuse/core'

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

const saved = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  const v = localStorage.getItem(key) as T | null
  return v && allowed.includes(v) ? v : fallback
}

const mode = ref<ThemeMode>(saved(THEME_KEY, MODES, 'system'))
const accent = ref<AccentId>(
  saved(
    ACCENT_KEY,
    ACCENTS.map((a) => a.id),
    'ember',
  ),
)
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

/** Cross-fades the whole page into the new look where the browser can (View Transitions). */
function change(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const run = () => {
    update()
    apply() // synchronously, so the transition's "after" snapshot has it
  }
  if (doc.startViewTransition && !still) doc.startViewTransition(run)
  else run()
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
