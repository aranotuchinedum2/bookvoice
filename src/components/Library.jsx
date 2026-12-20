import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Trash2 } from 'lucide-react'
import { listBooks, deleteBook, loadBook, getProgress, storageAvailable } from '../lib/storage/library.js'
import { SAMPLE_ID } from '../data/sampleBook.js'
import { buildSampleBook } from '../data/sample.js'

const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
const when = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

function Card({ book, progress, onOpen, onDelete }) {
  const [confirm, setConfirm] = useState(false)
  const pct = Math.round((progress?.pct || 0) * 100)
  const isSample = book.format === 'sample'
  return (
    <li className="flex gap-3 rounded-2xl border border-line bg-surface p-3">
      <div className="grid h-24 w-[4.5rem] shrink-0 place-items-center overflow-hidden rounded-lg bg-soft text-accent">
        {book.cover ? <img src={book.cover} alt="" className="h-full w-full object-cover" /> : <BookOpen size={28} aria-hidden="true" />}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <button onClick={() => onOpen(book)} className="min-h-11 text-left" aria-label={`${progress ? 'Resume' : 'Open'} ${book.title}`}>
          <span className="line-clamp-2 font-semibold">{book.title}</span>
          {book.author && <span className="block truncate text-sm text-muted">{book.author}</span>}
        </button>
        <p className="truncate text-xs text-muted">
          {isSample
            ? 'Built-in sample · free to listen'
            : `${book.format.toUpperCase()} · ${book.pageCount} pages · ${mb(book.fileSize)} · added ${when(book.addedAt)}`}
        </p>
        {!isSample && <p className="truncate text-xs text-muted">File: {book.fileName}</p>}
        <div className="mt-auto flex items-center gap-2 pt-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
          </div>
          <span className="w-10 text-right text-xs text-muted">{pct}%</span>
        </div>
        {progress?.chapterTitle && <p className="truncate text-xs text-muted">Stopped in: {progress.chapterTitle}</p>}
      </div>
      {!isSample && (
        <div className="flex shrink-0 flex-col items-end justify-between">
          {confirm ? (
            <div className="flex flex-col gap-1">
              <button onClick={() => onDelete(book)} className="min-h-9 rounded-full bg-danger px-3 text-xs font-semibold text-paper">
                Delete
              </button>
              <button onClick={() => setConfirm(false)} className="min-h-9 rounded-full border border-line px-3 text-xs">
                Keep
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirm(true)} aria-label={`Remove ${book.title} from library`} className="grid size-11 place-items-center rounded-full text-muted hover:bg-soft">
              <Trash2 size={18} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </li>
  )
}

export default function Library({ onOpen, refreshKey }) {
  const [books, setBooks] = useState(null)
  const [sampleProgress, setSampleProgress] = useState(null)
  const [storageOk, setStorageOk] = useState(true)

  const refresh = useCallback(async () => {
    setStorageOk(await storageAvailable())
    setBooks(await listBooks())
    setSampleProgress(await getProgress(SAMPLE_ID))
  }, [])
  useEffect(() => {
    refresh()
  }, [refresh, refreshKey])

  const open = async (b) => {
    if (b.format === 'sample') return onOpen(b)
    const full = await loadBook(b.id)
    if (full) onOpen(full)
  }

  if (!books) return null
  return (
    <section aria-labelledby="lib-h" className="grid gap-3">
      <h2 id="lib-h" className="text-xl font-semibold">
        Your library
      </h2>
      {!storageOk && (
        <p role="alert" className="rounded-xl border border-danger/40 px-3 py-2 text-sm text-danger">
          This browser is blocking local storage (private mode?). You can still listen, but books and progress won’t be saved.
        </p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        <Card book={buildSampleBook()} progress={sampleProgress} onOpen={open} />
        {books.map((b) => (
          <Card
            key={b.id}
            book={b}
            progress={b.progress}
            onOpen={open}
            onDelete={async (x) => {
              await deleteBook(x.id)
              refresh()
            }}
          />
        ))}
      </ul>
      {books.length === 0 && (
        <p className="text-sm text-muted">Books you upload appear here with your exact position, so you can resume without uploading again.</p>
      )}
    </section>
  )
}
