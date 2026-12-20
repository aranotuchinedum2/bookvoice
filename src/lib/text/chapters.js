// Chapter detection. Order of preference (PDF): outline -> heading patterns -> page groups.
// All functions are pure; the parsers feed them already-extracted data.

const NUM_WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|thirty|forty|fifty'
const CHAPTER_RE = new RegExp(
  `^(chapter|part|book|section)\\s+(\\d{1,3}|[ivxlcdm]{1,8}|${NUM_WORDS})\\b\\s*[.:\\-–—]?\\s*(.*)$`,
  'i',
)
const NAMED_RE =
  /^(prologue|epilogue|preface|foreword|introduction|afterword|conclusion|acknowledg(?:e)?ments?|appendix(?:\s+[a-z0-9]+)?|author'?s note)\b[\s.:—-]*(.{0,60})$/i

const MAX_HEADING = 90

function tidy(s) {
  return s.replace(/\s+/g, ' ').trim()
}

function titleCaseWord(w) {
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
}

/** Is this paragraph a chapter heading? Returns a display title, or null. `nextPara` may supply a subtitle. */
export function matchHeading(para, nextPara) {
  const t = tidy(para)
  if (!t || t.length > MAX_HEADING) return null
  let m = t.match(CHAPTER_RE)
  if (m) {
    let rest = m[3].trim()
    if (rest && (rest.length > 70 || /[.,;]$/.test(rest))) return null
    const label = `${titleCaseWord(m[1])} ${/^[ivxlcdm]+$/i.test(m[2]) ? m[2].toUpperCase() : m[2]}`
    if (!rest && nextPara) {
      const n = tidy(nextPara)
      if (n && n.length <= 70 && !/[.,;]$/.test(n) && !CHAPTER_RE.test(n)) rest = n
    }
    return rest ? `${label}: ${rest}` : label
  }
  m = t.match(NAMED_RE)
  if (m) {
    const rest = m[2].trim()
    if (rest && /[.,;]$/.test(rest)) return null
    const name = m[1].split(' ').map(titleCaseWord).join(' ')
    return name + (rest ? `: ${rest}` : '')
  }
  return null
}

function looksLikeContentsPage(paras, text) {
  if (paras.slice(0, 3).some((p) => /^(table of )?contents$/i.test(tidy(p)))) return true
  const refs = text.match(/\b(chapter|part)\s+(\d{1,3}|[ivxlc]{1,6})\b/gi)
  return !!refs && refs.length >= 5
}

/**
 * Looks for chapter headings near the top of each page.
 * @param {{text:string}[]} pages
 * @returns {{title:string,pageIndex:number}[]|null} null when fewer than 2 headings are found
 */
export function detectFromHeadings(pages) {
  const found = []
  pages.forEach((page, pageIndex) => {
    const paras = page.text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    if (!paras.length || looksLikeContentsPage(paras, page.text)) return
    for (let i = 0; i < Math.min(3, paras.length); i++) {
      const title = matchHeading(paras[i], paras[i + 1])
      if (title) {
        found.push({ title, pageIndex })
        break
      }
    }
  })
  return found.length >= 2 ? found : null
}

/**
 * PDF outline entries -> chapter starts. Uses top-level entries; if there are too few, includes depth 1.
 * @param {{title:string,pageIndex:number|null,depth:number}[]} entries
 */
export function startsFromOutline(entries) {
  const valid = entries.filter((e) => e.title && tidy(e.title) && Number.isInteger(e.pageIndex))
  let picked = valid.filter((e) => e.depth === 0)
  if (picked.length < 3) picked = valid.filter((e) => e.depth <= 1)
  const starts = picked.map((e) => ({ title: tidy(e.title), pageIndex: e.pageIndex }))
  return starts.length >= 2 ? starts : null
}

/** Turns chapter starts into contiguous page ranges covering the whole book. */
export function rangesFromStarts(starts, pageCount, openingTitle = 'Opening pages') {
  const sorted = [...starts].sort((a, b) => a.pageIndex - b.pageIndex)
  const unique = []
  for (const s of sorted) {
    if (s.pageIndex < 0 || s.pageIndex >= pageCount) continue
    if (!unique.length || unique[unique.length - 1].pageIndex !== s.pageIndex) unique.push(s)
  }
  if (!unique.length) return groupPages(pageCount)
  if (unique[0].pageIndex > 0) unique.unshift({ title: openingTitle, pageIndex: 0 })
  return unique.map((s, i) => ({
    title: s.title,
    start: s.pageIndex,
    end: i + 1 < unique.length ? unique[i + 1].pageIndex : pageCount,
  }))
}

/** Last-resort chapters: fixed-size page groups. */
export function groupPages(pageCount, size = 10) {
  const out = []
  for (let s = 0; s < pageCount; s += size) {
    const e = Math.min(pageCount, s + size)
    out.push({ title: e - s === 1 ? `Page ${s + 1}` : `Pages ${s + 1}–${e}`, start: s, end: e, generated: true })
  }
  return out
}

/** Decide chapter page-ranges for a paged document. */
export function planChapters(pages, outlineEntries) {
  const fromOutline = outlineEntries && startsFromOutline(outlineEntries)
  if (fromOutline) return { method: 'outline', ranges: rangesFromStarts(fromOutline, pages.length) }
  const fromHeadings = detectFromHeadings(pages)
  if (fromHeadings) return { method: 'headings', ranges: rangesFromStarts(fromHeadings, pages.length) }
  return { method: 'groups', ranges: groupPages(pages.length) }
}

// ---------------------------------------------------------------- front matter

const FRONT_TITLE_RE =
  /^(copyright(s)?( page| notice)?|title( page)?|half[- ]?title|dedication|contents|table of contents|epigraph|also by .*|other books by .*|praise for .*|about the (author|publisher)|cover|colophon|imprint|legal( notice)?|opening pages|front matter|credits|list of (figures|tables|illustrations)|about this edition|series page)\.?$/i

function looksLikeCopyrightText(text) {
  const head = text.slice(0, 1600).toLowerCase()
  return /all rights reserved|isbn|©|\(c\)\s*\d{4}|library of congress|first (published|edition|printing)/.test(head)
}

/** Is this chapter front matter (copyright, contents, dedication...)? */
export function isFrontMatter(chapter) {
  const title = tidy(chapter.title || '')
  if (FRONT_TITLE_RE.test(title)) return true
  const text = (chapter.sampleText || '').trim()
  const total = chapter.totalChars ?? text.length
  if (total < 4000 && looksLikeCopyrightText(text)) return true
  if (total < 200 && !title) return true
  return false
}

/**
 * Marks LEADING chapters as front matter, stopping at the first real chapter so "Acknowledgements" at
 * the back is never skipped. If everything looks like front matter, nothing is marked.
 * @param {{title:string,sampleText?:string,totalChars?:number}[]} chapters
 * @returns {boolean[]} same length as chapters
 */
export function markFrontMatter(chapters) {
  const flags = chapters.map(() => false)
  for (let i = 0; i < chapters.length; i++) {
    if (isFrontMatter(chapters[i])) flags[i] = true
    else break
  }
  if (flags.every(Boolean)) return flags.map(() => false)
  return flags
}

export function firstReadableChapter(chapters) {
  const i = chapters.findIndex((c) => !c.front)
  return i < 0 ? 0 : i
}
