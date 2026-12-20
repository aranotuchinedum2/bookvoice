import { useEffect, useState } from 'react'
import Home from './components/Home.jsx'
import Reader from './components/Reader.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import MiniPlayer from './components/MiniPlayer.jsx'
import { PlaybackProvider, usePlayback } from './hooks/playback.jsx'
import { useMediaSession } from './hooks/useMediaSession.js'
import { useSettings, THEME_COLORS } from './lib/storage/settings.js'
import { refreshServerStatus } from './lib/api/serverStatus.js'

function Shell() {
  const pb = usePlayback()
  const settings = useSettings()
  const [view, setView] = useState('home')

  useEffect(() => {
    refreshServerStatus()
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
