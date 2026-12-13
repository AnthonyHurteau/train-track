/**
 * Service worker registration and updates (the worker is pwa/sw.js).
 *
 * A deploy reaches an open app like this: the browser checks /sw.js on load and whenever the app comes
 * back to the foreground; a new build installs in the background and waits. On the next page change the
 * router loads the target page fresh under the new version (`takeUpdate`), so an update never lands
 * mid-screen and never loses what is on it (an unfinished workout lives in localStorage and resumes).
 */
let waiting: ServiceWorker | null = null

/** A new version is installed and waiting for a page change. */
export const updateWaiting = () => waiting !== null

export async function registerServiceWorker(container: ServiceWorkerContainer | undefined = navigator.serviceWorker) {
  if (!container) return
  const reg = await container.register('/sw.js')
  // only an update waits: on a first install there is no old version to replace
  const note = (w: ServiceWorker | null) => {
    if (w?.state === 'installed' && container.controller) waiting = w
  }
  note(reg.waiting)
  reg.addEventListener('updatefound', () => {
    const w = reg.installing
    w?.addEventListener('statechange', () => note(w))
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reg.update().catch(() => {})
  })
}

/**
 * Router hook: with a new version waiting, activate it and load `to` fresh (returns true: cancel the
 * in-app navigation). Falls back to a plain load if the worker doesn't take over within `timeout`.
 */
export function takeUpdate(to: string, container: ServiceWorkerContainer | undefined = navigator.serviceWorker, timeout = 1500): boolean {
  if (!waiting || !container) return false
  const w = waiting
  waiting = null
  let gone = false
  const go = () => {
    if (gone) return
    gone = true
    window.location.assign(to)
  }
  container.addEventListener('controllerchange', go, { once: true })
  setTimeout(go, timeout)
  w.postMessage('skip-waiting')
  return true
}

/** Tests only. */
export function _reset() {
  waiting = null
}
