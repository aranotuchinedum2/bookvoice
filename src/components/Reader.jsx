import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, Highlighter, List, Settings, Sparkles, Volume2, X } from 'lucide-react'
import PageView from './PageView.jsx'
import PlayerBar from './PlayerBar.jsx'
import ErrorBanner from './ErrorBanner.jsx'
import Sheet from './Sheet.jsx'
import ChapterList from './ChapterList.jsx'
import NotesPanel from './NotesPanel.jsx'
import SettingsPanel from './SettingsPanel.jsx'
import SummaryPanel from './SummaryPanel.jsx'
import { usePlayback } from '../hooks/playback.jsx'
import { useNotes } from '../hooks/useNotes.js'
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts.js'
import { useSettings } from '../lib/storage/settings.js'
import { sentenceRangeAt, tokenizePage } from '../lib/text/tokenize.js'

const PANELS = { chapters: 'Chapters', notes: 'Bookmarks & highlights', summary: 'Chapter summary', settings: 'Voice & reading settings' }

export default function Reader({ onBack }) {
  const pb = usePlayback()
  const settings = useSettings()
  const { book, chapter, page, pos, status } = pb
  const notes = useNotes(book)
  const [panel, setPanel] = useState(null)
  const [selection, setSelection] = useState(null)
  const [expanded, setExpanded] = useState(false)
  const [flash, setFlash] = useState('')
  const flashTimer = useRef(0)
  const wordRef = useRef(0)
  wordRef.current = pos.w

  const say = useCallback((msg) => {
    setFlash(msg)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(''), 3500)
  }, [])

  const model = useMemo(() => tokenizePage(page?.text || ''), [page?.text])
  const pageHighlights = useMemo(() => notes.highlights.filter((h) => h.c === pos.c && h.p === pos.p), [notes.highlights, pos.c, pos.p])

  useEffect(() => {
    document.title = `${chapter?.title || ''} · ${book?.title || 'BookVoice'}`
    return () => {
      document.title = 'BookVoice: turn a PDF or EPUB into an audiobook'
    }
  }, [chapter?.title, book?.title])

  // New page: scroll to the saved/jumped-to word if it is deep in the page, otherwise to the top.
  useEffect(() => {
    setSelection(null)
    requestAnimationFrame(() => {
      const w = wordRef.current
      const el = w > 3 ? document.querySelector(`[data-w="${w}"]`) : null
      if (el) el.scrollIntoView({ block: 'center' })
      else window.scrollTo({ top: 0 })
    })
  }, [pos.c, pos.p])

  const clearSelection = () => {
    window.getSelection()?.removeAllRanges()
    setSelection(null)
  }

  const highlightRange = (start, end) => {
    if (pageHighlights.some((h) => h.start === start && h.end === end)) return say('That passage is already highlighted.')
    notes.addHighlight({ c: pos.c, p: pos.p, start, end, text: model.words.slice(start, end).map((w) => w.t).join(' ') })
    clearSelection()
    say('Highlight saved.')
  }
  const highlightNow = () => {
    if (selection) return highlightRange(selection.start, selection.end)
    if (status !== 'idle') {
      const r = sentenceRangeAt(model, pos.w)
      return highlightRange(r.start, r.end)
    }
    say('Select some text first, or start listening to highlight the current sentence.')
  }
  const bookmarkHere = () => {
    notes.addBookmark(pos, `${model.words.slice(pos.w, pos.w + 10).map((w) => w.t).join(' ')}…`)
    say('Bookmark saved.')
  }

  useKeyboardShortcuts(
    {
      toggle: pb.toggle,
      goPage: pb.goPage,
      goChapter: pb.goChapter,
      skip: pb.skip,
      rate: () => pb.rate,
      setRate: pb.setRate,
      bookmark: bookmarkHere,
      highlight: highlightNow,
    },
    panel === null,
  )

  if (!book || !chapter || !page) {
    return (
      <main className="mx-auto w-full max-w-xl px-5 py-16 text-center">
        <h1 className="font-serif text-3xl font-bold">That book could not be opened.</h1>
        <p className="mt-3 text-muted">It may not have finished importing. Go back and try again.</p>
        <button onClick={onBack} className="mt-6 inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-accent-ink">
          Back to library
        </button>
      </main>
    )
  }
  const first = pb.globalPage === 1
  const last = pb.globalPage === book.pageCount
  const iconBtn = 'grid size-11 place-items-center rounded-full hover:bg-soft'

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center gap-1 px-2 py-1">
          <button onClick={onBack} aria-label="Back to library (audio keeps playing)" className={iconBtn}>
            <ArrowLeft size={22} aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1 px-1">
            <p className="truncate text-sm font-semibold">{book.title}</p>
            <p className="truncate text-xs text-muted">{chapter.title}</p>
          </div>
          <button onClick={() => setPanel('chapters')} aria-label="Chapters" className={iconBtn}>
            <List size={22} aria-hidden="true" />
          </button>
          <button onClick={() => setPanel('summary')} aria-label="Summarize this chapter" className={iconBtn}>
            <Sparkles size={22} aria-hidden="true" />
          </button>
          <button onClick={() => setPanel('notes')} aria-label="Bookmarks and highlights" className={iconBtn}>
            <Bookmark size={22} aria-hidden="true" />
          </button>
          <button onClick={() => setPanel('settings')} aria-label="Voice and reading settings" className={iconBtn}>
            <Settings size={22} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-2xl px-5 pb-72 pt-6">
        {pb.skippedFront > 0 && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl bg-soft p-3 text-sm" role="note">
            <p className="flex-1">
              Skipped {pb.skippedFront} front-matter {pb.skippedFront === 1 ? 'section' : 'sections'} (copyright, contents and similar) and started at
              “{chapter.title}”. <button className="font-semibold underline" onClick={() => setPanel('chapters')}>Show them</button>
            </p>
            <button onClick={pb.dismissFrontNote} aria-label="Dismiss" className="grid size-8 place-items-center rounded-full hover:bg-paper">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {pb.notice && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl bg-soft p-3 text-sm" role="status">
            <Volume2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p className="flex-1">{pb.notice}</p>
            <button onClick={pb.dismissNotice} aria-label="Dismiss" className="grid size-8 place-items-center rounded-full hover:bg-paper">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        <h1 className="font-serif text-2xl font-bold leading-snug">{chapter.title}</h1>
        <p className="mb-5 mt-1 text-sm text-muted">
          Page {page.label}
          {chapter.front ? ' · front matter' : ''}
        </p>

        <PageView
          model={model}
          fontSize={settings.fontSize}
          highlights={pageHighlights}
          activeWord={status === 'idle' ? null : pos.w}
          following={status === 'playing' || status === 'loading'}
          mode={settings.highlightMode}
          onReadFrom={pb.readFrom}
          onSelect={setSelection}
        />

        <nav aria-label="Page navigation" className="mt-8 flex justify-between gap-3">
          <button disabled={first} onClick={() => pb.goPage(-1)} className="min-h-12 flex-1 rounded-full border border-line px-5 font-medium hover:bg-soft">
            ← Previous page
          </button>
          <button disabled={last} onClick={() => pb.goPage(1)} className="min-h-12 flex-1 rounded-full border border-line px-5 font-medium hover:bg-soft">
            Next page →
          </button>
        </nav>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-30">
        <div className="sr-only" role="status" aria-live="polite">
          {flash}
        </div>
        {flash && (
          <div className="mx-auto mb-2 w-fit rounded-full bg-ink px-4 py-2 text-sm text-paper shadow-lg" aria-hidden="true">
            {flash}
          </div>
        )}
        {selection && (
          <div className="mx-auto mb-2 flex w-fit max-w-[95vw] items-center gap-1 rounded-full border border-line bg-surface p-1 shadow-xl" role="toolbar" aria-label="Selected text actions">
            <button onClick={() => highlightRange(selection.start, selection.end)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-4 text-sm font-semibold text-accent-ink">
              <Highlighter size={16} aria-hidden="true" /> Highlight ({selection.end - selection.start} words)
            </button>
            <button
              onClick={() => {
                pb.readFrom(selection.start)
                clearSelection()
              }}
              className="min-h-11 rounded-full px-4 text-sm font-medium hover:bg-soft"
            >
              Read from here
            </button>
            <button onClick={clearSelection} aria-label="Clear selection" className="grid size-11 place-items-center rounded-full hover:bg-soft">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        <ErrorBanner error={pb.error} onRetry={pb.retry} onUseBrowser={pb.useBrowserVoiceNow} onDismiss={pb.dismissError} />
        <PlayerBar
          pb={pb}
          expanded={expanded}
          onToggleExpanded={() => setExpanded((e) => !e)}
          onBookmark={bookmarkHere}
          onHighlight={highlightNow}
          onOpenSettings={() => setPanel('settings')}
        />
      </div>

      {panel && (
        <Sheet title={PANELS[panel]} onClose={() => setPanel(null)} wide={panel === 'notes'}>
          {panel === 'chapters' && (
            <ChapterList
              book={book}
              currentChapter={pos.c}
              onPick={(i) => {
                pb.jump({ c: i, p: 0, w: 0 })
                setPanel(null)
              }}
            />
          )}
          {panel === 'notes' && (
            <NotesPanel
              book={book}
              notes={notes}
              onJump={(p) => {
                pb.jump(p)
                setPanel(null)
              }}
            />
          )}
          {panel === 'summary' && <SummaryPanel book={book} chapter={chapter} />}
          {panel === 'settings' && <SettingsPanel pb={pb} />}
        </Sheet>
      )}
    </div>
  )
}
