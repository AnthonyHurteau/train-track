import { vi } from 'vitest'

export interface Call {
  url: string
  init: RequestInit
}

/** Stubs `fetch` with queued responses; returns the recorded calls. */
export function mockFetch(...responses: Array<{ status: number; body?: unknown; headers?: Record<string, string> }>) {
  const calls: Call[] = []
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const r = responses.shift() ?? { status: 500 }
    const body = r.status === 204 || r.body === undefined ? null : typeof r.body === 'string' ? r.body : JSON.stringify(r.body)
    return new Response(body, { status: r.status, headers: r.headers })
  })
  vi.stubGlobal('fetch', fetch)
  return calls
}
