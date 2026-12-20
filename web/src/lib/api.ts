/** Thin fetch wrapper. Same-origin only; the session lives in an HttpOnly cookie. */
import { isDemo } from './demo'
import { hasKey, list, t, type Vars } from './i18n' // a cycle (i18n saves through api): each only calls the other in functions

/**
 * A refused request. `message` is the API's English (for logs); what the user reads is `errorText(e)`: the
 * words for its `reason` (the API's `Msg` code, `api/src/msg.rs`) with its `vars`, in the app's language.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfter?: number,
    public reason?: string,
    public vars: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

/** A save made from an older version than the stored one: another device saved in between (409 `stale`). */
export const isStale = (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === 'stale'
/** What a stale save says. */
export const staleMessage = () => t('error.stale')

/**
 * What to tell the user about a failed request, in the app's language: the message for its reason
 * (`api.<reason>`, else `api.<code>`), lists written the language's way, a field by its name, "Block n: …"
 * when it's in a workout's block. `fallback` for anything else: a reason with no message (`invalid`: the app
 * sent something it shouldn't, the English says what), a network failure, a server error.
 */
export function errorText(e: unknown, fallback: string): string {
  if (!(e instanceof ApiError)) return fallback
  if (e.code === 'stale') return staleMessage()
  if (e.code === 'too_many_attempts') return t('api.too_many_attempts', { n: Math.ceil((e.retryAfter ?? 900) / 60) })
  const key = `api.${e.reason ?? e.code}`
  if (!hasKey(key)) return fallback
  const vars: Vars = {}
  for (const [k, v] of Object.entries(e.vars)) {
    const field = `api.field.${String(v)}`
    vars[k] = Array.isArray(v) ? list(v.map(String)) : k === 'field' && hasKey(field) ? t(field) : typeof v === 'number' ? v : String(v)
  }
  const text = t(key, vars)
  return typeof e.vars.block === 'number' ? t('api.inBlock', { block: e.vars.block, message: text }) : text
}

/** CloudFront OAC signs requests to the Lambda URL; for bodies it needs the payload hash from the client. */
export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Told when the session is gone mid-use (a 401 from anything but /auth/*): set by `main.ts`. */
let unauthorized: (() => void) | undefined
export const onUnauthorized = (fn: () => void) => void (unauthorized = fn)

/**
 * `keepalive`: the request outlives the page (sent as the app goes to the background). `more`: told the
 * answer's `x-more` (a page of logs cut short by size: there may be more; the demo never cuts one).
 */
interface RequestOptions {
  keepalive?: boolean
  more?: (more: boolean) => void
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
    const vars = data.vars && typeof data.vars === 'object' && !Array.isArray(data.vars) ? data.vars : undefined
    throw new ApiError(res.status, data.error ?? 'error', data.message ?? res.statusText, retry, typeof data.reason === 'string' ? data.reason : undefined, vars)
  }
  opts.more?.(res.headers.get('x-more') === 'true')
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
  get: <T>(p: string, o?: RequestOptions) => request<T>('GET', p, undefined, o),
  post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  put: <T>(p: string, b: unknown, o?: RequestOptions) => request<T>('PUT', p, b, o),
  patch: <T>(p: string, b: unknown) => request<T>('PATCH', p, b),
  del: <T>(p: string, o?: RequestOptions) => request<T>('DELETE', p, undefined, o),
}
