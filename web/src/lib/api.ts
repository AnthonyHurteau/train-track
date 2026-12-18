/** Thin fetch wrapper. Same-origin only; the session lives in an HttpOnly cookie. */
import { isDemo } from './demo'
import { t } from './i18n' // a cycle (i18n saves through api): each only calls the other in functions

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number) {
    super(message)
  }
}

/** A save made from an older version than the stored one: another device saved in between (409 `stale`). */
export const isStale = (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === 'stale'
/** What a stale save says. */
export const staleMessage = () => t('error.stale')

/** CloudFront OAC signs requests to the Lambda URL; for bodies it needs the payload hash from the client. */
export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Told when the session is gone mid-use (a 401 from anything but /auth/*): set by `main.ts`. */
let unauthorized: (() => void) | undefined
export const onUnauthorized = (fn: () => void) => void (unauthorized = fn)

/** `keepalive`: the request outlives the page (sent as the app goes to the background). */
interface RequestOptions {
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

/**
 * A JSON request sent in this very call (its body hashed ahead, `sha256Hex`), with `keepalive`: for a page
 * being closed, where nothing awaited would run. Not for the demo (its backend answers asynchronously).
 */
export function sendNow(method: string, path: string, payload: string, sha: string): Promise<Response> {
  return fetch(`/api${path}`, {
    method,
    headers: { 'x-requested-with': 'train-track', 'content-type': 'application/json', 'x-amz-content-sha256': sha },
    body: payload,
    credentials: 'same-origin',
    keepalive: true,
  })
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  put: <T>(p: string, b: unknown, o?: RequestOptions) => request<T>('PUT', p, b, o),
  patch: <T>(p: string, b: unknown) => request<T>('PATCH', p, b),
  del: <T>(p: string, o?: RequestOptions) => request<T>('DELETE', p, undefined, o),
}
