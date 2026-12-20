// Helpers shared by the PDF / EPUB parsers and the sample book.
import { markFrontMatter } from '../text/chapters.js'

export class BookImportError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'BookImportError'
    this.code = code
  }
}

/** Lets the browser paint / handle input between chunks of heavy work. */
export const yieldToMain = () =>
  new Promise((resolve) => {
    if (typeof scheduler !== 'undefined' && scheduler.yield) scheduler.yield().then(resolve)
    else setTimeout(resolve, 0)
  })

export function throwIfAborted(signal) {
  if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError')
}

/**
 * raw: [{ title, pages: [{ label, text }] }]  ->  chapters with ids, front-matter flags and sample text.
 * Chapters without any text are dropped.
 */
export function assembleChapters(raw) {
  const chapters = raw
    .map((c) => ({ ...c, pages: c.pages.filter((p) => p.text && p.text.trim()) }))
    .filter((c) => c.pages.length)
    .map((c, i) => {
      const all = c.pages.map((p) => p.text).join(' ')
      return {
        id: `c${i}`,
        title: c.title || `Section ${i + 1}`,
        pages: c.pages,
        totalChars: all.length,
        sampleText: all.slice(0, 1600),
      }
    })
  const flags = markFrontMatter(chapters)
  return chapters.map((c, i) => ({ ...c, front: flags[i] }))
}

export function countPages(chapters) {
  return chapters.reduce((n, c) => n + c.pages.length, 0)
}

/** SHA-256 of the file (identifies "the same book" regardless of file name). */
export async function hashBuffer(buffer) {
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buffer)
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  // Insecure context fallback (no crypto.subtle): FNV-1a over size + sampled bytes. Not cryptographic.
  const bytes = new Uint8Array(buffer)
  let h = 2166136261 ^ bytes.length
  const step = Math.max(1, Math.floor(bytes.length / 65536))
  for (let i = 0; i < bytes.length; i += step) h = Math.imul(h ^ bytes[i], 16777619)
  return `weak-${bytes.length}-${(h >>> 0).toString(16)}`
}

const THUMB_W = 220

/** Canvas / bitmap -> small JPEG data URL for library cards. */
export function thumbnailFromSource(source, w, h) {
  const scale = Math.min(1, THUMB_W / w)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.7)
}

export async function thumbnailFromBlob(blob) {
  try {
    const bmp = await createImageBitmap(blob)
    const url = thumbnailFromSource(bmp, bmp.width, bmp.height)
    bmp.close?.()
    return url
  } catch {
    return null
  }
}
