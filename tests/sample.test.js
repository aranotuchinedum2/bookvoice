import { describe, it, expect } from 'vitest'
import { buildSampleBook } from '../src/data/sample.js'
import { tokenizePage } from '../src/lib/text/tokenize.js'
import { chunkPage, AI_CHUNK } from '../src/lib/text/chunker.js'
import { firstReadableChapter } from '../src/lib/text/chapters.js'
import { isSampleText } from '../api/_lib/sample.js'
import { DEFAULT_LIMITS } from '../shared/constants.js'

describe('built-in sample book', () => {
  const book = buildSampleBook()
  it('skips front matter on first open but keeps it reachable', () => {
    expect(book.chapters.slice(0, 3).map((c) => c.front)).toEqual([true, true, true])
    const start = firstReadableChapter(book.chapters)
    expect(book.chapters[start].title).toMatch(/^Chapter I:/)
    expect(book.chapters.length).toBe(6)
  })
  it('every narration chunk (any start word) is accepted by the server-side sample verifier and fits the request limit', () => {
    for (const ch of book.chapters) {
      for (const page of ch.pages) {
        const model = tokenizePage(page.text)
        for (const startWord of [0, Math.floor(model.words.length / 3)]) {
          for (const chunk of chunkPage(model, { startWord, maxChars: AI_CHUNK.rest, firstMaxChars: AI_CHUNK.first })) {
            expect(chunk.text.length).toBeLessThanOrEqual(DEFAULT_LIMITS.ttsMaxChars)
            expect(isSampleText(chunk.text)).toBe(true)
          }
        }
      }
    }
  })
})
