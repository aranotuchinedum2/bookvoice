import { useState } from 'react'
import { ChevronDown } from 'lucide-react'

/** Chapter list. Front matter (copyright, contents...) is skipped on first open but always reachable here. */
export default function ChapterList({ book, currentChapter, onPick }) {
  const frontCount = book.chapters.filter((c) => c.front).length
  const currentIsFront = book.chapters[currentChapter]?.front
  const [showFront, setShowFront] = useState(currentIsFront)

  const item = (c, i) => (
    <li key={c.id}>
      <button
        onClick={() => onPick(i)}
        aria-current={i === currentChapter ? 'true' : undefined}
        className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left hover:bg-soft ${i === currentChapter ? 'bg-soft font-semibold' : ''}`}
      >
        <span className="min-w-0 flex-1">{c.title}</span>
        <span className="shrink-0 text-xs text-muted">
          {c.pages.length} {c.pages.length === 1 ? 'page' : 'pages'}
        </span>
      </button>
    </li>
  )

  return (
    <div>
      {frontCount > 0 && (
        <div className="mb-2">
          <button
            onClick={() => setShowFront((s) => !s)}
            aria-expanded={showFront}
            className="flex min-h-11 w-full items-center justify-between rounded-xl px-3 text-sm font-medium text-muted hover:bg-soft"
          >
            <span>
              Front matter ({frontCount}): skipped when you first open a book
            </span>
            <ChevronDown size={18} className={showFront ? 'rotate-180' : ''} aria-hidden="true" />
          </button>
          {showFront && <ul>{book.chapters.map((c, i) => (c.front ? item(c, i) : null))}</ul>}
        </div>
      )}
      <ul>{book.chapters.map((c, i) => (c.front ? null : item(c, i)))}</ul>
      {book.chapterMethod === 'groups' && (
        <p className="mt-3 rounded-xl bg-soft p-3 text-xs text-muted">
          No chapter titles were found in this file, so pages are grouped in tens.
        </p>
      )}
    </div>
  )
}
