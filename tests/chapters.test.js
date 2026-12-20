import { describe, it, expect } from 'vitest'
import {
  matchHeading,
  detectFromHeadings,
  startsFromOutline,
  rangesFromStarts,
  groupPages,
  planChapters,
  markFrontMatter,
  firstReadableChapter,
} from '../src/lib/text/chapters.js'

const page = (text) => ({ text })

describe('matchHeading', () => {
  it('recognises numbered and worded chapters', () => {
    expect(matchHeading('CHAPTER 3')).toBe('Chapter 3')
    expect(matchHeading('Chapter IV: The Storm')).toBe('Chapter IV: The Storm')
    expect(matchHeading('Chapter Twelve - Homecoming')).toBe('Chapter Twelve: Homecoming')
    expect(matchHeading('Part II')).toBe('Part II')
  })
  it('takes a subtitle from the following short paragraph', () => {
    expect(matchHeading('CHAPTER I.', 'Down the Rabbit-Hole')).toBe('Chapter I: Down the Rabbit-Hole')
  })
  it('recognises named sections', () => {
    expect(matchHeading('Prologue')).toBe('Prologue')
    expect(matchHeading('EPILOGUE')).toBe('Epilogue')
    expect(matchHeading('Appendix A')).toBe('Appendix A')
  })
  it('rejects body sentences that merely start with the word', () => {
    expect(matchHeading('Chapter 3 explains how the engine works, and why it fails.')).toBeNull()
    expect(matchHeading('Introduction to the problem was long and rather boring, she thought.')).toBeNull()
    expect(matchHeading('x'.repeat(200))).toBeNull()
  })
})

describe('detectFromHeadings', () => {
  it('finds chapter starts at the top of pages', () => {
    const pages = [
      page('Chapter 1\n\nIt began in the rain. '.repeat(1)),
      page('More text about the rain and the road.'),
      page('Chapter 2\n\nThe next morning was clear.'),
      page('Epilogue\n\nYears later.'),
    ]
    expect(detectFromHeadings(pages)).toEqual([
      { title: 'Chapter 1', pageIndex: 0 },
      { title: 'Chapter 2', pageIndex: 2 },
      { title: 'Epilogue', pageIndex: 3 },
    ])
  })
  it('ignores table-of-contents pages', () => {
    const toc = page('Contents\n\nChapter 1 ... 3 Chapter 2 ... 9 Chapter 3 ... 17 Chapter 4 ... 25 Chapter 5 ... 31')
    const pages = [toc, page('Chapter 1\n\nText.'), page('Chapter 2\n\nText.')]
    expect(detectFromHeadings(pages).map((h) => h.pageIndex)).toEqual([1, 2])
  })
  it('returns null when there is fewer than two headings', () => {
    expect(detectFromHeadings([page('Chapter 1\n\nText.'), page('Just prose.')])).toBeNull()
  })
})

describe('outline handling', () => {
  const entries = [
    { title: 'Cover', pageIndex: 0, depth: 0 },
    { title: 'Part One', pageIndex: 4, depth: 0 },
    { title: 'Section a', pageIndex: 5, depth: 1 },
    { title: 'Part Two', pageIndex: 40, depth: 0 },
    { title: 'Broken', pageIndex: null, depth: 0 },
  ]
  it('uses top-level entries and drops unresolved ones', () => {
    expect(startsFromOutline(entries).map((e) => e.title)).toEqual(['Cover', 'Part One', 'Part Two'])
  })
  it('descends to depth 1 if the top level has fewer than 3 entries', () => {
    const wrapped = [
      { title: 'Book', pageIndex: 0, depth: 0 },
      { title: 'Ch 1', pageIndex: 2, depth: 1 },
      { title: 'Ch 2', pageIndex: 9, depth: 1 },
    ]
    expect(startsFromOutline(wrapped)).toHaveLength(3)
  })
  it('returns null for a useless outline', () => {
    expect(startsFromOutline([{ title: 'Only', pageIndex: 0, depth: 0 }])).toBeNull()
  })
  it('builds contiguous ranges and adds opening pages when the first chapter starts late', () => {
    const r = rangesFromStarts([{ title: 'A', pageIndex: 3 }, { title: 'B', pageIndex: 3 }, { title: 'C', pageIndex: 7 }], 10)
    expect(r).toEqual([
      { title: 'Opening pages', start: 0, end: 3 },
      { title: 'A', start: 3, end: 7 },
      { title: 'C', start: 7, end: 10 },
    ])
  })
})

describe('planChapters fallback order', () => {
  const pages = Array.from({ length: 25 }, (_, i) => page(`Just some prose on page ${i}.`))
  it('prefers the outline', () => {
    const plan = planChapters(pages, [
      { title: 'One', pageIndex: 0, depth: 0 },
      { title: 'Two', pageIndex: 10, depth: 0 },
      { title: 'Three', pageIndex: 20, depth: 0 },
    ])
    expect(plan.method).toBe('outline')
  })
  it('then headings', () => {
    const p = [...pages]
    p[0] = page('Chapter 1\n\nBody.')
    p[12] = page('Chapter 2\n\nBody.')
    expect(planChapters(p, null).method).toBe('headings')
  })
  it('then page groups', () => {
    const plan = planChapters(pages, null)
    expect(plan.method).toBe('groups')
    expect(plan.ranges.map((r) => r.title)).toEqual(['Pages 1–10', 'Pages 11–20', 'Pages 21–25'])
    expect(groupPages(1)[0].title).toBe('Page 1')
  })
})

describe('front matter', () => {
  const ch = (title, sampleText = 'Once upon a time. '.repeat(200), totalChars = 5000) => ({ title, sampleText, totalChars })
  it('marks leading copyright / contents / dedication', () => {
    const chapters = [ch('Copyright', 'All rights reserved. ISBN 123', 300), ch('Contents', '', 100), ch('Dedication', 'For Mum', 10), ch('Chapter 1'), ch('Acknowledgements')]
    expect(markFrontMatter(chapters)).toEqual([true, true, true, false, false])
  })
  it('detects an untitled copyright page by its text', () => {
    expect(markFrontMatter([ch('Opening pages', 'Copyright © 2020 Jane Doe. All rights reserved.', 600), ch('Chapter 1')])).toEqual([true, false])
  })
  it('never skips everything', () => {
    expect(markFrontMatter([ch('Contents'), ch('Copyright')])).toEqual([false, false])
  })
  it('never skips real prefaces', () => {
    expect(markFrontMatter([ch('Preface'), ch('Chapter 1')])).toEqual([false, false])
  })
  it('picks the first readable chapter', () => {
    expect(firstReadableChapter([{ front: true }, { front: true }, { front: false }])).toBe(2)
    expect(firstReadableChapter([{ front: false }])).toBe(0)
  })
})
