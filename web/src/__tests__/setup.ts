// happy-dom's Web Animations reject `finished` with AbortError when an element
// unmounts mid-animation; motion-v falls back to JS animation without it.
delete (Element.prototype as { animate?: unknown }).animate

// No network in tests. A test mocks fetch (`mockFetch`); between tests `unstubGlobals` puts back this one, so
// a request still in flight from the test before (a late load, a save) used to reach happy-dom's real fetch:
// "ECONNREFUSED localhost:3000", now and then, under load. Here it goes nowhere: it never settles (nothing
// waits on it any more) and says what it was.
const offline = (input: RequestInfo | URL) => {
  console.warn(`fetch with no mock (no network in tests): ${String(input instanceof Request ? input.url : input)}`)
  return new Promise<Response>(() => {})
}
Object.defineProperty(globalThis, 'fetch', { value: offline, writable: true, configurable: true })
if (typeof window !== 'undefined') Object.defineProperty(window, 'fetch', { value: offline, writable: true, configurable: true })

// Tests read the English words: the device says English, and each test starts with no language chosen
// (a test of French chooses it, `setLanguage('fr')`).
import { beforeEach } from 'vitest'
import { resetLanguage } from '@/lib/i18n'
Object.defineProperty(navigator, 'languages', { value: ['en-US'], configurable: true })
beforeEach(() => resetLanguage(['en-US']))
