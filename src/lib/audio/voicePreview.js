// Voice previews: the same public-domain sentence in the selected voice.
// Kokoro previews are generated on the device and cached for the session.
import { useSyncExternalStore } from 'react'
import { PREVIEW_SENTENCE } from '../../../shared/constants.js'
import { synthesizeKokoro } from './kokoro.js'
import { speechSupported } from './speechPlayer.js'

let state = { loading: null, playing: null, error: null }
const listeners = new Set()
const set = (patch) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
export const usePreviewState = () =>
  useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => state,
  )

const urls = new Map()
let audio = null
let ctrl = null
let seq = 0

export function stopPreview() {
  seq++
  ctrl?.abort()
  ctrl = null
  if (audio) {
    audio.onended = null
    audio.pause()
  }
  if (speechSupported()) speechSynthesis.cancel()
  set({ loading: null, playing: null })
}

/** Play (or stop, if already playing) the preview for `id` (a Kokoro voice id or "browser"). Call from a click handler. */
export async function togglePreview(id, { browserVoiceURI = null } = {}) {
  if (state.loading === id || state.playing === id) return stopPreview()
  stopPreview()
  const token = ++seq
  set({ loading: id, error: null })
  const done = () => token === seq && set({ playing: null })
  try {
    if (id === 'browser') {
      if (!speechSupported()) throw new Error('This browser has no built-in speech voice.')
      const u = new SpeechSynthesisUtterance(PREVIEW_SENTENCE)
      const voice = browserVoiceURI && speechSynthesis.getVoices().find((v) => v.voiceURI === browserVoiceURI)
      if (voice) u.voice = voice
      u.onend = done
      u.onerror = done
      speechSynthesis.speak(u)
      return set({ loading: null, playing: id })
    }
    audio ??= new Audio()
    // iOS: touch the element inside the gesture so the later, async play() is allowed.
    audio.muted = true
    audio.play().catch(() => {})
    audio.pause()
    audio.muted = false
    let url = urls.get(id)
    if (!url) {
      ctrl = new AbortController()
      url = URL.createObjectURL(await synthesizeKokoro({ text: PREVIEW_SENTENCE, voice: id, signal: ctrl.signal }))
      urls.set(id, url)
    }
    if (token !== seq) return
    audio.src = url
    audio.onended = done
    await audio.play()
    if (token === seq) set({ loading: null, playing: id })
  } catch (e) {
    if (token !== seq || e?.name === 'AbortError') return
    set({ loading: null, playing: null, error: { id, message: e.message || 'Preview failed.' } })
  }
}
