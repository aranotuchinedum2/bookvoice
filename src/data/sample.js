// Builds the in-memory book model for the bundled sample (see sampleBook.js for the text and licence).
// It goes through the same chapter assembly / front-matter detection as an uploaded book.
import { SAMPLE_ID, SAMPLE_TITLE, SAMPLE_AUTHOR, SAMPLE_SECTIONS } from './sampleBook.js'
import { paginateParagraphs } from '../lib/text/paginate.js'
import { assembleChapters, countPages } from '../lib/parsers/common.js'

let cached = null

export function buildSampleBook() {
  if (cached) return cached
  let label = 0
  const chapters = assembleChapters(
    SAMPLE_SECTIONS.map((s) => ({
      title: s.title,
      pages: paginateParagraphs(s.paragraphs, 1800).map((text) => ({ label: String(++label), text })),
    })),
  )
  cached = {
    id: SAMPLE_ID,
    format: 'sample',
    title: SAMPLE_TITLE,
    author: SAMPLE_AUTHOR,
    fileName: 'Built-in sample',
    cover: null,
    chapters,
    pageCount: countPages(chapters),
    chapterCount: chapters.length,
  }
  return cached
}
