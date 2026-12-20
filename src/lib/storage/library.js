// Library API on top of IndexedDB: books, progress, bookmarks, highlights, summaries.
// If IndexedDB is unavailable (some private modes) reads return empty and writes are ignored, and the UI
// is told via storageAvailable() so it can say that progress will not be saved.
import { openDb, dbGet, dbGetAll, dbGetAllByIndex, dbPut, dbDelete, dbBatch, dbDeleteByIndex } from './db.js'

export const newId = () =>
  globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

let available = null
export async function storageAvailable() {
  if (available !== null) return available
  try {
    await openDb()
    available = true
  } catch {
    available = false
  }
  return available
}

const safe = async (fn, fallback) => {
  try {
    return await fn()
  } catch (e) {
    console.warn('BookVoice storage error:', e?.message || e)
    return fallback
  }
}

// ---------------------------------------------------------------- books

/** Saves a parsed book: meta and text go to separate stores so listing the library stays fast. */
export async function saveBook(book) {
  const { chapters, ...meta } = book
  await dbBatch(['books', 'bookText'], (s) => {
    s.books.put(meta)
    s.bookText.put({ id: book.id, chapters })
  })
  // Ask the browser not to evict our data under storage pressure (best effort, may be ignored).
  navigator.storage?.persist?.().catch(() => {})
}

export const listBooks = () =>
  safe(async () => {
    const [books, progress] = await Promise.all([dbGetAll('books'), dbGetAll('progress')])
    const byId = new Map(progress.map((p) => [p.bookId, p]))
    return books
      .map((b) => ({ ...b, progress: byId.get(b.id) || null }))
      .sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0))
  }, [])

export const findBookByHash = (hash) =>
  safe(async () => (await dbGetAllByIndex('books', 'hash', hash))[0] || null, null)

export const loadBook = (id) =>
  safe(async () => {
    const [meta, text] = await Promise.all([dbGet('books', id), dbGet('bookText', id)])
    return meta && text ? { ...meta, chapters: text.chapters } : null
  }, null)

export const touchBook = (id) =>
  safe(async () => {
    const meta = await dbGet('books', id)
    if (meta) await dbPut('books', { ...meta, lastOpenedAt: Date.now() })
  })

export const deleteBook = (id) =>
  safe(async () => {
    await Promise.all([
      dbBatch(['books', 'bookText', 'progress'], (s) => {
        s.books.delete(id)
        s.bookText.delete(id)
        s.progress.delete(id)
      }),
      dbDeleteByIndex('bookmarks', 'bookId', id),
      dbDeleteByIndex('highlights', 'bookId', id),
      dbDeleteByIndex('summaries', 'bookId', id),
    ])
  })

// ---------------------------------------------------------------- progress

export const getProgress = (bookId) => safe(() => dbGet('progress', bookId), null)
export const saveProgress = (record) => safe(() => dbPut('progress', record))

// ---------------------------------------------------------------- bookmarks / highlights

export const listBookmarks = (bookId) =>
  safe(async () => (await dbGetAllByIndex('bookmarks', 'bookId', bookId)).sort((a, b) => a.createdAt - b.createdAt), [])
export const addBookmark = (bm) => safe(() => dbPut('bookmarks', { id: newId(), createdAt: Date.now(), ...bm }))
export const removeBookmark = (id) => safe(() => dbDelete('bookmarks', id))

export const listHighlights = (bookId) =>
  safe(async () => (await dbGetAllByIndex('highlights', 'bookId', bookId)).sort((a, b) => a.createdAt - b.createdAt), [])
export const addHighlight = (hl) => safe(() => dbPut('highlights', hl))
export const removeHighlight = (id) => safe(() => dbDelete('highlights', id))

// ---------------------------------------------------------------- summaries (cached per book + chapter)

export const summaryKey = (bookId, chapterId) => `${bookId}::${chapterId}`
export const getSummary = (bookId, chapterId) => safe(() => dbGet('summaries', summaryKey(bookId, chapterId)), null)
export const saveSummary = (bookId, chapterId, text) =>
  safe(() => dbPut('summaries', { key: summaryKey(bookId, chapterId), bookId, chapterId, text, createdAt: Date.now() }))
