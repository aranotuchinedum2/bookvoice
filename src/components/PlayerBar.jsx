import { useEffect, useState } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, ChevronUp, Highlighter, Loader2, Pause, Play, RotateCcw, RotateCw, Share2, SkipBack, SkipForward } from 'lucide-react'
import { SPEED_STEPS } from '../../shared/constants.js'
import { KOKORO_VOICES } from '../lib/audio/voices.js'

const SLEEP_OPTIONS = [15, 30, 60]

function useMinutesLeft(endsAt) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!endsAt) return
    const t = setInterval(() => tick((n) => n + 1), 15000)
    return () => clearInterval(t)
  }, [endsAt])
  return endsAt ? Math.max(1, Math.ceil((endsAt - Date.now()) / 60000)) : null
}

const round = 'grid place-items-center rounded-full hover:bg-soft'

// Merged from Christine's build: share + time-remaining estimate.
// ~900 chars/min at 1x (about 150 wpm); divided by the current speed.
function minutesRemaining(book, pos, rate) {
  if (!book?.chapters?.length) return null
  let total = 0
  let done = 0
  book.chapters.forEach((c, ci) => {
    const chars = c.totalChars || c.pages.reduce((n, pg) => n + pg.text.length, 0)
    total += chars
    if (ci < pos.c) done += chars
    else if (ci === pos.c) {
      c.pages.forEach((pg, pi) => {
        if (pi < pos.p) done += pg.text.length
        else if (pi === pos.p) {
          const words = pg.text.split(/\s+/).filter(Boolean)
          done += words.length ? Math.min(1, pos.w / words.length) * pg.text.length : 0
        }
      })
    }
  })
  if (!total) return null
  return Math.max(0, Math.round((total - done) / (900 * (rate || 1))))
}

async function shareBook(book) {
  const text = `I'm listening to ${book.title} with BookVoice.`
  try {
    if (navigator.share) await navigator.share({ title: 'BookVoice', text, url: location.href })
    else await navigator.clipboard.writeText(`${text} ${location.href}`)
  } catch { /* user cancelled the share sheet */ }
}

export default function PlayerBar({ pb, expanded, onToggleExpanded, onBookmark, onHighlight, onOpenSettings }) {
  const { status, buffer, chapter, page, pos, book, voice, rate, sleepEndsAt } = pb
  const active = status === 'playing' || status === 'loading'
  const left = useMinutesLeft(sleepEndsAt)
  const voiceLabel = voice === 'browser' ? 'Browser voice' : `${KOKORO_VOICES.find((v) => v.id === voice)?.label || voice} (free AI)`
  const pageNo = pos.p + 1
  const pageTotal = chapter.pages.length
  const minsLeft = minutesRemaining(book, pos, rate)

  return (
    <div className="safe-bottom border-t border-line bg-surface/95 px-3 pt-2 backdrop-blur">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between gap-3 px-1 text-xs text-muted">
          <span className="min-w-0 truncate">
            {chapter.title} · page {page.label}
            {pageTotal > 1 ? ` (${pageNo}/${pageTotal})` : ''}{minsLeft != null ? ` · ~${minsLeft} min left` : ''}
          </span>
          <button onClick={onOpenSettings} className="min-h-8 shrink-0 underline decoration-dotted underline-offset-2">
            {status === 'loading' ? (buffer?.buffering ? `Buffering… ${buffer.readySeconds}s ready · ` : 'Loading audio… · ') : ''}
            {voiceLabel}
          </button>
        </div>

        <div className="flex items-center justify-between py-1" role="group" aria-label="Player controls">
          <button onClick={() => pb.goChapter(-1)} aria-label="Previous chapter" className={`${round} size-12`}>
            <SkipBack size={22} aria-hidden="true" />
          </button>
          <button onClick={() => pb.skip(-10)} aria-label="Back 10 seconds" className={`${round} size-12`}>
            <RotateCcw size={22} aria-hidden="true" />
          </button>
          <button
            onClick={pb.toggle}
            aria-label={active ? 'Pause' : 'Play'}
            className="grid size-16 place-items-center rounded-full bg-accent text-accent-ink shadow-lg hover:brightness-110"
          >
            {status === 'loading' ? <Loader2 className="animate-spin" size={30} aria-hidden="true" /> : active ? <Pause size={30} aria-hidden="true" /> : <Play size={30} className="translate-x-0.5" aria-hidden="true" />}
          </button>
          <button onClick={() => pb.skip(10)} aria-label="Forward 10 seconds" className={`${round} size-12`}>
            <RotateCw size={22} aria-hidden="true" />
          </button>
          <button onClick={() => pb.goChapter(1)} aria-label="Next chapter" className={`${round} size-12`}>
            <SkipForward size={22} aria-hidden="true" />
          </button>
          <button
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            aria-controls="more-controls"
            aria-label={expanded ? 'Hide more controls' : 'Show more controls'}
            className={`${round} size-10 sm:hidden`}
          >
            <ChevronUp size={20} className={expanded ? 'rotate-180' : ''} aria-hidden="true" />
          </button>
        </div>

        <div id="more-controls" className={`${expanded ? 'flex' : 'hidden'} items-center justify-between gap-1 pb-1 sm:flex`}>
          <button onClick={() => pb.goPage(-1)} aria-label="Previous page" className={`${round} size-11`}>
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <label className="flex items-center">
            <span className="sr-only">Playback speed</span>
            <select
              value={rate}
              onChange={(e) => pb.setRate(Number(e.target.value))}
              className="min-h-11 rounded-full border border-line bg-paper px-3 text-sm font-medium"
            >
              {SPEED_STEPS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center">
            <span className="sr-only">Sleep timer</span>
            <select
              value=""
              onChange={(e) => pb.setSleep(Number(e.target.value))}
              className="min-h-11 max-w-[9.5rem] rounded-full border border-line bg-paper px-3 text-sm"
            >
              <option value="" disabled hidden>
                {left ? `Sleep in ${left} min` : 'Sleep timer'}
              </option>
              <option value={0}>{left ? 'Cancel timer' : 'Off'}</option>
              {SLEEP_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </select>
          </label>
          <button onClick={onBookmark} aria-label="Bookmark this spot" className={`${round} size-11`}>
            <Bookmark size={20} aria-hidden="true" />
          </button>
          <button onClick={onHighlight} aria-label="Highlight current sentence or selection" className={`${round} size-11`}>
            <Highlighter size={20} aria-hidden="true" />
          </button>
          <button onClick={() => shareBook(book)} aria-label="Share this book" className={`${round} size-11`}>
            <Share2 size={20} aria-hidden="true" />
          </button>
          <button onClick={() => pb.goPage(1)} aria-label="Next page" className={`${round} size-11`}>
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        </div>
        <span className="sr-only" aria-live="polite">
          {status === 'playing' ? `Playing ${book.title}` : status === 'paused' ? 'Paused' : ''}
        </span>
      </div>
    </div>
  )
}
