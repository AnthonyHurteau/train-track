// Renders the PWA icons (public/icons/*.png) from the same shapes as public/favicon.svg.
// No image tooling needed: shapes are drawn with 4×4 supersampling and written as PNG with node:zlib.
// Run: pnpm --filter web icons
import { writeFileSync, mkdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const BG = [0x0b, 0x0b, 0x0f]
const FROM = [0xff, 0x8a, 0x3d]
const TO = [0xff, 0x3d, 0x5a]
const WHITE = [0xff, 0xff, 0xff]

/** favicon.svg, in its 64-unit box: [x, y, w, h, rx, fill] (fill 'g' = the diagonal gradient). */
const GLYPH = [
  [10, 26, 8, 12, 2, 'g'],
  [46, 26, 8, 12, 2, 'g'],
  [18, 22, 6, 20, 2, 'g'],
  [40, 22, 6, 20, 2, 'g'],
  [24, 30, 16, 4, 2, WHITE],
]

const inRoundRect = (px, py, x, y, w, h, r) => {
  if (px < x || py < y || px > x + w || py > y + h) return false
  const cx = Math.min(Math.max(px, x + r), x + w - r)
  const cy = Math.min(Math.max(py, y + r), y + h - r)
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)

/** `rounded`: the background's corner radius in 64ths (0 = full bleed, for maskable / apple-touch). */
function render(size, rounded) {
  const SS = 4
  const px = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = ((x + (sx + 0.5) / SS) / size) * 64
          const v = ((y + (sy + 0.5) / SS) / size) * 64
          if (!inRoundRect(u, v, 0, 0, 64, 64, rounded)) continue
          let c = BG
          for (const [gx, gy, gw, gh, gr, fill] of GLYPH) {
            if (inRoundRect(u, v, gx, gy, gw, gh, gr)) c = fill === 'g' ? mix(FROM, TO, (u + v) / 128) : fill
          }
          r += c[0]; g += c[1]; b += c[2]; a += 1
        }
      }
      const i = (y * size + x) * 4
      const n = SS * SS
      // straight (not premultiplied) alpha: colour is the mean of the covered samples
      px[i] = a ? Math.round(r / a) : 0
      px[i + 1] = a ? Math.round(g / a) : 0
      px[i + 2] = a ? Math.round(b / a) : 0
      px[i + 3] = Math.round((a / n) * 255)
    }
  }
  return png(size, px)
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
const crc32 = (buf) => {
  let c = -1
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

function png(size, rgba) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0 // filter: none
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const out = fileURLToPath(new URL('../public/icons/', import.meta.url))
mkdirSync(out, { recursive: true })
// The glyph already fits the maskable safe zone (its corners sit at 76% of the radius, the zone is 80%).
const icons = [
  ['icon-192.png', 192, 16],
  ['icon-512.png', 512, 16],
  ['maskable-512.png', 512, 0],
  ['apple-touch-icon.png', 180, 0], // iOS rounds the corners itself
]
for (const [name, size, rounded] of icons) {
  writeFileSync(out + name, render(size, rounded))
  console.log('wrote', name)
}
