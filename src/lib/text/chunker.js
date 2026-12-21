// Splits a tokenized page into narration chunks on sentence boundaries.
//
// Each chunk is a contiguous word range [start, end) plus the text to send to TTS and a table that
// maps *time within the audio* to *word index within the chunk*.
//
// HOW ACCURATE IS WORD TIMING?  (honest version)
//  - Browser voice: speechSynthesis "boundary" events give real word positions on most desktop voices.
//    Many mobile / network voices never fire them; then we fall back to the estimate below.
//  - AI voices: OpenAI's TTS returns plain MP3 with NO word timestamps. We estimate: the chunk's audio
//    duration is spread over its words in proportion to a weight (characters + extra for punctuation
//    pauses). Typical error is about +/- 1-3 words, and it can drift by a few words after long pauses,
//    numbers, or unusual names. Sentence-level highlighting is much more reliable than word-level.

import { sentenceIndexAt } from './tokenize.js'

export const AI_CHUNK = { first: 240, rest: 650 } // legacy server-TTS chunking (kept for tests/API parity)
export const KOKORO_CHUNK = { first: 120, rest: 380 } // measured: ~3.5s fixed overhead per generate call, so bigger chunks are far more efficient (380 chars ~1.00x realtime vs 140 chars ~1.19x on a 4-core CPU); small first chunk = fast start, buffer-ahead covers the rest
export const SPEECH_CHUNK = { first: 160, rest: 220 } // short utterances avoid browser 15-second cutoffs

function charLen(words, s, e) {
  let n = 0
  for (let i = s; i < e; i++) n += words[i].t.length + 1
  return n - 1
}

/** Splits an over-long sentence into pieces <= max chars, preferring clause punctuation. */
function splitLong(words, s, e, max) {
  if (charLen(words, s, e) <= max) return [{ start: s, end: e }]
  const out = []
  let start = s
  while (start < e) {
    if (charLen(words, start, e) <= max) {
      out.push({ start, end: e })
      break
    }
    let len = 0
    let cut = start + 1
    let punctCut = -1
    for (let i = start; i < e; i++) {
      len += words[i].t.length + 1
      if (len - 1 > max) break
      cut = i + 1
      if (/[,;:—–)]$/.test(words[i].t) && len > max * 0.4) punctCut = i + 1
    }
    if (punctCut > start) cut = punctCut
    out.push({ start, end: cut })
    start = cut
  }
  return out
}

function wordWeight(w, endOfParagraph) {
  let weight = w.t.length + 1.5
  if (/[,;:]["'”’)]*$/.test(w.t)) weight += 4
  if (/[.!?…]["'”’)]*$/.test(w.t)) weight += 9
  if (endOfParagraph) weight += 14
  return weight
}

function buildChunk(words, s, e) {
  let text = ''
  const wordStarts = new Array(e - s)
  const cum = new Float64Array(e - s)
  let total = 0
  for (let i = s; i < e; i++) {
    if (i > s) text += words[i].para !== words[i - 1].para ? '\n\n' : ' '
    wordStarts[i - s] = text.length
    text += words[i].t
    total += wordWeight(words[i], !words[i + 1] || words[i + 1].para !== words[i].para)
    cum[i - s] = total
  }
  for (let i = 0; i < cum.length; i++) cum[i] /= total || 1
  return { start: s, end: e, text, wordStarts, cum, weight: total }
}

/**
 * @param {ReturnType<import('./tokenize.js').tokenizePage>} model
 * @param {{startWord?:number, maxChars?:number, firstMaxChars?:number}} opts
 */
export function chunkPage(model, { startWord = 0, maxChars = AI_CHUNK.rest, firstMaxChars = maxChars } = {}) {
  const { words, sentences } = model
  if (!words.length || startWord >= words.length) return []
  const first = sentenceIndexAt(model, Math.max(0, startWord))
  const units = []
  for (let i = first; i < sentences.length; i++) {
    const s = i === first ? Math.max(sentences[i].start, startWord) : sentences[i].start
    units.push(...splitLong(words, s, sentences[i].end, maxChars))
  }
  const ranges = []
  let cur = null
  for (const u of units) {
    const len = charLen(words, u.start, u.end)
    const limit = ranges.length === 0 ? firstMaxChars : maxChars
    if (cur && cur.len + 1 + len <= limit) {
      cur.end = u.end
      cur.len += 1 + len
    } else {
      if (cur) ranges.push(cur)
      cur = { start: u.start, end: u.end, len }
    }
  }
  if (cur) ranges.push(cur)
  return ranges.map((r) => buildChunk(words, r.start, r.end))
}

/** Word index (within the chunk) estimated to be playing at `fraction` (0..1) of the chunk's audio. */
export function wordAtFraction(chunk, fraction) {
  const cum = chunk.cum
  let lo = 0
  let hi = cum.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cum[mid] >= fraction) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** Word index (within the chunk) containing character offset `charIndex` of chunk.text. */
export function wordAtChar(chunk, charIndex) {
  const starts = chunk.wordStarts
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= charIndex) lo = mid
    else hi = mid - 1
  }
  return lo
}
