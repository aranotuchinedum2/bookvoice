// Lets the server verify that a "sample" narration request contains ONLY text from the built-in
// sample book. This is what makes sample narration safe to offer without per-book accounting: the
// universe of text anyone can have narrated through the "sample" scope is a fixed 30k-character
// public-domain passage, and it is still capped per IP per day.
import { SAMPLE_PLAIN } from '../../src/data/sampleBook.js'
import { PREVIEW_SENTENCE } from '../../shared/constants.js'

const collapse = (s) => String(s).replace(/\s+/g, ' ').trim()
const SAMPLE_NORMALISED = collapse(SAMPLE_PLAIN)

export const isSampleText = (text) => {
  const t = collapse(text)
  return t.length > 0 && SAMPLE_NORMALISED.includes(t)
}

export const isPreviewText = (text) => collapse(text) === collapse(PREVIEW_SENTENCE)
