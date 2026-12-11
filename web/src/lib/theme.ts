import { ref, watchEffect } from 'vue'
import { usePreferredDark } from '@vueuse/core'

export type ThemeMode = 'light' | 'dark' | 'system'

const mode = ref<ThemeMode>((localStorage.getItem('tt-theme') as ThemeMode) || 'system')
const prefersDark = usePreferredDark()

watchEffect(() => {
  const dark = mode.value === 'dark' || (mode.value === 'system' && prefersDark.value)
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0b0f' : '#fbf8f5')
  localStorage.setItem('tt-theme', mode.value)
})

export function useTheme() {
  const cycle = () => {
    mode.value = mode.value === 'system' ? 'dark' : mode.value === 'dark' ? 'light' : 'system'
  }
  return { mode, cycle }
}
