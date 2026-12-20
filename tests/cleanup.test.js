import { describe, it, expect } from 'vitest'
import {
  normalizeText,
  repairHyphenation,
  reflowParagraphs,
  cleanPlainText,
  itemsToLines,
  isPageNumberLine,
  removeRunningHeadersFooters,
  linesToParagraphs,
} from '../src/lib/text/cleanup.js'

const line = (text, y, extra = {}) => ({ text, y, x: 50, x2: 400, size: 12, ...extra })

describe('normalizeText', () => {
  it('expands ligatures, strips soft hyphens and odd spaces', () => {
    expect(normalizeText('ﬁnal e\u00ADffect\u00A0here\u200B')).toBe('final effect here')
  })
})

describe('repairHyphenation', () => {
  it('joins words hyphenated across lines', () => {
    expect(repairHyphenation('an inter-\nnational affair')).toBe('an international affair')
  })
  it('keeps the hyphen when the next line starts uppercase or with a digit', () => {
    expect(repairHyphenation('the Anglo-\nSaxon era')).toBe('the Anglo-Saxon era')
  })
  it('leaves em dashes and paragraph breaks alone', () => {
    expect(repairHyphenation('end--\nnext')).toBe('end--\nnext')
    expect(repairHyphenation('word-\n\nNew paragraph')).toBe('word-\n\nNew paragraph')
  })
})

describe('reflowParagraphs / cleanPlainText', () => {
  it('turns soft wraps into spaces and preserves paragraph breaks', () => {
    const raw = 'The quick brown\nfox jumps over\nthe lazy dog.\n\n\nA second para-\ngraph here.\n'
    expect(reflowParagraphs(raw)).toEqual(['The quick brown fox jumps over the lazy dog.', 'A second paragraph here.'])
    expect(cleanPlainText(raw)).toBe('The quick brown fox jumps over the lazy dog.\n\nA second paragraph here.')
  })
  it('handles Windows line endings', () => {
    expect(reflowParagraphs('One\r\ntwo\r\n\r\nThree')).toEqual(['One two', 'Three'])
  })
})

describe('itemsToLines', () => {
  const item = (str, x, y, width = str.length * 6) => ({ str, transform: [12, 0, 0, 12, x, y], width })
  it('groups items on a baseline and inserts spaces only where there is a gap', () => {
    const lines = itemsToLines([item('Hel', 50, 700), item('lo', 68, 700), item('world', 90, 700), item('Next line', 50, 686)])
    expect(lines.map((l) => l.text)).toEqual(['Hello world', 'Next line'])
  })
})

describe('page numbers and running headers', () => {
  it('recognises page-number lines', () => {
    for (const t of ['12', '- 12 -', 'Page 4', 'page 4 of 20', 'xiv', '4 / 20']) expect(isPageNumberLine(t)).toBe(true)
    for (const t of ['Chapter 12', '1984 was a year', 'The end']) expect(isPageNumberLine(t)).toBe(false)
  })

  const H = 800
  const makePages = (n) =>
    Array.from({ length: n }, (_, i) => ({
      height: H,
      lines: [
        line(i % 2 ? 'MOBY DICK' : 'Herman Melville', 770),
        line(`Body line one of page ${i} about whales.`, 700),
        line('Second body line continues on.', 686),
        line(String(i + 10), 30),
      ],
    }))

  it('removes repeating headers (even/odd) and page numbers, keeps body text', () => {
    const cleaned = removeRunningHeadersFooters(makePages(12))
    for (const p of cleaned) {
      const texts = p.lines.map((l) => l.text)
      expect(texts).not.toContain('MOBY DICK')
      expect(texts).not.toContain('Herman Melville')
      expect(texts.some((t) => /^\d+$/.test(t))).toBe(false)
      expect(texts.length).toBe(2)
    }
  })

  it('removes headers whose page number changes', () => {
    const pages = Array.from({ length: 8 }, (_, i) => ({
      height: H,
      lines: [line(`The Storm | ${i + 3}`, 772), line('Real text that is unique ' + i, 600)],
    }))
    const cleaned = removeRunningHeadersFooters(pages)
    cleaned.forEach((p) => expect(p.lines).toHaveLength(1))
  })

  it('keeps a one-off line near the top and never touches mid-page text', () => {
    const pages = makePages(10)
    pages[3].lines.unshift(line('A genuine unique opening line', 775))
    const cleaned = removeRunningHeadersFooters(pages)
    expect(cleaned[3].lines.map((l) => l.text)).toContain('A genuine unique opening line')
    expect(cleaned[3].lines.map((l) => l.text)).toContain('Second body line continues on.')
  })
})

describe('linesToParagraphs', () => {
  it('joins wrapped lines, repairs hyphens, and breaks paragraphs on gaps and indents', () => {
    const lines = [
      line('It was a bright cold day and the clocks were strik-', 700),
      line('ing thirteen. Winston slipped quickly through the doors.', 686),
      line('He did not hurry.', 672, { x2: 200 }),
      line('A new paragraph starts here with an indent.', 658, { x: 70 }),
      line('and continues on the next line.', 644),
    ]
    expect(linesToParagraphs(lines)).toEqual([
      'It was a bright cold day and the clocks were striking thirteen. Winston slipped quickly through the doors. He did not hurry.',
      'A new paragraph starts here with an indent. and continues on the next line.',
    ])
  })

  it('treats large vertical gaps and big text as paragraph boundaries', () => {
    const lines = [
      line('CHAPTER ONE', 740, { size: 20, x2: 200 }),
      line('The first line of the chapter runs on', 700),
      line('and wraps to a second line here.', 686),
      line('After a blank gap comes more text.', 650),
      line('which also wraps around.', 636),
      line('and keeps going for a while.', 622),
    ]
    expect(linesToParagraphs(lines)).toEqual([
      'CHAPTER ONE',
      'The first line of the chapter runs on and wraps to a second line here.',
      'After a blank gap comes more text. which also wraps around. and keeps going for a while.',
    ])
  })
})
