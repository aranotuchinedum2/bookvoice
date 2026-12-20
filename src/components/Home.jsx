import { useRef, useState } from 'react'
import { BookOpen, Download, Headphones, ShieldCheck, Sparkles, Zap } from 'lucide-react'
import Dropzone from './Dropzone.jsx'
import ImportStatus from './ImportStatus.jsx'
import Library from './Library.jsx'
import VoiceList from './VoiceList.jsx'
import ThemeSwitch from './ThemeSwitch.jsx'
import { importBookFile } from '../lib/parsers/index.js'
import { buildSampleBook } from '../data/sample.js'
import { usePlayback } from '../hooks/playback.jsx'
import { useServerStatus } from '../lib/api/serverStatus.js'
import { useInstallPrompt } from '../hooks/useInstallPrompt.js'

const minutes = (chars) => Math.round(chars / 900) // ~15 characters of speech per second

export default function Home({ onOpened }) {
  const pb = usePlayback()
  const server = useServerStatus()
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

  const limits = server.limits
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
        <section className="py-10">
          <h1 className="font-serif text-4xl font-bold leading-tight sm:text-5xl">Turn any book into an audiobook.</h1>
          <p className="mt-4 max-w-xl text-lg text-muted">
            Open a PDF or EPUB and BookVoice reads it to you, in natural AI voices or your device’s free built-in voice. Tap any word to start
            reading from there, and pick up exactly where you left off next time.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              onClick={startSample}
              className="inline-flex min-h-14 items-center justify-center gap-3 rounded-full bg-accent px-7 text-lg font-semibold text-accent-ink shadow-lg hover:brightness-110"
            >
              <Zap size={22} aria-hidden="true" /> Listen to the sample book
            </button>
            <p className="text-sm text-muted">
              <em>Alice’s Adventures in Wonderland</em>, public domain. No file needed.
            </p>
          </div>
        </section>

        <section aria-labelledby="up-h" className="grid gap-3">
          <h2 id="up-h" className="text-xl font-semibold">
            Or bring your own book
          </h2>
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
        </section>

        <section aria-labelledby="priv-h" className="mt-10 rounded-3xl border border-line bg-surface p-5">
          <h2 id="priv-h" className="flex items-center gap-2 text-xl font-semibold">
            <ShieldCheck className="text-accent" size={22} aria-hidden="true" /> Your book stays on your device
          </h2>
          <ul className="mt-3 grid gap-2 text-[15px]">
            <li>
              <strong>Your file is never uploaded.</strong> The PDF or EPUB is opened and read inside this browser tab.
            </li>
            <li>
              <strong>Only the passage being narrated is sent</strong>, a few sentences at a time, to OpenAI to create the AI voice. It isn’t
              logged or stored by this site.
            </li>
            <li>
              <strong>The browser voice sends nothing anywhere.</strong>
            </li>
            <li>
              Your library, bookmarks and highlights are saved <strong>in this browser only</strong>. Clearing site data removes them.
            </li>
          </ul>
        </section>

        <section aria-labelledby="voices-h" className="mt-10 grid gap-3">
          <h2 id="voices-h" className="text-xl font-semibold">
            Hear the voices first
          </h2>
          <p className="text-sm text-muted">The same sentence in every voice. No upload needed.</p>
          <VoiceList />
        </section>

        <section aria-labelledby="limits-h" className="mt-10 rounded-3xl border border-line bg-soft p-5">
          <h2 id="limits-h" className="flex items-center gap-2 text-xl font-semibold">
            <Sparkles className="text-accent" size={22} aria-hidden="true" /> What’s free, and the limits
          </h2>
          <ul className="mt-3 grid gap-2 text-[15px]">
            <li>
              <strong>Browser voice:</strong> free and unlimited, for any book.
            </li>
            {server.loaded && !server.aiEnabled ? (
              <li>
                <strong>AI voices:</strong> not enabled on this deployment (no OpenAI key is configured), so everything runs on the browser voice.
              </li>
            ) : (
              <>
                <li>
                  <strong>AI voices on your own books:</strong> {limits ? `${limits.book.toLocaleString('en-US')} characters` : 'a daily allowance'} per visitor
                  per day{limits ? ` (about ${minutes(limits.book)} minutes of audio)` : ''}, so a public demo can’t run up an unlimited bill.
                </li>
                <li>
                  <strong>AI voices on the sample book:</strong> {limits ? `${limits.sample.toLocaleString('en-US')} characters` : 'a separate allowance'} per day.
                </li>
              </>
            )}
            <li className="text-muted">When an allowance runs out, BookVoice tells you and offers the browser voice. It never switches silently.</li>
          </ul>
        </section>

        <div className="mt-10">
          <Library onOpen={openFromLibrary} refreshKey={libraryKey} />
        </div>
      </main>

      <footer className="mt-12 flex items-center gap-2 text-xs text-muted">
        <BookOpen size={14} aria-hidden="true" /> Sample text: Project Gutenberg ebook #11 (public domain).
      </footer>
    </div>
  )
}
