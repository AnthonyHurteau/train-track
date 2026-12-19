import { describe, expect, it, vi } from 'vitest'
import { api, ApiError, onUnauthorized } from './api'
import { mockFetch } from '@/__tests__/helpers'

const headersOf = (init: RequestInit) => init.headers as Record<string, string>

describe('api', () => {
  it('a 401 mid-use tells the app (the session is gone); one from sign-in itself does not', async () => {
    const lost = vi.fn()
    onUnauthorized(lost)
    mockFetch({ status: 401, body: { error: 'unauthorized' } }, { status: 401, body: { error: 'unauthorized' } })
    await api.get('/logs').catch(() => {})
    await api.post('/auth/login', {}).catch(() => {})
    expect(lost).toHaveBeenCalledOnce()
    onUnauthorized(() => {})
  })

  it('GET sends the CSRF header, no body and no payload hash', async () => {
    const calls = mockFetch({ status: 200, body: { ok: true } })
    expect(await api.get('/health')).toEqual({ ok: true })
    const [{ url, init }] = calls as [(typeof calls)[0]]
    expect(url).toBe('/api/health')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('same-origin')
    expect(init.body).toBeUndefined()
    expect(headersOf(init)).toEqual({ 'x-requested-with': 'train-track' })
  })

  it('POST sends JSON with the SHA-256 of the exact body', async () => {
    const calls = mockFetch({ status: 200, body: {} })
    await api.post('/x', { a: 'b' })
    const init = calls[0]!.init
    expect(init.body).toBe('{"a":"b"}')
    expect(headersOf(init)).toEqual({
      'x-requested-with': 'train-track',
      'content-type': 'application/json',
      // sha256('{"a":"b"}')
      'x-amz-content-sha256': expect.stringMatching(/^[0-9a-f]{64}$/),
    })
  })

  it('payload hash matches a known vector', async () => {
    const calls = mockFetch({ status: 200, body: {} }, { status: 200, body: {} })
    await api.post('/x') // body defaults to {}
    expect(calls[0]!.init.body).toBe('{}')
    expect(headersOf(calls[0]!.init)['x-amz-content-sha256']).toBe(
      '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
    )
    await api.put('/x', 'abc')
    expect(calls[1]!.init.method).toBe('PUT')
    expect(calls[1]!.init.body).toBe('"abc"')
  })

  it('DELETE carries the CSRF header and returns undefined on 204', async () => {
    const calls = mockFetch({ status: 204 })
    expect(await api.del('/thing/1')).toBeUndefined()
    expect(calls[0]!.init.method).toBe('DELETE')
    expect(headersOf(calls[0]!.init)['x-requested-with']).toBe('train-track')
  })

  it('throws ApiError with server code, message and retry-after', async () => {
    mockFetch({ status: 429, body: { error: 'too_many_attempts', message: 'slow down' }, headers: { 'retry-after': '42' } })
    const err = await api.post('/auth/login', {}).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 429, code: 'too_many_attempts', message: 'slow down', retryAfter: 42 })
  })

  it("keeps a refusal's reason and values, for the words in the app's language", async () => {
    mockFetch({ status: 409, body: { error: 'in_use', message: 'used in Arms', reason: 'used_in', vars: { workouts: ['Arms'] } } })
    const err = await api.del('/exercises/x').catch((e) => e)
    expect(err).toMatchObject({ status: 409, code: 'in_use', message: 'used in Arms', reason: 'used_in', vars: { workouts: ['Arms'] } })
    mockFetch({ status: 400, body: { error: 'bad_request', message: 'x', reason: 7, vars: [1] } })
    expect(await api.get('/x').catch((e) => e)).toMatchObject({ reason: undefined, vars: {} })
  })

  it('handles non-JSON error bodies', async () => {
    mockFetch({ status: 502, body: '<html>bad gateway</html>' })
    const err = await api.get('/x').catch((e) => e)
    expect(err).toMatchObject({ status: 502, code: 'error', retryAfter: undefined })
  })
})
