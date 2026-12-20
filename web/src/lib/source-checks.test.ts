/**
 * Checks over the source itself, for slips the component tests don't see: English words in code (they'd show in
 * English to a French user) and CSS transitions that ignore reduced motion.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..')
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === 'i18n' || f === 'demo' || f === 'animations' || f === '__tests__' ? [] : files(p)
    return /\.(vue|ts)$/.test(f) && !f.endsWith('.test.ts') && !f.endsWith('.d.ts') ? [p] : []
  })
}
const sources = files(SRC).map((p) => ({ path: relative(SRC, p), text: readFileSync(p, 'utf8') }))

describe('source checks', () => {
  it('no English sentence assigned or returned in code (words go through t())', () => {
    // `x.value = 'A session of…'`, `return \`Rotation ${n}\``: a capital word, then more words
    const sentence = /(?:=|return|\?|:)\s*(['"`])([A-Z][\w’']* (?:[a-z]|\$\{)[^'"`]*)\1/g
    const found = sources.flatMap(({ path, text }) =>
      text
        .split('\n')
        .filter((l) => !/^\s*(\*|\/\/|\/\*|<!--)/.test(l) && !l.includes('generic='))
        .flatMap((l) => [...l.matchAll(sentence)].map((m) => `${path}: ${m[2]}`)),
    )
    expect(found).toEqual([])
  })

  it('CSS transitions keep a fade under reduced motion: moves are motion-safe, active classes motion-fade', () => {
    const bad: string[] = []
    for (const { path, text } of sources.filter((s) => s.path.endsWith('.vue'))) {
      for (const m of text.matchAll(/(:?)((?:enter|leave)-(?:active|from|to)-class)="([^"]*)"/g)) {
        const [, bound, attr, value] = m
        // a bound value: the class lists in its string literals
        const lists = bound ? [...value!.matchAll(/'([^']*)'/g)].map((x) => x[1]!) : [value!]
        for (const list of lists) {
          const classes = list.split(/\s+/).filter(Boolean)
          if (attr!.includes('active') && !classes.includes('motion-fade')) bad.push(`${path}: ${attr} without motion-fade`)
          for (const c of classes)
            if (/^-?(translate|scale|rotate)/.test(c.split(':').at(-1)!) && !c.startsWith('motion-safe:')) bad.push(`${path}: ${attr} ${c}`)
        }
      }
    }
    expect(bad).toEqual([])
    // the rule that keeps the fade
    expect(readFileSync(join(SRC, 'styles', 'main.css'), 'utf8')).toMatch(/\.motion-fade \{ transition-property: opacity !important;/)
  })
})
