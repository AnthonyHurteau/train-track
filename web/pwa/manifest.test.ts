import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const manifest = JSON.parse(readFileSync(join(PUBLIC, 'manifest.webmanifest'), 'utf8'))

/** Width × height of a WebP or PNG file, read from its header. */
function size(file: string): string {
  const b = readFileSync(file)
  if (b.toString('ascii', 1, 4) === 'PNG') return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`
  const x = b.indexOf('VP8X')
  if (x > 0) return `${b.readUIntLE(x + 12, 3) + 1}x${b.readUIntLE(x + 15, 3) + 1}`
  const v = b.indexOf('VP8 ')
  return `${b.readUInt16LE(v + 14) & 0x3fff}x${b.readUInt16LE(v + 16) & 0x3fff}`
}

const fr = JSON.parse(readFileSync(join(PUBLIC, 'manifest.fr.webmanifest'), 'utf8'))

describe('manifest', () => {
  it('a French twin: the same app (id, icons, screenshots), its words in French', () => {
    expect([manifest.lang, fr.lang]).toEqual(['en', 'fr'])
    const words = (m: typeof manifest) => ({ ...m, lang: '', description: '', screenshots: m.screenshots.map((s: object) => ({ ...s, label: '' })) })
    expect(words(fr)).toEqual(words(manifest))
    expect(fr.description).not.toBe(manifest.description)
    fr.screenshots.forEach((s: { label: string }, i: number) => expect(s.label).not.toBe(manifest.screenshots[i].label))
  })

  it('installable: name, start url, standalone, 192 and 512 icons, a maskable one', () => {
    expect(manifest).toMatchObject({ name: 'Train Track', start_url: '/', scope: '/', display: 'standalone' })
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes)
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']))
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true)
  })

  it('richer install UI: screenshots for desktop (wide) and mobile (narrow)', () => {
    const forms = manifest.screenshots.map((s: { form_factor?: string }) => s.form_factor)
    expect(forms).toContain('wide')
    expect(forms.some((f: string | undefined) => f !== 'wide')).toBe(true)
  })

  it('every image exists with the size it declares', () => {
    for (const img of [...manifest.icons, ...manifest.screenshots]) {
      const file = join(PUBLIC, img.src)
      expect(existsSync(file), img.src).toBe(true)
      expect(size(file), img.src).toBe(img.sizes)
      if (img.form_factor === 'wide') expect(Number(img.sizes.split('x')[0])).toBeGreaterThan(Number(img.sizes.split('x')[1]))
      if (img.form_factor === 'narrow') expect(Number(img.sizes.split('x')[1])).toBeGreaterThan(Number(img.sizes.split('x')[0]))
    }
  })
})
