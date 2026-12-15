/**
 * The demo stays out of the main bundle: nothing outside `lib/demo/` imports it, except the one dynamic
 * `import('./demo/server')` in `lib/api` (after `vite build`, `scripts/check-demo-chunk.mjs` checks the real bundle).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..', '..')
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.(ts|vue)$/.test(f) && !/\.test\.ts$/.test(f) ? [p] : []
  })
}

describe('demo chunk', () => {
  it('is only loaded dynamically, from lib/api', () => {
    const uses: string[] = []
    for (const f of files(SRC)) {
      const rel = relative(SRC, f)
      if (rel.startsWith(join('lib', 'demo') + '/')) continue // the demo's own files (lib/demo.ts itself is checked)
      // static (`from '…'`, side-effect `import '…'`) and dynamic (`import('…')`) imports of lib/demo/*
      for (const m of readFileSync(f, 'utf8').matchAll(/(import\s*\(\s*|from\s+|import\s+)['"]([^'"]*\/demo\/[^'"]*)['"]/g)) uses.push(`${rel}: ${m[1]!.startsWith('import(') || /^import\s*\(/.test(m[1]!) ? 'import()' : 'static'} ${m[2]}`)
    }
    expect(uses).toEqual([`${join('lib', 'api.ts')}: import() ./demo/server`])
  })

  it('lib/demo.ts (main bundle) keeps the same keys as the modules it may not import', async () => {
    const src = readFileSync(join(SRC, 'lib', 'demo.ts'), 'utf8')
    const { ACTIVE_KEY } = await import('../session')
    const { THEME_KEY, ACCENT_KEY } = await import('../theme')
    for (const k of [ACTIVE_KEY, THEME_KEY, ACCENT_KEY]) expect(src).toContain(`'${k}'`)
    expect(src).not.toMatch(/^import /m)
  })
})
