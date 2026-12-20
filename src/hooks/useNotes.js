// Bookmarks and highlights for the open book (stored in IndexedDB).
import { useCallback, useEffect, useState } from 'react'
import {
  listBookmarks,
  addBookmark as dbAddBookmark,
  removeBookmark as dbRemoveBookmark,
  listHighlights,
  addHighlight as dbAddHighlight,
  removeHighlight as dbRemoveHighlight,
  newId,
} from '../lib/storage/library.js'

export function useNotes(book) {
  const bookId = book?.id
  const [bookmarks, setBookmarks] = useState([])
  const [highlights, setHighlights] = useState([])

  useEffect(() => {
    let cancelled = false
    setBookmarks([])
    setHighlights([])
    if (!bookId) return
    Promise.all([listBookmarks(bookId), listHighlights(bookId)]).then(([b, h]) => {
      if (!cancelled) {
        setBookmarks(b)
        setHighlights(h)
      }
    })
    return () => {
      cancelled = true
    }
  }, [bookId])

  const addBookmark = useCallback(
    async (pos, snippet) => {
      const chapter = book.chapters[pos.c]
      const bm = {
        id: newId(),
        bookId,
        createdAt: Date.now(),
        pos: { c: pos.c, p: pos.p, w: pos.w },
        chapterTitle: chapter.title,
        pageLabel: chapter.pages[pos.p].label,
        snippet,
      }
      setBookmarks((b) => [...b, bm])
      await dbAddBookmark(bm)
    },
    [book, bookId],
  )
  const removeBookmark = useCallback(async (id) => {
    setBookmarks((b) => b.filter((x) => x.id !== id))
    await dbRemoveBookmark(id)
  }, [])

  /** start/end are word indices on page (c,p); end is exclusive. */
  const addHighlight = useCallback(
    async ({ c, p, start, end, text }) => {
      const chapter = book.chapters[c]
      const hl = {
        id: newId(),
        bookId,
        createdAt: Date.now(),
        c,
        p,
        start,
        end,
        text,
        chapterTitle: chapter.title,
        pageLabel: chapter.pages[p].label,
      }
      setHighlights((h) => [...h, hl])
      await dbAddHighlight(hl)
    },
    [book, bookId],
  )
  const removeHighlight = useCallback(async (id) => {
    setHighlights((h) => h.filter((x) => x.id !== id))
    await dbRemoveHighlight(id)
  }, [])

  return { bookmarks, highlights, addBookmark, removeBookmark, addHighlight, removeHighlight }
}
