import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildServiceWorker } from './vite-plugin'

function dist(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'tt-sw-'))
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(dir, p, '..'), { recursive: true })
    writeFileSync(join(dir, p), body)
  }
  return dir
}

const BUILD = { 'index.html': '<html>', 'assets/app-abc.js': 'js', 'icons/icon-192.png': 'png', 'sw.js': 'old', 'assets/app-abc.js.map': '{}', 'screenshots/wide-today.webp': 'webp' }

describe('buildServiceWorker', () => {
  it('precaches every built file but itself, source maps and the install screenshots', () => {
    const sw = buildServiceWorker(dist(BUILD))
    expect(sw).toContain('["/assets/app-abc.js","/icons/icon-192.png","/index.html"]')
    expect(sw).not.toContain('__BUILD__')
    expect(sw).not.toContain('__PRECACHE__')
  })

  it('the build id changes exactly when a deployed file changes', () => {
    const id = (files: Record<string, string>) => /const BUILD = "(\w+)"/.exec(buildServiceWorker(dist(files)))![1]
    expect(id(BUILD)).toBe(id({ ...BUILD }))
    expect(id(BUILD)).toBe(id({ ...BUILD, 'sw.js': 'other' }))
    expect(id(BUILD)).not.toBe(id({ ...BUILD, 'index.html': '<html lang="en">' }))
    expect(id(BUILD)).not.toBe(id({ ...BUILD, 'icons/new.png': 'png' }))
  })

  it('refuses a worker source without its placeholders', () => {
    expect(() => buildServiceWorker(dist(BUILD), 'const BUILD = 1')).toThrow(/placeholders/)
  })
})

// ── the worker itself, run against fake caches and network ──────────────────────────────────────────

type Handler = (e: any) => void
const ORIGIN = 'https://tt.example'

function boot(source: string) {
  const handlers: Record<string, Handler> = {}
  const stores = new Map<string, Map<string, string>>()
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map())
      const m = stores.get(name)!
      return { addAll: async (reqs: Request[]) => reqs.forEach((r) => m.set(new URL(r.url, ORIGIN).pathname, `cached ${new URL(r.url, ORIGIN).pathname}`)) }
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (req: Request | string, opts?: { ignoreSearch?: boolean }) => {
      const url = new URL(typeof req === 'string' ? req : req.url, ORIGIN)
      void opts
      for (const m of stores.values()) if (m.has(url.pathname)) return new Response(m.get(url.pathname))
      return undefined
    },
  }
  const self = {
    location: new URL(ORIGIN),
    addEventListener: (type: string, h: Handler) => (handlers[type] = h),
    skipWaiting: vi.fn(),
    clients: {
      claim: vi.fn(async () => {}),
      windows: [] as { url: string; focus: ReturnType<typeof vi.fn> }[],
      matchAll: vi.fn(async () => self.clients.windows),
      openWindow: vi.fn(async () => {}),
    },
    registration: { showNotification: vi.fn(async () => {}) },
  }
  const fetch = vi.fn(async (req: Request) => new Response(`network ${new URL(req.url).pathname}`))
  // Request in node needs absolute URLs: the worker's are root-relative
  class Req extends Request {
    constructor(input: string | Request, init?: RequestInit) {
      super(typeof input === 'string' ? new URL(input, ORIGIN) : input, init)
    }
  }
  new Function('self', 'caches', 'fetch', 'Request', source)(self, caches, fetch, Req)

  const wait = async (type: string, data?: unknown) => {
    let p: Promise<unknown> = Promise.resolve()
    handlers[type]!({ data, waitUntil: (x: Promise<unknown>) => (p = x) })
    await p
  }
  const request = async (path: string, init: { method?: string; mode?: 'navigate' } = {}) => {
    const req = new Request(new URL(path, ORIGIN), { method: init.method })
    if (init.mode) Object.defineProperty(req, 'mode', { value: init.mode })
    let res: Promise<Response> | undefined
    handlers.fetch!({ request: req, respondWith: (r: Promise<Response>) => (res = r) })
    return res ? (await res).text() : 'passthrough'
  }
  return { self, stores, fetch, wait, request, handlers }
}

describe('sw.js', () => {
  let sw: ReturnType<typeof boot>
  beforeEach(async () => {
    sw = boot(buildServiceWorker(dist(BUILD)))
    await sw.wait('install')
  })
  afterEach(() => vi.useRealTimers())

  it('install precaches the build under its own cache', () => {
    const [name, files] = [...sw.stores.entries()][0]!
    expect(name).toMatch(/^tt-\w{12}$/)
    expect([...files.keys()].sort()).toEqual(['/assets/app-abc.js', '/icons/icon-192.png', '/index.html'])
  })

  it('activate deletes earlier versions (only ours) and takes the open pages', async () => {
    const current = [...sw.stores.keys()][0]!
    sw.stores.set('tt-oldbuild0000', new Map())
    sw.stores.set('someone-else', new Map())
    await sw.wait('activate')
    expect([...sw.stores.keys()].sort()).toEqual([current, 'someone-else'].sort())
    expect(sw.self.clients.claim).toHaveBeenCalled()
  })

  it('never touches the API or other methods', async () => {
    expect(await sw.request('/api/logs')).toBe('passthrough')
    expect(await sw.request('/api/auth/me', { mode: 'navigate' })).toBe('passthrough')
    expect(await sw.request('/index.html', { method: 'POST' })).toBe('passthrough')
    expect(sw.fetch).not.toHaveBeenCalled()
  })

  it('files: the precache first, the network for anything else', async () => {
    expect(await sw.request('/assets/app-abc.js')).toBe('cached /assets/app-abc.js')
    expect(sw.fetch).not.toHaveBeenCalled()
    expect(await sw.request('/assets/lazy-new.js')).toBe('network /assets/lazy-new.js')
  })

  it('pages: the network first (a deploy shows at once)', async () => {
    expect(await sw.request('/history?tab=progress', { mode: 'navigate' })).toBe('network /history')
  })

  it('pages offline: the cached shell', async () => {
    sw.fetch.mockRejectedValue(new TypeError('offline'))
    expect(await sw.request('/history', { mode: 'navigate' })).toBe('cached /index.html')
  })

  it('pages the server fails (5xx, a 403 mid-deploy): the cached shell, not the error', async () => {
    sw.fetch.mockResolvedValue(new Response('<Error>AccessDenied</Error>', { status: 403 }))
    expect(await sw.request('/history', { mode: 'navigate' })).toBe('cached /index.html')
    sw.fetch.mockResolvedValue(new Response('bad gateway', { status: 502 }))
    expect(await sw.request('/', { mode: 'navigate' })).toBe('cached /index.html')
  })

  it('a failed page with nothing cached: the error as it came', async () => {
    sw.stores.clear()
    sw.fetch.mockResolvedValue(new Response('bad gateway', { status: 502 }))
    expect(await sw.request('/', { mode: 'navigate' })).toBe('bad gateway')
  })

  it('pages on a network that hangs: the cached shell after 3 s', async () => {
    vi.useFakeTimers()
    sw.fetch.mockReturnValue(new Promise(() => {}))
    const page = sw.request('/', { mode: 'navigate' })
    await vi.advanceTimersByTimeAsync(3000)
    expect(await page).toBe('cached /index.html')
  })

  it("a push shows the rest alert (one at a time), whatever it carries", async () => {
    await sw.wait('push', { json: () => ({ title: "Rest's over", body: 'Next: Floor press', tag: 'rest', url: '/session' }) })
    expect(sw.self.registration.showNotification).toHaveBeenCalledWith("Rest's over", expect.objectContaining({ body: 'Next: Floor press', tag: 'rest', renotify: true, data: { url: '/session' } }))
    await sw.wait('push', { json: () => { throw new Error('not json') } })
    expect(sw.self.registration.showNotification).toHaveBeenLastCalledWith("Rest's over", expect.objectContaining({ body: '', tag: 'rest' }))
  })

  it('tapping the alert brings the app back, or opens it on the session', async () => {
    const click = (data: unknown) => {
      let p: Promise<unknown> = Promise.resolve()
      sw.handlers.notificationclick!({ notification: { close: vi.fn(), data }, waitUntil: (x: Promise<unknown>) => (p = x) })
      return p
    }
    await click({ url: '/session' })
    expect(sw.self.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/session`)
    const win = { url: `${ORIGIN}/history`, focus: vi.fn() }
    sw.self.clients.windows.push(win)
    await click({ url: '/session' })
    expect(win.focus).toHaveBeenCalledOnce()
    expect(sw.self.clients.openWindow).toHaveBeenCalledOnce()
  })

  it('a page asks the waiting version to take over', async () => {
    await sw.wait('message', 'skip-waiting')
    expect(sw.self.skipWaiting).toHaveBeenCalledOnce()
  })
})
