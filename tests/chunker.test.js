import { describe, it, expect } from 'vitest'
import { tokenizePage, splitSentences, sentenceRangeAt } from '../src/lib/text/tokenize.js'
import { chunkPage, wordAtFraction, wordAtChar } from '../src/lib/text/chunker.js'
import { paginateParagraphs } from '../src/lib/text/paginate.js'

const sentenceTexts = (text) => {
  const m = tokenizePage(text)
  return m.sentences.map((s) => m.words.slice(s.start, s.end).map((w) => w.t).join(' '))
}

describe('sentence splitting', () => {
  it('splits on . ! ? and keeps quotes with their sentence', () => {
    expect(sentenceTexts('He ran. She said "Stop!" Then it rained.')).toEqual([
      'He ran.',
      'She said "Stop!"',
      'Then it rained.',
    ])
  })
  it('does not split after abbreviations or initials', () => {
    expect(sentenceTexts('Mr. Smith met Dr. J. R. Jones at 5 p.m. today. They left.')).toEqual([
      'Mr. Smith met Dr. J. R. Jones at 5 p.m. today.',
      'They left.',
    ])
  })
  it('keeps dialogue tags with their quote', () => {
    expect(sentenceTexts('"Where?" said Alice. "Here."')).toEqual(['"Where?" said Alice.', '"Here."'])
  })
  it('always ends a sentence at a paragraph break', () => {
    expect(sentenceTexts('No punctuation here\n\nSecond paragraph')).toEqual(['No punctuation here', 'Second paragraph'])
  })
  it('finds the sentence range for a word', () => {
    const m = tokenizePage('One two. Three four five. Six.')
    expect(sentenceRangeAt(m, 3)).toEqual({ start: 2, end: 5 })
  })
  it('cuts pathological giant tokens', () => {
    const m = tokenizePage('x'.repeat(450))
    expect(m.words.length).toBe(3)
  })
})

describe('chunkPage', () => {
  const sentence = (n) => `This is sentence number ${n} of the test passage.`
  const text = Array.from({ length: 40 }, (_, i) => sentence(i)).join(' ')

  it('never exceeds maxChars and covers every word exactly once, in order', () => {
    const model = tokenizePage(text)
    const chunks = chunkPage(model, { maxChars: 300 })
    expect(chunks.length).toBeGreaterThan(3)
    let next = 0
    for (const c of chunks) {
      expect(c.text.length).toBeLessThanOrEqual(300)
      expect(c.start).toBe(next)
      next = c.end
    }
    expect(next).toBe(model.words.length)
  })

  it('breaks on sentence boundaries when sentences fit', () => {
    const model = tokenizePage(text)
    for (const c of chunkPage(model, { maxChars: 300 })) expect(c.text.endsWith('passage.')).toBe(true)
  })

  it('uses a smaller first chunk for quick start', () => {
    const chunks = chunkPage(tokenizePage(text), { maxChars: 600, firstMaxChars: 120 })
    expect(chunks[0].text.length).toBeLessThanOrEqual(120)
    expect(chunks[1].text.length).toBeGreaterThan(300)
  })

  it('starts exactly at the clicked word (partial sentence allowed)', () => {
    const model = tokenizePage('Alpha beta gamma. Delta epsilon zeta. Eta theta.')
    const chunks = chunkPage(model, { startWord: 4, maxChars: 600 })
    expect(chunks[0].start).toBe(4)
    expect(chunks[0].text.startsWith('epsilon zeta.')).toBe(true)
  })

  it('splits an over-long sentence at clause punctuation or word boundaries', () => {
    const long = Array.from({ length: 80 }, (_, i) => `word${i}${i % 10 === 9 ? ',' : ''}`).join(' ') + '.'
    const chunks = chunkPage(tokenizePage(long), { maxChars: 120 })
    expect(chunks.length).toBeGreaterThan(3)
    chunks.forEach((c) => expect(c.text.length).toBeLessThanOrEqual(120))
    expect(chunks.map((c) => c.text).join(' ').split(' ').length).toBe(80)
  })

  it('marks paragraph breaks inside a chunk', () => {
    const chunks = chunkPage(tokenizePage('First para.\n\nSecond para.'), { maxChars: 600 })
    expect(chunks).toHaveLength(1)
    expect(chunks[0].text).toBe('First para.\n\nSecond para.')
  })

  it('returns nothing for empty text or a start beyond the end', () => {
    expect(chunkPage(tokenizePage(''))).toEqual([])
    expect(chunkPage(tokenizePage('a b c'), { startWord: 3 })).toEqual([])
  })

  it('maps audio fraction and character offsets back to words', () => {
    const [c] = chunkPage(tokenizePage('One two three four five six.'), { maxChars: 600 })
    expect(wordAtFraction(c, 0)).toBe(0)
    expect(wordAtFraction(c, 1)).toBe(5)
    expect(wordAtFraction(c, 0.5)).toBeGreaterThan(0)
    expect(wordAtChar(c, 0)).toBe(0)
    expect(wordAtChar(c, c.text.indexOf('four'))).toBe(3)
    expect(wordAtChar(c, c.text.indexOf('four') + 2)).toBe(3)
  })
})

describe('paginateParagraphs', () => {
  it('groups paragraphs into pages near the target size without losing text', () => {
    const paras = Array.from({ length: 30 }, (_, i) => `Paragraph ${i}. ` + 'lorem ipsum '.repeat(30).trim() + '.')
    const pages = paginateParagraphs(paras, 1000)
    expect(pages.length).toBeGreaterThan(5)
    expect(pages.join('\n\n').match(/Paragraph \d+\./g)).toHaveLength(30)
  })
  it('splits a single huge paragraph on sentence ends', () => {
    const pages = paginateParagraphs([Array.from({ length: 200 }, () => 'A fairly ordinary sentence.').join(' ')], 800)
    expect(pages.length).toBeGreaterThan(3)
    pages.forEach((p) => expect(p.endsWith('.')).toBe(true))
  })
})
