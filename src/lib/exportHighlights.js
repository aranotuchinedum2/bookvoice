// Builds the .txt export of a book's highlights, with chapter and page context, in reading order.

export function highlightsToText(book, highlights, now = new Date()) {
  const sorted = [...highlights].sort((a, b) => a.c - b.c || a.p - b.p || a.start - b.start)
  const lines = [
    `Highlights from “${book.title}”${book.author ? ` by ${book.author}` : ''}`,
    `Exported ${now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })} · ${sorted.length} highlight${sorted.length === 1 ? '' : 's'}`,
    '',
  ]
  for (const h of sorted) {
    lines.push(`${h.chapterTitle || 'Chapter'} — ${book.format === 'epub' ? 'section page' : 'page'} ${h.pageLabel}`)
    lines.push(`“${h.text}”`)
    lines.push('')
  }
  return lines.join('\n')
}

export function downloadTextFile(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const safeFileName = (s) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'book'
