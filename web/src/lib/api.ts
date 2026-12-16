/** Thin fetch wrapper. Same-origin only; the session lives in an HttpOnly cookie. */
import { isDemo } from './demo'

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number) {
    super(message)
  }
}

/** CloudFront OAC signs requests to the Lambda URL; for bodies it needs the payload hash from the client. */
async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Told when the session is gone mid-use (a 401 from anything but /auth/*): set by `main.ts`. */
let unauthorized: (() => void) | undefined
export const onUnauthorized = (fn: () => void) => void (unauthorized = fn)

/** `keepalive`: the request outlives the page (sent as the app goes to the background). */
export interface RequestOptions {
  keepalive?: boolean
}

async function request<T>(method: string, path: string, body?: unknown, opts: RequestOptions = {}): Promise<T> {
  // the demo: answered in the browser, never sent (its fake backend is a chunk of its own, loaded here)
  if (isDemo()) return (await import('./demo/server')).handle<T>(method, path, body)
  const headers: Record<string, string> = { 'x-requested-with': 'train-track' }
  const payload = body === undefined ? undefined : JSON.stringify(body)
  if (payload !== undefined) {
    headers['content-type'] = 'application/json'
    headers['x-amz-content-sha256'] = await sha256Hex(payload)
  }
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: payload,
    credentials: 'same-origin',
    ...(opts.keepalive ? { keepalive: true } : {}),
  })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) unauthorized?.()
    const retry = Number(res.headers.get('retry-after')) || undefined
    throw new ApiError(res.status, data.error ?? 'error', data.message ?? res.statusText, retry)
  }
  return data as T
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  put: <T>(p: string, b: unknown, o?: RequestOptions) => request<T>('PUT', p, b, o),
  patch: <T>(p: string, b: unknown) => request<T>('PATCH', p, b),
  del: <T>(p: string, o?: RequestOptions) => request<T>('DELETE', p, undefined, o),
}
