/* Train Track service worker. `pwa/vite-plugin.ts` writes it to dist/sw.js with the build's id and file list.
 *
 * - The whole build is precached under `tt-<build>`, so a version is always complete: an open page never
 *   mixes files of two deploys, and the app opens offline (the API still needs the network).
 * - Pages (navigations): network first, so an online launch always gets the deployed index.html; the
 *   cached one after NAV_TIMEOUT_MS or when offline.
 * - /api/*: never touched (no caching of user data, cookies and CSRF stay as they are).
 * - Everything else: the precache, else the network.
 * - A new build installs alongside; it takes over only when a page asks (`skip-waiting`, see src/lib/pwa.ts),
 *   then the old caches are deleted.
 */
const BUILD = '__BUILD__'
const PRECACHE = /*__PRECACHE__*/ []
const CACHE = 'tt-' + BUILD
const SHELL = '/index.html'
const NAV_TIMEOUT_MS = 3000

self.addEventListener('install', (event) => {
  // `reload` skips the HTTP cache, so a stale copy can't end up in a new version
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tt-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  if (req.mode === 'navigate') event.respondWith(page(req))
  else event.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)))
})

async function page(req) {
  const cached = () => caches.match(SHELL)
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS)),
    ])
    if (res) return res
    return (await cached()) || fetch(req)
  } catch (e) {
    const hit = await cached()
    if (hit) return hit
    throw e
  }
}
