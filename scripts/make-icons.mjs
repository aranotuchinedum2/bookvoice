// Renders the BookVoice app icons (an open book with sound waves) as real PNG files, with no
// dependencies: shapes are rasterised with 3x3 supersampling and encoded with node's zlib.
//   node scripts/make-icons.mjs
import fs from 'node:fs'
import zlib from 'node:zlib'

const OUT = 'public/icons'
const TEAL_TOP = [20, 140, 128]
const TEAL_BOTTOM = [10, 92, 86]
const CREAM = [253, 246, 227]

// ---- shapes, in a 512x512 design space ------------------------------------------------------------
const book = (dy) => [
  [[250, 330 + dy], [96, 288 + dy], [96, 392 + dy], [250, 434 + dy]], // left page
  [[262, 330 + dy], [416, 288 + dy], [416, 392 + dy], [262, 434 + dy]], // right page
]
function inPoly(x, y, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
function inWaves(x, y, cy) {
  const dx = x - 256
  const dy = cy - y // up is positive
  const r = Math.hypot(dx, dy)
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI
  if (r < 20) return true // centre dot
  if (ang < 28 || ang > 152) return false
  return [62, 110, 158].some((R) => Math.abs(r - R) <= 11)
}
function inRoundedSquare(x, y, size, radius) {
  const cx = Math.min(Math.max(x, radius), size - radius)
  const cy = Math.min(Math.max(y, radius), size - radius)
  return Math.hypot(x - cx, y - cy) <= radius
}

/** variant: 'any' (rounded corners, transparent outside) | 'maskable' (full bleed, content in the safe zone) | 'square' (full bleed, content large) */
function render(size, variant) {
  const px = Buffer.alloc(size * size * 4)
  const scale = 512 / size
  const contentScale = variant === 'maskable' ? 0.74 : 1
  const dy = -20
  const pages = book(dy)
  const S = 3
  for (let py = 0; py < size; py++) {
    for (let pxl = 0; pxl < size; pxl++) {
      let fg = 0
      let bgA = 0
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const X = (pxl + (sx + 0.5) / S) * scale
          const Y = (py + (sy + 0.5) / S) * scale
          const inShape = variant === 'any' ? inRoundedSquare(X, Y, 512, 112) : true
          if (inShape) bgA++
          // map into content space (scaled about the centre for the maskable safe zone)
          const cx = (X - 256) / contentScale + 256
          const cy = (Y - 256) / contentScale + 256
          if (inShape && (pages.some((p) => inPoly(cx, cy, p)) || inWaves(cx, cy, 262 + dy))) fg++
        }
      }
      const total = S * S
      const t = (py * scale) / 512
      const bg = TEAL_TOP.map((c, i) => c + (TEAL_BOTTOM[i] - c) * t)
      const fgA = fg / total
      const o = (py * size + pxl) * 4
      for (let k = 0; k < 3; k++) px[o + k] = Math.round(bg[k] * (1 - fgA) + CREAM[k] * fgA)
      px[o + 3] = Math.round((bgA / total) * 255)
    }
  }
  return px
}

// ---- PNG encoder ----------------------------------------------------------------------------------
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

fs.mkdirSync(OUT, { recursive: true })
const targets = [
  ['icon-192.png', 192, 'any'],
  ['icon-512.png', 512, 'any'],
  ['maskable-512.png', 512, 'maskable'],
  ['apple-touch-icon.png', 180, 'square'],
  ['favicon-64.png', 64, 'any'],
]
for (const [name, size, variant] of targets) {
  fs.writeFileSync(`${OUT}/${name}`, png(size, render(size, variant)))
  console.log('wrote', `${OUT}/${name}`)
}
