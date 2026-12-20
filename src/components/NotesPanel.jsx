import { useState } from 'react'
import { Download, Trash2 } from 'lucide-react'
import { downloadTextFile, highlightsToText, safeFileName } from '../lib/exportHighlights.js'

export default function NotesPanel({ book, notes, onJump }) {
  const [tab, setTab] = useState('bookmarks')
  const tabBtn = (id, label, n) => (
    <button
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`min-h-11 flex-1 rounded-full text-sm font-medium ${tab === id ? 'bg-accent text-accent-ink' : 'hover:bg-soft'}`}
    >
      {label} ({n})
    </button>
  )
  const sortPos = (a, b) => a.pos.c - b.pos.c || a.pos.p - b.pos.p || a.pos.w - b.pos.w
  const hls = [...notes.highlights].sort((a, b) => a.c - b.c || a.p - b.p || a.start - b.start)

  return (
    <div>
      <div role="tablist" aria-label="Notes" className="mb-4 flex gap-2 rounded-full border border-line p-1">
        {tabBtn('bookmarks', 'Bookmarks', notes.bookmarks.length)}
        {tabBtn('highlights', 'Highlights', notes.highlights.length)}
      </div>

      {tab === 'bookmarks' && (
        <ul className="grid gap-2" role="tabpanel">
          {notes.bookmarks.length === 0 && <li className="text-sm text-muted">No bookmarks yet. Press the bookmark button (or B) to save your spot.</li>}
          {[...notes.bookmarks].sort(sortPos).map((b) => (
            <li key={b.id} className="flex items-center gap-2 rounded-2xl border border-line p-2">
              <button onClick={() => onJump(b.pos)} className="min-h-12 min-w-0 flex-1 rounded-xl px-2 text-left hover:bg-soft">
                <span className="block truncate text-sm font-semibold">{b.chapterTitle}</span>
                <span className="block truncate text-xs text-muted">page {b.pageLabel} · {b.snippet}</span>
              </button>
              <button onClick={() => notes.removeBookmark(b.id)} aria-label={`Delete bookmark in ${b.chapterTitle}, page ${b.pageLabel}`} className="grid size-11 place-items-center rounded-full text-muted hover:bg-soft">
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {tab === 'highlights' && (
        <div role="tabpanel">
          <ul className="grid gap-2">
            {hls.length === 0 && (
              <li className="text-sm text-muted">
                Select some text on the page, then choose “Highlight”. Or press H while listening to mark the current sentence.
              </li>
            )}
            {hls.map((h) => (
              <li key={h.id} className="flex items-center gap-2 rounded-2xl border border-line p-2">
                <button onClick={() => onJump({ c: h.c, p: h.p, w: h.start })} className="min-h-12 min-w-0 flex-1 rounded-xl px-2 text-left hover:bg-soft">
                  <span className="line-clamp-3 text-sm italic">“{h.text}”</span>
                  <span className="block truncate text-xs text-muted">{h.chapterTitle} · page {h.pageLabel}</span>
                </button>
                <button onClick={() => notes.removeHighlight(h.id)} aria-label={`Delete highlight: ${h.text.slice(0, 40)}`} className="grid size-11 place-items-center rounded-full text-muted hover:bg-soft">
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {hls.length > 0 && (
            <button
              onClick={() => downloadTextFile(`${safeFileName(book.title)}-highlights.txt`, highlightsToText(book, notes.highlights))}
              className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-full bg-accent px-5 font-semibold text-accent-ink hover:brightness-110"
            >
              <Download size={18} aria-hidden="true" /> Export as .txt
            </button>
          )}
        </div>
      )}
    </div>
  )
}
