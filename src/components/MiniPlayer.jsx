import { Loader2, Pause, Play, RotateCcw, RotateCw } from 'lucide-react'
import { usePlayback } from '../hooks/playback.jsx'

/** Sticky bar shown on the library screen while a book is playing or paused, so audio is controllable from anywhere. */
export default function MiniPlayer({ onOpen }) {
  const { book, chapter, status, toggle, skip } = usePlayback()
  if (!book || status === 'idle') return null
  const active = status === 'playing' || status === 'loading'
  return (
    <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-3 pt-2 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-2">
        <button onClick={onOpen} className="min-h-12 min-w-0 flex-1 text-left" aria-label={`Open ${book.title} in the reader`}>
          <span className="block truncate text-sm font-semibold">{chapter?.title || book.title}</span>
          <span className="block truncate text-xs text-muted">{book.title}</span>
        </button>
        <button onClick={() => skip(-10)} aria-label="Back 10 seconds" className="grid size-11 place-items-center rounded-full hover:bg-soft">
          <RotateCcw size={20} aria-hidden="true" />
        </button>
        <button
          onClick={toggle}
          aria-label={active ? 'Pause' : 'Play'}
          className="grid size-12 place-items-center rounded-full bg-accent text-accent-ink"
        >
          {status === 'loading' ? <Loader2 className="animate-spin" size={22} aria-hidden="true" /> : active ? <Pause size={22} aria-hidden="true" /> : <Play size={22} aria-hidden="true" />}
        </button>
        <button onClick={() => skip(10)} aria-label="Forward 10 seconds" className="grid size-11 place-items-center rounded-full hover:bg-soft">
          <RotateCw size={20} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
