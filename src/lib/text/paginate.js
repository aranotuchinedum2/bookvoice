// EPUBs have no fixed pages. We create "reading pages" of roughly `target` characters, split on
// paragraph boundaries (very long paragraphs are split on sentence ends). These are display pages,
// not the printed pages of the paper edition.

function splitLongParagraph(p, max) {
  if (p.length <= max) return [p]
  const sentences = p.match(/[^.!?…]+[.!?…]+["'”’)\]]*\s*|[^.!?…]+$/g) || [p]
  const parts = []
  let cur = ''
  for (const s of sentences) {
    if (cur && cur.length + s.length > max) {
      parts.push(cur.trim())
      cur = ''
    }
    cur += s
  }
  if (cur.trim()) parts.push(cur.trim())
  return parts
}

/** @param {string[]} paragraphs @returns {string[]} page texts (paragraphs joined by blank lines) */
export function paginateParagraphs(paragraphs, target = 1800) {
  const pages = []
  let cur = []
  let len = 0
  for (const para of paragraphs.flatMap((p) => splitLongParagraph(p, target * 1.5))) {
    if (cur.length && len + para.length > target * 1.25) {
      pages.push(cur.join('\n\n'))
      cur = []
      len = 0
    }
    cur.push(para)
    len += para.length
    if (len >= target) {
      pages.push(cur.join('\n\n'))
      cur = []
      len = 0
    }
  }
  if (cur.length) pages.push(cur.join('\n\n'))
  return pages
}
