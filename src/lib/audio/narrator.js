// The narrator turns a book position into a stream of spoken chunks, whichever engine is selected.
//
// Core ideas
//  * plan:    a lazily extended list of chunks, built page after page from the current position.
//  * session: an integer bumped on every jump / voice change / stop. Every async continuation captures
//             the session it started in and bails out if it no longer matches, so stale fetches, stale
//             `ended` events and stale audio can never act on the current state.
//  * engines: AiPlayer (Kokoro on-device audio) or SpeechPlayer (browser voice). Same chunk plan, different limits.
//  * speed:   forwarded to exactly one place per engine (see aiPlayer.js / speechPlayer.js).
import { tokenizePage } from '../text/tokenize.js'
import { chunkPage, KOKORO_CHUNK, SPEECH_CHUNK } from '../text/chunker.js'
import { AiPlayer } from './aiPlayer.js'
import { SpeechPlayer, speechSupported } from './speechPlayer.js'

const PREFETCH_AHEAD = 6 // keep the generation queue busy well ahead of playback
const BUFFER_TARGET_SEC = 40 // audio seconds to bank before starting on a slow device
const BUFFER_MAX_EXTRA_WAIT_MS = 25_000 // after the first chunk, never make the user wait longer than this
const FAST_RATIO = 1.15 // generation at/below this multiple of realtime keeps up: start at once

/** Pure buffer decision, exported for tests. */
export function shouldStartNow({ readySeconds, targetSeconds, genRatio, extraWaitMs, firstReady, planExhausted }) {
  if (!firstReady) return false
  if (planExhausted) return true
  if (genRatio != null && genRatio <= FAST_RATIO) return true
  if (readySeconds >= targetSeconds) return true
  return extraWaitMs >= BUFFER_MAX_EXTRA_WAIT_MS
}
export const bufferTargetSeconds = (rate) => Math.min(90, BUFFER_TARGET_SEC * Math.max(1, rate || 1))
const WORDS_PER_SECOND = 2.6 // only used to approximate ±10 s when there is no audio to seek in

export class Narrator {
  /**
   * @param {{getBook:()=>object|null, audio:HTMLAudioElement, fetchAudio:Function,
   *          events:{onStatus:Function,onPosition:Function,onError:Function,onEnded:Function}}} opts
   */
  constructor({ getBook, audio, fetchAudio, events }) {
    this.getBook = getBook
    this.events = events
    this.ai = new AiPlayer(audio, fetchAudio)
    this.speech = speechSupported() ? new SpeechPlayer() : null
    this.ai.onExternalPause = () => {
      if (this.status === 'playing') {
        this.resumable = true
        this._setStatus('paused')
      }
    }
    this.settings = { voice: 'af_heart', voiceURI: null, rate: 1, scope: 'book' }
    this.session = 0
    this.status = 'idle' // idle | loading | playing | paused | error
    this.pos = { c: 0, p: 0, w: 0 }
    this.plan = []
    this.idx = 0
    this.cursor = null
    this.planEnd = false
    this.resumable = false
    this.models = new Map()
  }

  get engine() {
    return this.settings.voice === 'browser' ? 'browser' : 'ai'
  }
  get player() {
    return this.engine === 'ai' ? this.ai : this.speech
  }
  _active() {
    return this.status === 'playing' || this.status === 'loading'
  }

  // ------------------------------------------------------------ configuration

  configure(patch) {
    const prev = { ...this.settings }
    Object.assign(this.settings, patch)
    const s = this.settings
    if (patch.rate !== undefined) {
      this.ai.setRate(s.rate)
      // A browser-voice utterance cannot change rate mid-flight: re-speak from the current word.
      if (this.engine === 'browser' && this._active() && prev.rate !== s.rate) return this._start(this.pos)
    }
    const voiceChanged = prev.voice !== s.voice || prev.voiceURI !== s.voiceURI || prev.scope !== s.scope
    if (voiceChanged) {
      if (this._active()) this._start(this.pos)
      else this._invalidate()
    }
  }

  /** Sets the position without playing (e.g. when opening a book). */
  setPosition(pos) {
    this._invalidate()
    this.pos = { ...pos }
    this.models.clear()
    this.status = 'idle'
    this.events.onStatus('idle')
  }

  _invalidate() {
    this.session++
    this._stopPlayers()
    this.resumable = false
  }

  _stopPlayers() {
    this.ai.stop()
    this.speech?.stop()
  }

  _setStatus(status) {
    if (this.status === status) return
    this.status = status
    this.events.onStatus(status)
  }

  _emitPos(pos) {
    this.pos = { ...pos }
    this.events.onPosition(this.pos)
  }

  // ------------------------------------------------------------ transport

  /** Must be called directly from a user gesture handler (needed to unlock audio on iOS). */
  play() {
    if (this.engine === 'ai') this.ai.unlock()
    if (this.status === 'paused' && this.resumable && this.engine === 'ai' && this.ai.hasCurrent()) {
      this._setStatus('playing')
      this.ai.resume().catch((err) => this._fail(err))
      return
    }
    this._start(this.pos)
  }

  pause() {
    if (!this._active()) return
    if (this.engine === 'ai' && this.status === 'playing' && this.ai.hasCurrent()) {
      this.resumable = true
      this._setStatus('paused')
      this.ai.pause()
    } else {
      this._invalidate() // loading, or browser voice: stop now, restart from the current word on resume
      this._setStatus('paused')
    }
  }

  toggle() {
    if (this._active()) this.pause()
    else this.play()
  }

  stop() {
    this._invalidate()
    this._setStatus('idle')
  }

  /** Jump to a position. With autoplay (click-to-read) it always starts speaking from exactly that word. */
  seekTo(pos, { autoplay = false } = {}) {
    this._emitPos(pos)
    if (autoplay) {
      if (this.engine === 'ai') this.ai.unlock()
      this._start(pos)
    } else if (this._active()) {
      this._start(pos)
    } else {
      this._invalidate()
      if (this.status === 'error') this._setStatus('paused')
    }
  }

  /** ±seconds. Seeks inside the audio when it is loaded; otherwise approximates by word count. */
  skipSeconds(sec) {
    const canSeek = this.engine === 'ai' && this.ai.hasCurrent() && (this.status === 'playing' || (this.status === 'paused' && this.resumable))
    if (canSeek) {
      const { time, duration } = this.ai.info()
      if (isFinite(duration)) {
        const t = time + sec
        if (t >= 0 && t < duration - 0.05) return this.ai.setTime(t)
        if (this.status === 'playing') {
          if (t < 0) {
            const prev = this.plan[this.idx - 1]
            const pd = prev && this.ai.durationOf(prev, this.settings.voice)
            if (pd) return this._playIndex(this.idx - 1, this.session, Math.max(0, pd + t))
            return this.ai.setTime(0)
          }
          return this._playIndex(this.idx + 1, this.session, t - duration)
        }
      }
    }
    // Browser voice (no seekable audio) or nothing loaded: approximate with words.
    return this._skipWords(Math.round(sec * WORDS_PER_SECOND * this.settings.rate))
  }

  _skipWords(n) {
    this.seekTo(this._movePos(this.pos, n), { autoplay: this._active() })
  }

  // ------------------------------------------------------------ planning

  _model(c, p, text) {
    const key = `${c}|${p}`
    let m = this.models.get(key)
    if (!m) {
      m = tokenizePage(text)
      this.models.set(key, m)
      if (this.models.size > 30) this.models.delete(this.models.keys().next().value)
    }
    return m
  }

  _pageLen(c, p) {
    const page = this.getBook()?.chapters[c]?.pages[p]
    return page ? this._model(c, p, page.text).words.length : 0
  }

  _movePos(pos, n) {
    const book = this.getBook()
    let { c, p, w } = pos
    w += n
    for (let guard = 0; guard < 100000; guard++) {
      const len = this._pageLen(c, p)
      if (w < 0) {
        if (p > 0) p--
        else if (c > 0) {
          c--
          p = book.chapters[c].pages.length - 1
        } else return { c: 0, p: 0, w: 0 }
        w += this._pageLen(c, p)
      } else if (w >= len) {
        w -= len
        if (p + 1 < book.chapters[c].pages.length) p++
        else if (c + 1 < book.chapters.length) {
          c++
          p = 0
        } else return { c, p, w: Math.max(0, len - 1) }
      } else return { c, p, w }
    }
    return pos
  }

  _extendPlan(minLen) {
    const book = this.getBook()
    const limits = this.engine === 'ai' ? KOKORO_CHUNK : SPEECH_CHUNK
    while (this.plan.length < minLen && !this.planEnd) {
      const cur = this.cursor
      const chapter = book?.chapters[cur.c]
      const page = chapter?.pages[cur.p]
      if (!page) {
        this.planEnd = true
        break
      }
      const first = this.plan.length === 0
      const chunks = chunkPage(this._model(cur.c, cur.p, page.text), {
        startWord: cur.w,
        maxChars: limits.rest,
        firstMaxChars: first ? limits.first : limits.rest,
      })
      for (const ch of chunks) this.plan.push({ ...ch, c: cur.c, p: cur.p })
      if (cur.p + 1 < chapter.pages.length) this.cursor = { c: cur.c, p: cur.p + 1, w: 0 }
      else if (cur.c + 1 < book.chapters.length) this.cursor = { c: cur.c + 1, p: 0, w: 0 }
      else this.planEnd = true
    }
  }

  // ------------------------------------------------------------ playback loop

  _start(pos) {
    const s = ++this.session
    this._stopPlayers()
    this.resumable = false
    this.pos = { ...pos }
    this.plan = []
    this.idx = 0
    this.planEnd = false
    this.cursor = { ...pos }
    if (!this.player) {
      return this._fail(Object.assign(new Error('This browser has no built-in speech voice.'), { code: 'unsupported' }))
    }
    this._setStatus('loading')
    if (this.engine === 'ai') this._bufferThenPlay(s)
    else this._playIndex(0, s)
  }

  /**
   * Buffer-ahead: on a device that generates slower than realtime, bank
   * ~40s of audio before starting so playback doesn't stop-start every
   * chunk. Fast devices (measured ratio <= 1.15) and cached books start
   * as soon as the first chunk is ready. Extra wait is capped.
   */
  async _bufferThenPlay(s) {
    const { voice, scope, rate } = this.settings
    this._extendPlan(1 + PREFETCH_AHEAD)
    for (let k = 0; k <= PREFETCH_AHEAD; k++) {
      const ch = this.plan[k]
      if (ch) this.ai.prefetch(ch, voice, scope)
    }
    const target = bufferTargetSeconds(rate)
    let firstReadyAt = null
    let sawPending = false
    for (;;) {
      if (s !== this.session) return
      const first = this.plan[0]
      if (!first) return this._finish(s)
      const state = this.ai.peekState(first, voice)
      if (state === 'missing' && sawPending) break // generation failed: let _playIndex surface the error
      if (state === 'pending') sawPending = true
      const firstReady = state === 'ready'
      if (firstReady && firstReadyAt === null) firstReadyAt = Date.now()
      const readySeconds = this.ai.bufferedSeconds(this.plan, 0, voice)
      const planExhausted = this.planEnd && readySeconds > 0 && this.plan.every((ch) => this.ai.isReady(ch, voice))
      this.events.onBuffer?.({ readySeconds: Math.round(readySeconds), targetSeconds: target, buffering: true })
      if (
        shouldStartNow({
          readySeconds,
          targetSeconds: target,
          genRatio: this.ai.genRatio(),
          extraWaitMs: firstReadyAt ? Date.now() - firstReadyAt : 0,
          firstReady,
          planExhausted,
        })
      )
        break
      // Wake as soon as any buffered chunk settles, not on a slow poll.
      await Promise.race([
        ...this.plan.slice(0, PREFETCH_AHEAD + 1).map((ch) => this.ai.whenSettled(ch, voice)),
        new Promise((r) => setTimeout(r, 500)),
      ])
    }
    if (s !== this.session) return
    this.events.onBuffer?.({ readySeconds: Math.round(this.ai.bufferedSeconds(this.plan, 0, voice)), targetSeconds: target, buffering: false })
    this._playIndex(0, s)
  }

  async _playIndex(i, s, offset = 0) {
    if (s !== this.session) return
    this._extendPlan(i + 1 + PREFETCH_AHEAD)
    const chunk = this.plan[i]
    if (!chunk) return this._finish(s)
    this.idx = i
    this._emitPos({ c: chunk.c, p: chunk.p, w: chunk.start })
    const { voice, voiceURI, scope, rate } = this.settings
    if (this.engine === 'ai' && !this.ai.isReady(chunk, voice)) this._setStatus('loading')
    const handlers = {
      onReady: () => s === this.session && this._prefetch(i),
      onStart: () => s === this.session && this._setStatus('playing'),
      onWord: (w) => {
        if (s !== this.session) return
        this._emitPos({ c: chunk.c, p: chunk.p, w })
        this._prefetch(i) // keep the queue topped up as playback advances
      },
      onEnded: () => s === this.session && this._playIndex(i + 1, s),
      onError: (err) => s === this.session && this._fail(err),
    }
    try {
      await this.player.play(chunk, { voice, voiceURI, scope, rate, offset, isStale: () => s !== this.session, handlers })
    } catch (err) {
      if (s === this.session) this._fail(err)
    }
  }

  _prefetch(i) {
    if (this.engine !== 'ai') return
    this._extendPlan(i + 1 + PREFETCH_AHEAD)
    for (let k = 1; k <= PREFETCH_AHEAD; k++) {
      const next = this.plan[i + k]
      if (next) this.ai.prefetch(next, this.settings.voice, this.settings.scope)
    }
  }

  _finish(s) {
    if (s !== this.session) return
    this._invalidate()
    this._setStatus('idle')
    this.events.onEnded()
  }

  _fail(err) {
    this._invalidate()
    this._setStatus('error')
    this.events.onError(err)
  }

  destroy() {
    this._invalidate()
    this.ai.clearCache()
  }
}
