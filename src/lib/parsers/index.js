// Import pipeline: validate -> read -> hash (dedupe) -> parse -> save to the library.
// The file is read and parsed locally; no byte of it is sent anywhere.
import { BookImportError, hashBuffer, countPages } from './common.js'
import { findBookByHash, loadBook, saveBook, newId } from '../storage/library.js'

export const MAX_FILE_BYTES = 150 * 1024 * 1024

function detectFormat(file, head) {
  const magic = String.fromCharCode(...head.slice(0, 5))
  const name = file.name.toLowerCase()
  if (magic.startsWith('%PDF')) return 'pdf'
  if (magic.startsWith('PK')) return 'epub'
  if (name.endsWith('.pdf')) return 'pdf' // let the parser produce the "not a valid PDF" error
  if (name.endsWith('.epub')) return 'epub'
  return null
}

const stem = (name) => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()

/**
 * @returns {Promise<{book:object, duplicate:boolean, warnings:string[]}>}
 */
export async function importBookFile(file, { onProgress = () => {}, signal } = {}) {
  if (!file) throw new BookImportError('unsupported', 'No file was selected.')
  if (!file.size) throw new BookImportError('empty', 'This file is empty.')
  if (file.size > MAX_FILE_BYTES) {
    throw new BookImportError('too_large', `This file is ${(file.size / 1048576).toFixed(0)} MB. The limit for in-browser parsing is ${MAX_FILE_BYTES / 1048576} MB.`)
  }
  onProgress({ phase: 'read', message: 'Reading file…' })
  const buffer = await file.arrayBuffer()
  const format = detectFormat(file, new Uint8Array(buffer.slice(0, 8)))
  if (!format) throw new BookImportError('unsupported', 'BookVoice supports PDF and EPUB files. This looks like something else.')
  if (format === 'epub' && !file.name.toLowerCase().endsWith('.epub') && !(file.type || '').includes('epub')) {
    throw new BookImportError('unsupported', 'This is a ZIP file, not an EPUB. BookVoice supports PDF and EPUB.')
  }

  onProgress({ phase: 'hash', message: 'Checking your library…' })
  const hash = await hashBuffer(buffer)
  const existing = await findBookByHash(hash)
  if (existing) {
    const book = await loadBook(existing.id)
    if (book) return { book, duplicate: true, warnings: [] }
  }

  // Parsers (and JSZip/pdf.js with them) load lazily on first import, keeping the landing bundle lean.
  const { parsePdf } = format === 'pdf' ? await import('./pdf.js') : {}
  const { parseEpub } = format === 'epub' ? await import('./epub.js') : {}
  const parsed = format === 'pdf' ? await parsePdf(buffer, { onProgress, signal }) : await parseEpub(buffer, { onProgress, signal })
  onProgress({ phase: 'save', message: 'Saving to your library…' })
  const now = Date.now()
  const book = {
    id: newId(),
    hash,
    format,
    fileName: file.name,
    fileSize: file.size,
    title: parsed.title || stem(file.name) || 'Untitled book',
    author: parsed.author || '',
    cover: parsed.cover || null,
    chapterMethod: parsed.chapterMethod,
    pageCount: countPages(parsed.chapters),
    chapterCount: parsed.chapters.length,
    addedAt: now,
    lastOpenedAt: now,
    chapters: parsed.chapters,
  }
  await saveBook(book)
  return { book, duplicate: false, warnings: parsed.warnings || [] }
}
