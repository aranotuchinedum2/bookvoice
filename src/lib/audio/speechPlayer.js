// Free "browser voice" using the Web Speech API (speechSynthesis).
//
// Speed: applied ONLY as utterance.rate. A speaking utterance's rate can't change mid-sentence, so the
// narrator restarts the current chunk from the current word when the speed changes.
//
// Pausing: speechSynthesis.pause()/resume() is unreliable (notably on Android and some Chrome builds),
// so the narrator "pauses" by cancelling and later re-speaking from the current word.
//
// Word timing: real `boundary` events when the voice provides them (most desktop voices). Many mobile and
// network voices never fire them; after 1.5 s without one we switch to a TIME ESTIMATE (~15 characters per
// second at 1x, scaled by rate). The estimate is rough: expect it to drift by several words over a chunk.
import { wordAtChar, wordAtFraction } from '../text/chunker.js'

const CHARS_PER_SECOND = 15
const delay = (ms) => new Promise((r) => setTimeout(r, ms))

export function speechSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

export function pickDefaultVoice(voices) {
  const lang = (navigator.language || 'en-US').toLowerCase()
  const score = (v) =>
    (v.lang.toLowerCase() === lang ? 4 : v.lang.toLowerCase().startsWith(lang.split('-')[0]) ? 2 : 0) +
    (v.localService ? 1 : 0) +
    (v.default ? 1 : 0)
  return [...voices].sort((a, b) => score(b) - score(a))[0] || null
}

export class SpeechPlayer {
  constructor() {
    this.synth = window.speechSynthesis
    this.current = null
  }

  async play(chunk, { voiceURI, rate, isStale, handlers }) {
    this._clear()
    if (this.synth.speaking || this.synth.pending) {
      this.synth.cancel()
      await delay(60) // some engines drop a speak() issued right after cancel()
      if (isStale()) return
    }
    const u = new SpeechSynthesisUtterance(chunk.text)
    u.rate = rate
    const voice = voiceURI ? this.synth.getVoices().find((v) => v.voiceURI === voiceURI) : null
    if (voice) {
      u.voice = voice
      u.lang = voice.lang
    }
    const cur = { utter: u, chunk, lastWord: -1, gotBoundary: false, timer: 0, fallbackTimer: 0 }
    this.current = cur
    const emit = (idx) => {
      if (this.current !== cur || idx === cur.lastWord) return
      cur.lastWord = idx
      handlers.onWord(chunk.start + idx)
    }
    u.onstart = () => {
      if (this.current !== cur) return
      cur.startedAt = performance.now()
      handlers.onStart()
      cur.fallbackTimer = setTimeout(() => {
        if (this.current !== cur || cur.gotBoundary) return
        cur.timer = setInterval(() => {
          const seconds = (performance.now() - cur.startedAt) / 1000
          const expected = chunk.weight / CHARS_PER_SECOND / rate
          emit(wordAtFraction(chunk, Math.min(0.999, seconds / expected)))
        }, 120)
      }, 1500)
    }
    u.onboundary = (e) => {
      if (this.current !== cur || (e.name && e.name !== 'word')) return
      cur.gotBoundary = true
      clearInterval(cur.timer)
      emit(wordAtChar(chunk, e.charIndex))
    }
    u.onend = () => {
      if (this.current !== cur) return
      this._clear()
      handlers.onEnded()
    }
    u.onerror = (e) => {
      if (this.current !== cur) return
      if (e.error === 'canceled' || e.error === 'interrupted') return
      this._clear()
      handlers.onError(Object.assign(new Error(`The browser voice failed (${e.error || 'unknown error'}).`), { code: 'speech' }))
    }
    this.synth.speak(u)
  }

  _clear() {
    if (this.current) {
      clearInterval(this.current.timer)
      clearTimeout(this.current.fallbackTimer)
    }
    this.current = null
  }

  stop() {
    this._clear()
    this.synth.cancel()
  }
}
