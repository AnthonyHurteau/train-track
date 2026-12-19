/**
 * What a refused request says (`errorText`): the API's codes (`Msg` in api/src, and the demo's twin) each have
 * words in both languages, filled from their values.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ApiError, errorText } from './api'
import { setLanguage } from './i18n'
import { en } from './i18n/en'

const ROOT = join(import.meta.dirname, '..', '..', '..')
function rust(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? rust(p) : f.endsWith('.rs') ? [readFileSync(p, 'utf8')] : []
  })
}
const all = (text: string, re: RegExp) => [...text.matchAll(re)].map((m) => m[1]!)
const has = (k: string) => Object.hasOwn(en, k)

describe('API refusals', () => {
  const api = rust(join(ROOT, 'api', 'src')).join('\n')

  it('every code the API sends has its words (and every field its name)', () => {
    const codes = new Set(all(api, /Msg::new\("(\w+)"/g))
    expect(codes.size).toBeGreaterThan(40)
    expect([...codes].filter((c) => !has(`api.${c}`))).toEqual([])
    const fields = new Set(all(readFileSync(join(ROOT, 'api', 'src', 'model.rs'), 'utf8'), /\btext\("(\w+)"/g))
    expect(fields.size).toBeGreaterThan(5)
    expect([...fields].filter((f) => !has(`api.field.${f}`))).toEqual([])
  })

  it("the demo's codes are the API's", () => {
    const codes = new Set(all(api, /Msg::new\("(\w+)"/g))
    const demo = readFileSync(join(ROOT, 'web', 'src', 'lib', 'demo', 'server.ts'), 'utf8')
    const used = all(demo, /(?:badRequest|inUse)\((?:[^()]|\([^()]*\))*?, '(\w+)'/g)
    expect(used.length).toBeGreaterThan(15)
    expect(used.filter((c) => c !== 'invalid' && !codes.has(c))).toEqual([])
  })

  it('fills in values: lists, field names, numbers, the block', () => {
    setLanguage('en')
    const e = (reason: string, vars: Record<string, unknown> = {}, code = 'bad_request') => new ApiError(400, code, 'english', undefined, reason, vars)
    expect(errorText(e('used_in', { workouts: ['Arms', 'Legs'] }), 'x')).toBe('Used in Arms and Legs: remove it there first.')
    expect(errorText(e('text_length', { field: 'name', min: 1, max: 80 }), 'x')).toBe('The name must be 1 to 80 characters.')
    expect(errorText(e('rounds_range', { max: 20, block: 2 }), 'x')).toBe('Block 2: Rounds must be 1 to 20.')
    setLanguage('fr')
    expect(errorText(e('used_in', { workouts: ['Bras', 'Jambes'] }), 'x')).toBe('Utilisé dans Bras et Jambes\u00a0: retirez-l’en d’abord.')
    expect(errorText(e('own_exercises_max', { max: 1200 }), 'x')).toBe('1 200 exercices personnels au plus.')
    expect(errorText(e('rounds_range', { max: 20, block: 2 }), 'x')).toBe('Bloc 2\u00a0: Le nombre de tours va de 1 à 20.')
    setLanguage('en')
  })

  it('falls back for what has no words: invalid requests, server errors, network failures', () => {
    expect(errorText(new ApiError(400, 'bad_request', 'unknown field `x`', undefined, 'invalid'), 'Could not save.')).toBe('Could not save.')
    expect(errorText(new ApiError(500, 'internal', 'internal error'), 'Could not save.')).toBe('Could not save.')
    expect(errorText(new TypeError('Failed to fetch'), 'Could not save.')).toBe('Could not save.')
    // the codes without a reason have words of their own
    expect(errorText(new ApiError(404, 'not_found', 'not found'), 'x')).toBe('It no longer exists (deleted on another device?).')
    expect(errorText(new ApiError(429, 'too_many_attempts', 'too many', 120), 'x')).toBe('Too many attempts. Try again in 2 min.')
    expect(errorText(new ApiError(409, 'stale', 'changed'), 'x')).toMatch(/^Changed on another device/)
  })
})
