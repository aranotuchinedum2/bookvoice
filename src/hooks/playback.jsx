// App-level playback state. The narrator lives here (not in the reader screen) so audio keeps playing
// while you browse the library, and the mini-player can control it from anywhere.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Narrator } from '../lib/audio/narrator.js'
import { speechSupported } from '../lib/audio/speechPlayer.js'
import { synthesizeKokoro } from '../lib/audio/kokoro.js'
import { withAudioCache } from '../lib/audio/audioCache.js'
import { validVoice, DEFAULT_VOICE } from '../lib/audio/voices.js'
import { getSettings, updateSettings } from '../lib/storage/settings.js'
import { getProgress, saveProgress, touchBook } from '../lib/storage/library.js'
import { firstReadableChapter } from '../lib/text/chapters.js'

const Ctx = createContext(null)
export const usePlayback = () => useContext(Ctx)

const SAVE_EVERY_MS = 2000

function validPos(book, pos) {
  if (!pos) return null
  const page = book.chapters[pos.c]?.pages[pos.p]
  return page ? { c: pos.c, p: pos.p, w: Math.max(0, pos.w || 0) } : null
}

export function PlaybackProvider({ children }) {
  const [book, setBook] = useState(null)
  const [pos, setPos] = useState({ c: 0, p: 0, w: 0 })
  const [status, setStatus] = useState('idle')
  const [buffer, setBuffer] = useState(null) // {readySeconds,targetSeconds,buffering} while banking audio
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [voice, setVoiceState] = useState(() => validVoice(getSettings().defaultVoice))
  const [voiceURI, setVoiceURI] = useState(null)
  const [rate, setRateState] = useState(1)
  const [sleepEndsAt, setSleepEndsAt] = useState(null)
  const [skippedFront, setSkippedFront] = useState(0)

  const bookRef = useRef(null)
  const offsetsRef = useRef([])
  const narratorRef = useRef(null)
  if (!narratorRef.current) {
    narratorRef.current = new Narrator({
      getBook: () => bookRef.current,
      audio: new Audio(),
      fetchAudio: withAudioCache(synthesizeKokoro),
      events: {
        onStatus: setStatus,
        onBuffer: setBuffer,
        onPosition: setPos,
        onEnded: () => setNotice('You reached the end of the book.'),
        onError: (err) =>
          setError({
            code: err.code || 'error',
            message: err.message || 'Narration failed.',
            canUseBrowser: narratorRef.current.engine === 'ai' && speechSupported(),
          }),
      },
    })
  }
  const narrator = narratorRef.current

  // ---------------------------------------------------------------- persistence (throttled, flushed on exit)
  const timer = useRef(0)
  const buildRecord = useCallback(() => {
    const b = bookRef.current
    if (!b) return null
    const p = narrator.pos
    const global = (offsetsRef.current[p.c] ?? 0) + p.p
    return {
      bookId: b.id,
      pos: { c: p.c, p: p.p, w: p.w },
      voice: narrator.settings.voice,
      voiceURI: narrator.settings.voiceURI,
      rate: narrator.settings.rate,
      pct: b.pageCount ? Math.min(1, global / b.pageCount) : 0,
      chapterTitle: b.chapters[p.c]?.title || '',
      updatedAt: Date.now(),
    }
  }, [narrator])
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = 0
    const rec = buildRecord()
    if (rec) saveProgress(rec)
  }, [buildRecord])

  useEffect(() => {
    if (!bookRef.current || timer.current) return
    timer.current = setTimeout(flush, SAVE_EVERY_MS)
  }, [pos, voice, voiceURI, rate, flush])
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush()
    // Back from a locked screen: if the OS paused audio while we were
    // away, sync the UI to paused (position already saved) instead of
    // showing a spinner/playing state over silence.
    const onShow = () => {
      if (document.visibilityState !== 'visible') return
      const n = narratorRef.current
      if (n.status === 'playing' && n.engine === 'ai' && n.ai.hasCurrent() && n.ai.audio.paused) {
        n.resumable = true
        n._setStatus('paused')
      }
    }
    document.addEventListener('visibilitychange', onHide)
    document.addEventListener('visibilitychange', onShow)
    window.addEventListener('pagehide', flush)
    window.addEventListener('pageshow', onShow)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      document.removeEventListener('visibilitychange', onShow)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('pageshow', onShow)
    }
  }, [flush])
  useEffect(() => {
    if (status === 'paused' || status === 'idle') flush()
  }, [status, flush])

  // ---------------------------------------------------------------- opening a book
  const openBook = useCallback(
    async (b) => {
      flush()
      narrator.stop()
      const saved = await getProgress(b.id)
      const start = validPos(b, saved?.pos) || { c: firstReadableChapter(b.chapters), p: 0, w: 0 }
      const prefs = getSettings()
      // Kokoro voices are free/on-device; old saved OpenAI ids map to the default.
      const v = validVoice(saved?.voice || prefs.defaultVoice || DEFAULT_VOICE)
      const note = null
      const uri = saved?.voiceURI || prefs.browserVoiceURI || null
      const r = saved?.rate || 1
      let acc = 0
      offsetsRef.current = b.chapters.map((c) => {
        const o = acc
        acc += c.pages.length
        return o
      })
      bookRef.current = b
      setBook(b)
      setError(null)
      setNotice(note)
      setSleepEndsAt(null)
      setVoiceState(v)
      setVoiceURI(uri)
      setRateState(r)
      setSkippedFront(!saved ? b.chapters.filter((c) => c.front).length : 0)
      narrator.configure({ voice: v, voiceURI: uri, rate: r, scope: b.format === 'sample' ? 'sample' : 'book' })
      narrator.setPosition(start)
      setPos(start)
      if (b.format !== 'sample') touchBook(b.id)
    },
    [narrator, flush],
  )

  const closeBook = useCallback(() => {
    narrator.stop()
    flush()
    bookRef.current = null
    setBook(null)
  }, [narrator, flush])

  // ---------------------------------------------------------------- transport
  const actions = useMemo(() => {
    const target = (c, p) => ({ c, p, w: 0 })
    const move = (delta) => {
      const b = bookRef.current
      if (!b) return null
      let { c, p } = narrator.pos
      p += delta
      while (p < 0 && c > 0) {
        c--
        p += b.chapters[c].pages.length
      }
      while (c < b.chapters.length && p >= b.chapters[c].pages.length) {
        p -= b.chapters[c].pages.length
        c++
      }
      if (c < 0 || c >= b.chapters.length || p < 0) return null
      return target(c, p)
    }
    return {
      play: () => {
        setError(null)
        narrator.play()
      },
      pause: () => narrator.pause(),
      toggle: () => {
        setError(null)
        narrator.toggle()
      },
      readFrom: (w) => {
        setError(null)
        narrator.seekTo({ c: narrator.pos.c, p: narrator.pos.p, w }, { autoplay: true })
      },
      jump: (p, opts) => {
        setError(null)
        narrator.seekTo(p, opts)
      },
      goPage: (d) => {
        const t = move(d)
        if (t) narrator.seekTo(t)
      },
      goChapter: (d) => {
        const b = bookRef.current
        const c = narrator.pos.c + d
        if (b && c >= 0 && c < b.chapters.length) narrator.seekTo(target(c, 0))
      },
      skip: (sec) => narrator.skipSeconds(sec),
      setVoice: (v) => {
        setError(null)
        setVoiceState(v)
        updateSettings({ defaultVoice: v })
        narrator.configure({ voice: v })
      },
      setBrowserVoice: (uri) => {
        setVoiceURI(uri)
        updateSettings({ browserVoiceURI: uri })
        narrator.configure({ voiceURI: uri })
      },
      setRate: (r) => {
        setRateState(r)
        narrator.configure({ rate: r })
      },
      setSleep: (minutes) => setSleepEndsAt(minutes ? Date.now() + minutes * 60000 : null),
      dismissError: () => setError(null),
      dismissNotice: () => setNotice(null),
      flashNotice: (message) => setNotice(message),
      dismissFrontNote: () => setSkippedFront(0),
      /** Explicit user choice after an AI failure: switch to the free browser voice and carry on. */
      useBrowserVoiceNow: () => {
        setError(null)
        setVoiceState('browser')
        narrator.configure({ voice: 'browser' })
        narrator.play()
      },
      retry: () => {
        setError(null)
        narrator.play()
      },
    }
  }, [narrator])

  // sleep timer
  useEffect(() => {
    if (!sleepEndsAt) return
    const t = setTimeout(() => {
      narrator.pause()
      setSleepEndsAt(null)
      setNotice('Sleep timer finished. Narration paused.')
    }, Math.max(0, sleepEndsAt - Date.now()))
    return () => clearTimeout(t)
  }, [sleepEndsAt, narrator])

  const value = useMemo(
    () => ({
      book,
      pos,
      status,
      buffer,
      error,
      notice,
      voice,
      voiceURI,
      rate,
      sleepEndsAt,
      skippedFront,
      chapter: book?.chapters[pos.c] || null,
      page: book?.chapters[pos.c]?.pages[pos.p] || null,
      globalPage: (offsetsRef.current[pos.c] ?? 0) + pos.p + 1,
      openBook,
      closeBook,
      narrator,
      ...actions,
    }),
    [book, pos, status, buffer, error, notice, voice, voiceURI, rate, sleepEndsAt, skippedFront, openBook, closeBook, narrator, actions],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
