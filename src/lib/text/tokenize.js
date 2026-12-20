// Turns page text (paragraphs separated by blank lines) into a word/sentence model.
// The SAME model is used for rendering words, click-to-read and chunking for TTS, so a word index
// always means the same thing everywhere.

const TERMINAL = /[.!?…]+["'”’)\]]*$/
const CLOSERS = /["'”’)\]]+$/
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'mt', 'vs', 'fig', 'vol', 'inc', 'ltd', 'co',
  'gen', 'col', 'capt', 'lt', 'sgt', 'rev', 'hon', 'no', 'e.g', 'i.e', 'u.s', 'a.m', 'p.m', 'approx', 'cf', 'ch',
])
const MAX_TOKEN = 200 // pathological "words" (base64 blobs, URLs) are cut so TTS requests stay small

function firstLetter(s) {
  const m = s.match(/[A-Za-z\u00C0-\u024F]/)
  return m ? m[0] : ''
}

/** Does the word at `word` end a sentence, given the following word (or undefined)? */
export function endsSentence(word, next) {
  if (!TERMINAL.test(word.t)) return false
  const core = word.t.replace(CLOSERS, '')
  if (/\.$/.test(core) && !/[!?…]$/.test(core)) {
    const base = core.replace(/\.+$/, '')
    if (!/\.\.\.$/.test(core)) {
      if (ABBREVIATIONS.has(base.toLowerCase())) return false
      if (/^[A-Z]$/.test(base)) return false // initials: "J. R. R. Tolkien"
      if (/^([A-Za-z]\.)+[A-Za-z]$/.test(base)) return false // "U.S." "e.g."
    }
  }
  if (!next || next.para !== word.para) return true
  const letter = firstLetter(next.t)
  // A lowercase continuation ("...?" said Alice) means we are still in the same sentence.
  if (letter && letter === letter.toLowerCase() && letter !== letter.toUpperCase()) return false
  return true
}

export function splitSentences(words) {
  const sentences = []
  let start = 0
  for (let i = 0; i < words.length; i++) {
    const next = words[i + 1]
    const lastOfParagraph = !next || next.para !== words[i].para
    if (lastOfParagraph || endsSentence(words[i], next)) {
      sentences.push({ start, end: i + 1 })
      start = i + 1
    }
  }
  return sentences
}

/**
 * @param {string} text paragraphs separated by blank lines
 * @returns {{words:{t:string,para:number}[], paras:{start:number,end:number}[], sentences:{start:number,end:number}[]}}
 */
export function tokenizePage(text) {
  const words = []
  const paras = []
  const paragraphs = String(text || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
  paragraphs.forEach((p, pi) => {
    const start = words.length
    for (const raw of p.split(/\s+/)) {
      if (!raw) continue
      for (let i = 0; i < raw.length; i += MAX_TOKEN) words.push({ t: raw.slice(i, i + MAX_TOKEN), para: pi })
    }
    if (words.length > start) paras.push({ start, end: words.length })
  })
  return { words, paras, sentences: splitSentences(words) }
}

/** Index of the sentence containing word `w` (binary search). */
export function sentenceIndexAt(model, w) {
  const s = model.sentences
  let lo = 0
  let hi = s.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (s[mid].start <= w) lo = mid
    else hi = mid - 1
  }
  return Math.max(0, lo)
}

export function sentenceRangeAt(model, w) {
  return model.sentences[sentenceIndexAt(model, w)] || { start: 0, end: 0 }
}

export function wordCount(text) {
  return tokenizePage(text).words.length
}
