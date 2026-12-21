// Plays OpenAI TTS audio through ONE persistent <audio> element (needed for MediaSession / lockscreen
// controls and for iOS, which only lets an element that was started by a user gesture keep playing).
//
// Speed: applied ONLY through audio.playbackRate (pitch preserved). The audio we fetch is always 1x,
// so changing speed never refetches anything and is audible instantly.
//
// Seamlessness: the next chunks are fetched while the current one plays. Moving to the next chunk is a
// src swap on the same element, which can leave a gap of a few tens of milliseconds on some browsers.
// We accept that to keep lockscreen controls and background playback reliable (Web Audio scheduling
// would be gapless but is throttled/suspended in background tabs on iOS).
//
// Stale audio: a fetch can be aborted (AbortController) and, independently, every play() carries an
// `isStale()` check that is re-evaluated after each await, so a late response can never start playing.
import { wordAtFraction } from '../text/chunker.js'

const MAX_CACHED = 14 // deep enough to hold the buffer-ahead window

function makeSilentWavUrl() {
  const samples = 800
  const buf = new ArrayBuffer(44 + samples * 2)
  const v = new DataView(buf)
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  w(0, 'RIFF')
  v.setUint32(4, 36 + samples * 2, true)
  w(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, 8000, true)
  v.setUint32(28, 16000, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  w(36, 'data')
  v.setUint32(40, samples * 2, true)
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))
}

export class AiPlayer {
  constructor(audio, fetchAudio) {
    this.audio = audio
    this.fetchAudio = fetchAudio
    this.cache = new Map() // key -> { ctrl, promise, url, duration, done }
    this.rate = 1
    this.current = null
    this.unlocked = false
    this.raf = 0
    this.onExternalPause = null
    this._genRatio = null // EMA of generation seconds per audio second (>1 = slower than realtime)
    audio.preload = 'auto'
    audio.preservesPitch = true
    audio.addEventListener('pause', () => {
      // Fired for lockscreen/headset/phone-call pauses too. Our own stop() clears `current` first.
      if (this.current && !audio.ended) this.onExternalPause?.()
    })
    audio.addEventListener('timeupdate', () => this._tick()) // keeps position updating when rAF is throttled (background)
  }

  static key(chunk, voice) {
    return `${voice}\u0000${chunk.text}`
  }

  /** Call synchronously inside a click/tap handler so iOS lets us play later without a gesture. */
  unlock() {
    if (this.unlocked) return
    this.unlocked = true
    this.silent ??= makeSilentWavUrl()
    this.audio.src = this.silent
    this.audio.play()?.catch(() => {
      this.unlocked = false
    })
  }

  setRate(rate) {
    this.rate = rate
    this.audio.defaultPlaybackRate = rate
    this.audio.playbackRate = rate
  }

  _entry(chunk, voice, scope) {
    const key = AiPlayer.key(chunk, voice)
    const existing = this.cache.get(key)
    if (existing) return existing
    const ctrl = new AbortController()
    const entry = { key, ctrl, url: null, duration: null, done: false, startedAt: Date.now() }
    entry.promise = this.fetchAudio({ text: chunk.text, voice, scope, signal: ctrl.signal }).then(
      (blob) => {
        entry.url = URL.createObjectURL(blob)
        entry.done = true
        // Learn how fast this device generates (cache hits are tagged and
        // skipped). ~16 chars of narration per audio second.
        const elapsed = (Date.now() - entry.startedAt) / 1000
        if (!blob.fromCache) {
          const ratio = elapsed / Math.max(1, chunk.text.length / 16)
          this._genRatio = this._genRatio == null ? ratio : this._genRatio * 0.6 + ratio * 0.4
        }
        return entry.url
      },
      (err) => {
        this.cache.delete(key) // failed/aborted entries are never reused
        throw err
      },
    )
    entry.promise.catch(() => {}) // prefetch failures surface later, when (and if) the chunk is actually played
    this.cache.set(key, entry)
    return entry
  }

  prefetch(chunk, voice, scope) {
    this._entry(chunk, voice, scope)
    this._trim()
  }

  isReady(chunk, voice) {
    return !!this.cache.get(AiPlayer.key(chunk, voice))?.done
  }

  durationOf(chunk, voice) {
    return this.cache.get(AiPlayer.key(chunk, voice))?.duration ?? null
  }

  /** Generation seconds per audio second on this device, or null if unmeasured. */
  genRatio() {
    return this._genRatio
  }

  /** Settles when this chunk's generation settles (never rejects). */
  whenSettled(chunk, voice) {
    const e = this.cache.get(AiPlayer.key(chunk, voice))
    return e ? e.promise.catch(() => {}) : Promise.resolve()
  }

  peekState(chunk, voice) {
    const e = this.cache.get(AiPlayer.key(chunk, voice))
    if (!e) return 'missing'
    return e.done ? 'ready' : 'pending'
  }

  /** Seconds of ready audio from `from` through the plan (estimated until metadata loads). */
  bufferedSeconds(plan, from, voice) {
    let sec = 0
    for (let i = from; i < plan.length; i++) {
      const e = this.cache.get(AiPlayer.key(plan[i], voice))
      if (!e?.done) break // buffer is only as good as its first gap
      sec += e.duration && isFinite(e.duration) ? e.duration : plan[i].text.length / 16
    }
    return sec
  }

  _trim() {
    const keep = this.current?.entry
    for (const [key, e] of this.cache) {
      if (this.cache.size <= MAX_CACHED) break
      if (e === keep || !e.done) continue
      URL.revokeObjectURL(e.url)
      this.cache.delete(key)
    }
  }

  /** Abort in-flight fetches (used on jump / voice change). Finished audio is kept: it is content-addressed. */
  cancelPending() {
    for (const [key, e] of this.cache) {
      if (!e.done) {
        e.ctrl.abort()
        this.cache.delete(key)
      }
    }
  }

  clearCache() {
    for (const e of this.cache.values()) {
      e.ctrl.abort()
      if (e.url) URL.revokeObjectURL(e.url)
    }
    this.cache.clear()
  }

  hasCurrent() {
    return !!this.current
  }

  async play(chunk, { voice, scope, offset = 0, rate, isStale, handlers }) {
    cancelAnimationFrame(this.raf)
    this.current = null
    const entry = this._entry(chunk, voice, scope)
    let url
    try {
      url = await entry.promise
    } catch (err) {
      if (isStale()) return
      throw err
    }
    if (isStale()) return
    handlers.onReady?.()

    const a = this.audio
    this.current = { chunk, entry, handlers, lastWord: -1 }
    a.onloadedmetadata = () => {
      entry.duration = a.duration
      if (offset > 0 && isFinite(a.duration)) a.currentTime = Math.min(offset, Math.max(0, a.duration - 0.1))
    }
    a.onended = () => {
      if (!isStale()) handlers.onEnded()
    }
    a.onerror = () => {
      if (!isStale()) handlers.onError(Object.assign(new Error('The audio could not be played.'), { code: 'decode' }))
    }
    this.setRate(rate) // before src: assigning src resets playbackRate to defaultPlaybackRate
    a.src = url
    this.setRate(rate)
    try {
      await a.play()
    } catch (e) {
      if (isStale() || e?.name === 'AbortError') return
      if (e?.name === 'NotAllowedError') {
        throw Object.assign(new Error('Your browser blocked audio from starting. Press play to continue.'), { code: 'blocked' })
      }
      throw e
    }
    if (isStale()) return
    handlers.onStart()
    this._loop()
    this._trim()
  }

  /** Estimated word position from elapsed time. See the accuracy note in text/chunker.js. */
  _tick() {
    const cur = this.current
    if (!cur) return
    const a = this.audio
    if (!isFinite(a.duration) || a.duration <= 0) return
    const idx = wordAtFraction(cur.chunk, Math.min(1, a.currentTime / a.duration))
    if (idx !== cur.lastWord) {
      cur.lastWord = idx
      cur.handlers.onWord(cur.chunk.start + idx)
    }
  }

  _loop() {
    cancelAnimationFrame(this.raf)
    const step = () => {
      this._tick()
      if (this.current) this.raf = requestAnimationFrame(step)
    }
    this.raf = requestAnimationFrame(step)
  }

  pause() {
    this.audio.pause()
  }

  resume() {
    this._loop()
    return this.audio.play()
  }

  info() {
    return { time: this.audio.currentTime, duration: this.audio.duration }
  }

  setTime(t) {
    this.audio.currentTime = Math.max(0, t)
    this._tick()
  }

  stop() {
    cancelAnimationFrame(this.raf)
    this.current = null
    const a = this.audio
    a.onended = a.onerror = a.onloadedmetadata = null
    a.pause()
    a.removeAttribute('src')
    a.load()
    this.cancelPending()
  }
}
