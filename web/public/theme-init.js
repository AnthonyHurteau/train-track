// Applies the saved theme before the first paint (no flash). Mirrors `src/lib/theme.ts`.
(function () {
  var t = localStorage.getItem('tt-theme') || 'system'
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  var root = document.documentElement
  root.classList.toggle('dark', dark)
  root.dataset.accent = localStorage.getItem('tt-accent') || 'ember'
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', dark ? '#0b0b0f' : '#fbf8f5')
})()
