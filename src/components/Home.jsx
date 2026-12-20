import { useRef, useState } from 'react'
import { BookOpen, Download, Headphones, Zap } from 'lucide-react'
import Dropzone from './Dropzone.jsx'
import ImportStatus from './ImportStatus.jsx'
import Library from './Library.jsx'
import VoicePicker from './VoicePicker.jsx'
import ThemeSwitch from './ThemeSwitch.jsx'
import { importBookFile } from '../lib/parsers/index.js'
import { buildSampleBook } from '../data/sample.js'
import { usePlayback } from '../hooks/playback.jsx'
import { useInstallPrompt } from '../hooks/useInstallPrompt.js'

export default function Home({ onOpened }) {
  const pb = usePlayback()
  const install = useInstallPrompt()
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState({ warnings: [], notice: null })
  const [libraryKey, setLibraryKey] = useState(0)
  const abort = useRef(null)

  const startSample = async () => {
    pb.narrator.ai.unlock() // inside the click, so iOS lets us start audio after the awaits below
    await pb.openBook(buildSampleBook())
    onOpened()
    pb.play()
  }

  const openFromLibrary = async (book) => {
    pb.narrator.ai.unlock()
    await pb.openBook(book)
    onOpened()
  }

  const handleFile = async (file) => {
    setError(null)
    setMessage({ warnings: [], notice: null })
    abort.current = new AbortController()
    setProgress({ message: 'Starting…' })
    try {
      const { book, duplicate, warnings } = await importBookFile(file, {
        signal: abort.current.signal,
        onProgress: (p) => setProgress({ ...p }),
      })
      setProgress(null)
      setLibraryKey((k) => k + 1)
      await pb.openBook(book)
      if (duplicate) pb.flashNotice(`“${book.title}” is already in your library, so we opened it where you left off.`)
      else if (warnings.length) pb.flashNotice(warnings.join(' '))
      onOpened()
    } catch (e) {
      setProgress(null)
      if (e?.name === 'AbortError') return
      setError(e?.code ? e.message : `Something went wrong while reading this file (${e?.message || 'unknown error'}). It may be damaged or unsupported.`)
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-32 pt-6">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xl font-bold">
          <span className="grid size-9 place-items-center rounded-xl bg-accent text-accent-ink">
            <Headphones size={20} aria-hidden="true" />
          </span>
          BookVoice
        </div>
        <div className="flex items-center gap-2">
          {install && (
            <button onClick={install} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-3 text-sm font-medium hover:bg-soft sm:px-4">
              <Download size={16} aria-hidden="true" /> Install app
            </button>
          )}
          <ThemeSwitch />
        </div>
      </header>

      <main id="main">
        <section className="py-8">
          <h1 className="font-serif text-4xl font-bold leading-tight sm:text-5xl">Turn any book into an audiobook.</h1>
        </section>

        <section aria-label="Open a book" className="grid gap-4">
          <Dropzone onFile={handleFile} disabled={!!progress} />
          <ImportStatus
            progress={progress}
            error={error}
            warnings={message.warnings}
            notice={message.notice}
            onCancel={() => abort.current?.abort()}
            onDismiss={() => {
              setError(null)
              setMessage({ warnings: [], notice: null })
            }}
          />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button
              onClick={startSample}
              className="inline-flex min-h-14 items-center justify-center gap-3 rounded-full bg-accent px-7 text-lg font-semibold text-accent-ink shadow-lg hover:brightness-110"
            >
              <Zap size={22} aria-hidden="true" /> Listen to the sample book
            </button>
            <p className="text-sm text-muted">
              <em>Alice’s Adventures in Wonderland</em>, free. No file needed.
            </p>
          </div>
        </section>

        <section aria-label="Voice" className="mt-8">
          <VoicePicker value={pb.voice} onSelect={pb.setVoice} onBeforePreview={pb.pause} browserVoiceURI={pb.voiceURI} />
        </section>

        <div className="mt-8">
          <Library onOpen={openFromLibrary} refreshKey={libraryKey} />
        </div>
      </main>

      <footer className="mt-12 flex items-center gap-2 text-xs text-muted">
        <BookOpen size={14} aria-hidden="true" /> Sample text: Project Gutenberg ebook #11 (public domain).
      </footer>
    </div>
  )
}
