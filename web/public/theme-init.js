// Applies the saved theme (and the language, for `<html lang>` and the install manifest) before the first paint (no flash). Mirrors `src/lib/theme.ts`.
(function () {
  var t = localStorage.getItem('tt-theme') || 'system'
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  var root = document.documentElement
  root.classList.toggle('dark', dark)
  root.dataset.accent = localStorage.getItem('tt-accent') || 'ember'
  // the language (`src/lib/i18n.ts`): chosen, else the device's first of English / French, else English
  var lang = localStorage.getItem('tt-lang')
  var langs = navigator.languages || [navigator.language]
  for (var i = 0; lang !== 'en' && lang !== 'fr' && i < langs.length; i++) lang = String(langs[i] || '').slice(0, 2).toLowerCase()
  root.lang = lang === 'fr' ? 'fr' : 'en'
  var manifest = document.querySelector('link[rel="manifest"]')
  if (manifest && root.lang === 'fr') manifest.setAttribute('href', '/manifest.fr.webmanifest')
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', dark ? '#0b0b0f' : '#fbf8f5')
})()
