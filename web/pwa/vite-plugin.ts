import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const SOURCE = join(dirname(fileURLToPath(import.meta.url)), 'sw.js')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

/**
 * The service worker for a built `dir`: every file but sw.js, source maps and the install screenshots
 * (only the browser's install dialog shows them, online) is precached, and the
 * build id is a hash of their paths and contents, so sw.js changes (and browsers install it) exactly
 * when something deployed changed.
 */
export function buildServiceWorker(dir: string, source = readFileSync(SOURCE, 'utf8')): string {
  const files = walk(dir)
    .map((p) => '/' + relative(dir, p).split(sep).join('/'))
    .filter((u) => u !== '/sw.js' && !u.endsWith('.map') && !u.startsWith('/screenshots/'))
    .sort()
  const hash = createHash('sha256')
  for (const u of files) hash.update(u).update('\0').update(readFileSync(join(dir, u))).update('\0')
  const build = hash.digest('hex').slice(0, 12)
  if (!source.includes("'__BUILD__'") || !source.includes('/*__PRECACHE__*/ []')) {
    throw new Error('pwa/sw.js lost its __BUILD__ / __PRECACHE__ placeholders')
  }
  return source.replace("'__BUILD__'", JSON.stringify(build)).replace('/*__PRECACHE__*/ []', JSON.stringify(files))
}

/** Writes dist/sw.js after the build (public files included). Build only: no service worker in dev. */
export function pwa(): Plugin {
  let outDir = ''
  return {
    name: 'tt-pwa',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir)
    },
    closeBundle: {
      sequential: true,
      order: 'post',
      handler() {
        writeFileSync(join(outDir, 'sw.js'), buildServiceWorker(outDir))
      },
    },
  }
}
