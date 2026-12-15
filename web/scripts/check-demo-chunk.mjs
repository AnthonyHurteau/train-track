// After `vite build`: the demo (lib/demo/*: fake backend, catalog, history) must be a chunk of its own,
// loaded only when the demo starts. Fails if any of it is in what a page loads up front: the entry
// script and every module index.html preloads.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const dist = join(import.meta.dirname, '..', 'dist')
// strings only the demo chunk has: a catalog exercise (program.json) and the fake backend's refusal
const MARKERS = ['Stationary bike', 'not in the demo']

const html = readFileSync(join(dist, 'index.html'), 'utf8')
const upFront = [...html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*rel="modulepreload"[^>]*\shref)="\/([^"]+\.js)"/g)].map((m) => m[1])
if (!upFront.length) throw new Error('check-demo-chunk: no entry script found in dist/index.html')
const bad = upFront.filter((f) => MARKERS.some((m) => readFileSync(join(dist, f), 'utf8').includes(m)))
if (bad.length) throw new Error(`check-demo-chunk: the demo is in the up-front bundle (${bad.join(', ')})`)
const chunks = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js'))
const demo = chunks.filter((f) => MARKERS.every((m) => readFileSync(join(dist, 'assets', f), 'utf8').includes(m)))
if (demo.length !== 1) throw new Error(`check-demo-chunk: expected one demo chunk, found ${demo.length}`)
// named after lib/demo/server.ts: merged into another chunk (a page's, a shared one), it would take that one's name
// and be downloaded with it
if (!demo[0].startsWith('server-')) throw new Error(`check-demo-chunk: the demo is merged into ${demo[0]}`)
console.log(`check-demo-chunk: ok (assets/${demo[0]}, not in ${upFront.length} up-front file(s))`)
