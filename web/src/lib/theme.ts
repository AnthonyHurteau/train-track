import { computed, ref, watchEffect } from 'vue'
import { usePreferredDark } from '@vueuse/core'

export type ThemeMode = 'light' | 'dark' | 'system'

const mode = ref<ThemeMode>((localStorage.getItem('tt-theme') as ThemeMode) || 'system')
const prefersDark = usePreferredDark()

const isDark = computed(() => mode.value === 'dark' || (mode.value === 'system' && prefersDark.value))

watchEffect(() => {
  const dark = isDark.value
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0b0f' : '#fbf8f5')
  localStorage.setItem('tt-theme', mode.value)
})

export function useTheme() {
  /**
   * Flip what you see. If the result matches the OS preference, go back to
   * following the OS, so the app tracks it again (e.g. automatic dark at night).
   */
  const toggle = () => {
    const wantDark = !isDark.value
    mode.value = wantDark === prefersDark.value ? 'system' : wantDark ? 'dark' : 'light'
  }
  return { mode, isDark, toggle }
}
