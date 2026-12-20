// Text cleanup: normalisation, hyphenation repair, paragraph reflow, and PDF line handling
// (running headers / footers / page numbers). Everything here is pure so it can be unit tested.

const LIGATURES = { 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬀ': 'ff', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' }
const TERMINAL = /[.!?…]["'”’)\]]*$/

export function normalizeText(s) {
  return String(s)
    .replace(/[\uFB00-\uFB06]/g, (c) => LIGATURES[c] || c)
    .replace(/\u00AD/g, '') // soft hyphen
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/[ \t]+/g, ' ')
}

/**
 * Repairs words hyphenated across a line break ("inter-\nnational" -> "international").
 * Limitation: a genuine compound split at a line end ("well-\nknown") loses its hyphen; that is
 * indistinguishable from a typesetting hyphen without a dictionary.
 */
export function repairHyphenation(text) {
  return text
    .replace(/([A-Za-z\u00C0-\u024F]{2,})[-\u2010\u2011][ \t]*\n[ \t]*([a-z\u00DF-\u00FF])/g, '$1$2')
    .replace(/([A-Za-z\u00C0-\u024F]{2,}-)[ \t]*\n[ \t]*([A-Z0-9])/g, '$1$2')
}

/** Plain text (EPUB blocks, .txt) -> array of paragraphs. Blank lines separate paragraphs; single newlines are soft wraps. */
export function reflowParagraphs(raw) {
  const t = normalizeText(String(raw).replace(/\r\n?/g, '\n'))
  return t
    .split(/\n[ \t]*\n+/)
    .map((p) => repairHyphenation(p.trim()).replace(/\s*\n\s*/g, ' ').replace(/ {2,}/g, ' ').trim())
    .filter(Boolean)
}

export function cleanPlainText(raw) {
  return reflowParagraphs(raw).join('\n\n')
}

// ---------------------------------------------------------------- PDF lines

/**
 * pdf.js text items -> visual lines. Items arrive in content-stream order (usually reading order).
 * Limitation: two-column pages whose columns share baselines can be merged into one line.
 * @param {{str:string, transform:number[], width?:number, height?:number}[]} items
 */
export function itemsToLines(items) {
  const lines = []
  let cur = null
  for (const it of items) {
    if (typeof it.str !== 'string') continue
    const [a, b, , , x, y] = it.transform
    const size = Math.hypot(a, b) || it.height || 10
    if (cur && Math.abs(y - cur.y) <= Math.max(2, cur.size * 0.4)) {
      const gap = x - cur.x2
      const needSpace = gap > size * 0.18 && !/\s$/.test(cur.text) && !/^\s/.test(it.str)
      cur.text += (needSpace ? ' ' : '') + it.str
      cur.x2 = Math.max(cur.x2, x + (it.width || 0))
    } else {
      if (!it.str.trim()) continue
      if (cur) lines.push(cur)
      cur = { text: it.str, x, y, x2: x + (it.width || 0), size }
    }
  }
  if (cur) lines.push(cur)
  return lines
    .map((l) => ({ ...l, text: normalizeText(l.text).trim() }))
    .filter((l) => l.text)
}

const PAGE_NUMBER_PATTERNS = [
  /^[-–—\s]*\d{1,4}[-–—\s]*$/,
  /^(page|p\.?)\s*\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i,
  /^[-–—\s]*[ivxlcdm]{1,7}[-–—\s]*$/i,
  /^\d{1,4}\s*(of|\/)\s*\d{1,4}$/i,
]

export function isPageNumberLine(text) {
  const t = text.trim()
  return t.length <= 16 && PAGE_NUMBER_PATTERNS.some((re) => re.test(t))
}

function headerPattern(text) {
  return text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()
}

function inHeaderZone(line, height) {
  return line.y >= height * 0.9
}
function inFooterZone(line, height) {
  return line.y <= height * 0.1
}

/**
 * Removes page numbers and running headers/footers.
 *  - A line in the top/bottom 10% of the page that looks like a page number is always removed.
 *  - A short line in those zones is removed when the same text (digits ignored) shows up in the zones
 *    of >= `threshold` pages (so "THE GREAT GATSBY | 42" and "Chapter 3: The Storm" running heads go,
 *    but one-off lines such as a real first line near the top do not).
 * @param {{height:number, lines:{text:string,y:number}[]}[]} pages
 * @returns {{height:number, lines:any[]}[]} new pages (input is not mutated)
 */
export function removeRunningHeadersFooters(pages) {
  const counts = new Map()
  for (const page of pages) {
    const seen = new Set()
    for (const l of page.lines) {
      if ((inHeaderZone(l, page.height) || inFooterZone(l, page.height)) && l.text.length <= 90) {
        seen.add(headerPattern(l.text))
      }
    }
    for (const k of seen) counts.set(k, (counts.get(k) || 0) + 1)
  }
  const threshold = Math.max(3, Math.min(Math.ceil(pages.length * 0.15), 8))
  return pages.map((page) => ({
    ...page,
    lines: page.lines.filter((l) => {
      const edge = inHeaderZone(l, page.height) || inFooterZone(l, page.height)
      if (!edge) return true
      if (isPageNumberLine(l.text)) return false
      return !(l.text.length <= 90 && (counts.get(headerPattern(l.text)) || 0) >= threshold)
    }),
  }))
}

function median(nums) {
  if (!nums.length) return 0
  const s = [...nums].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

function joinLines(lines) {
  let out = lines[0].text
  for (let i = 1; i < lines.length; i++) {
    const t = lines[i].text
    if (/[A-Za-z\u00C0-\u024F]{2,}[-\u2010\u2011]$/.test(out)) {
      // hyphenated line break: drop the hyphen if the next word continues lowercase, keep it otherwise
      out = /^[a-z\u00DF-\u00FF]/.test(t) ? out.slice(0, -1) + t : out + t
    } else if (/[—–]$/.test(out)) {
      out += t
    } else {
      out += ' ' + t
    }
  }
  return out.replace(/ {2,}/g, ' ').trim()
}

/**
 * Visual lines of one page -> paragraph strings. A new paragraph starts at: a larger-than-usual vertical gap,
 * a heading-sized line, or an indented line after a sentence end, or after a short line that ended a sentence.
 */
export function linesToParagraphs(lines) {
  if (!lines.length) return []
  const gaps = []
  for (let i = 1; i < lines.length; i++) {
    const g = lines[i - 1].y - lines[i].y
    if (g > 0) gaps.push(g)
  }
  const medGap = median(gaps)
  const medSize = median(lines.map((l) => l.size))
  const minX = Math.min(...lines.map((l) => l.x))
  const maxX2 = Math.max(...lines.map((l) => l.x2))
  const paras = []
  let cur = [lines[0]]
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1]
    const line = lines[i]
    const gap = prev.y - line.y
    const bigGap = medGap > 0 && gap > medGap * 1.45
    const headingish = line.size > medSize * 1.25 || prev.size > medSize * 1.25
    const indented = line.x - minX > line.size * 0.9 && TERMINAL.test(prev.text)
    const prevShort = prev.x2 < maxX2 - line.size * 3 && TERMINAL.test(prev.text)
    if (bigGap || headingish || indented || prevShort) {
      paras.push(cur)
      cur = []
    }
    cur.push(line)
  }
  paras.push(cur)
  return paras.map(joinLines).filter(Boolean)
}
