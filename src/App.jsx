import { useEffect, useRef, useState } from 'react'
import Home from './components/Home.jsx'
import Reader from './components/Reader.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import MiniPlayer from './components/MiniPlayer.jsx'
import { PlaybackProvider, usePlayback } from './hooks/playback.jsx'
import { useMediaSession } from './hooks/useMediaSession.js'
import { useSettings, THEME_COLORS } from './lib/storage/settings.js'
import { refreshServerStatus } from './lib/api/serverStatus.js'
import { preloadKokoro } from './lib/audio/kokoro.js'
import { loadBook } from './lib/storage/library.js'
import { buildSampleBook } from './data/sample.js'
import { SAMPLE_ID } from './data/sampleBook.js'

const RESTORE_KEY = 'bookvoice:restore'

function Shell() {
  const pb = usePlayback()
  const settings = useSettings()
  const [view, setView] = useState('home')
  const restored = useRef(false)

  useEffect(() => {
    refreshServerStatus()
  }, [])

  // Warm the free AI voice in the background once the page is idle, so it
  // is ready before play is pressed. Skipped on Save-Data/slow links
  // (handled inside preloadKokoro); never blocks paint or upload.
  useEffect(() => {
    const warm = () => preloadKokoro()
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(warm, { timeout: 4000 })
      return () => window.cancelIdleCallback?.(id)
    }
    const t = setTimeout(warm, 2500)
    return () => clearTimeout(t)
  }, [])

  // Also warm on first interaction intent, in case idle hasn't fired yet.
  useEffect(() => {
    const warm = () => preloadKokoro()
    window.addEventListener('pointerdown', warm, { once: true })
    return () => window.removeEventListener('pointerdown', warm)
  }, [])

  // Remember where the reader was, so if the phone discards the page while
  // the screen is locked, reopening lands back in the book (progress is
  // already saved continuously), never on a blank screen.
  useEffect(() => {
    try {
      if (view === 'reader' && pb.book) sessionStorage.setItem(RESTORE_KEY, pb.book.id)
      else if (view === 'home') sessionStorage.removeItem(RESTORE_KEY)
    } catch {
      /* storage unavailable: restore is best-effort */
    }
  }, [view, pb.book])

  useEffect(() => {
    if (restored.current) return
    restored.current = true
    let id = null
    try {
      id = sessionStorage.getItem(RESTORE_KEY)
    } catch {
      /* ignore */
    }
    if (!id) return
    ;(async () => {
      const book = id === SAMPLE_ID ? buildSampleBook() : await loadBook(id).catch(() => null)
      if (book) {
        await pb.openBook(book)
        setView('reader')
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[settings.theme])
  }, [settings.theme])

  useMediaSession()

  return (
    <>
      <a
        href="#main"
        className="sr-only-focusable fixed left-2 top-2 z-[60] rounded-full bg-accent px-4 py-2 font-semibold text-accent-ink"
      >
        Skip to content
      </a>
      {view === 'reader' && pb.book ? (
        <ErrorBoundary key={pb.book.id} onBack={() => setView('home')}>
          <Reader onBack={() => setView('home')} />
        </ErrorBoundary>
      ) : (
        <>
          <Home onOpened={() => setView('reader')} />
          <MiniPlayer onOpen={() => setView('reader')} />
        </>
      )}
    </>
  )
}

export default function App() {
  return (
    <PlaybackProvider>
      <Shell />
    </PlaybackProvider>
  )
}
