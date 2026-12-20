// Kokoro-82M free AI voices, generated entirely on the device
// (kokoro-js / Transformers.js ONNX, Apache-2.0). No server, no per-day
// limit, no book text leaves the browser.
//
// The model (~90 MB quantized) is lazy-loaded on first use only — never on
// page load — and cached by the browser afterwards. Generation is
// serialized through a queue: the narrator prefetches ahead, and queued
// chunks that get aborted (jump / voice change) are skipped, so stale
// work never blocks the chunk the reader is waiting for.
import { useSyncExternalStore } from 'react'

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX'

let state = { status: 'idle', progress: null } // idle | loading | ready | error
const listeners = new Set()
const set = (patch) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
export const useKokoroState = () =>
  useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => state,
  )
export const getKokoroState = () => state

export const kokoroSupported = () => typeof WebAssembly !== 'undefined'

let ttsPromise = null
function ensureKokoro() {
  if (!kokoroSupported()) {
    return Promise.reject(
      Object.assign(new Error('This browser cannot run the free AI voice. The browser voice still works.'), { code: 'unsupported' }),
    )
  }
  ttsPromise ??= (async () => {
    set({ status: 'loading', progress: 0 })
    const files = new Map() // file -> {loaded, total} for an honest aggregate %
    try {
      const { KokoroTTS } = await import('kokoro-js')
      const tts = await KokoroTTS.from_pretrained(MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (p) => {
          if (p?.status === 'progress' && p.file && p.total) {
            files.set(p.file, { loaded: p.loaded || 0, total: p.total })
            let loaded = 0
            let total = 0
            for (const f of files.values()) {
              loaded += f.loaded
              total += f.total
            }
            if (total > 0) set({ progress: Math.min(99, Math.round((loaded / total) * 100)) })
          }
        },
      })
      set({ status: 'ready', progress: 100 })
      return tts
    } catch (e) {
      ttsPromise = null // allow a retry (e.g. connection came back)
      set({ status: 'error', progress: null })
      throw Object.assign(
        new Error('The free AI voice could not load on this device. Check your connection and try again, or continue with the browser voice.'),
        { code: 'kokoro_load_failed', cause: e },
      )
    }
  })()
  return ttsPromise
}

let queue = Promise.resolve()
const abortError = () => new DOMException('Aborted', 'AbortError')

/**
 * Same shape the narrator's AiPlayer expects from fetchAudio:
 * ({text, voice, signal}) -> Promise<Blob of WAV audio>.
 */
export function synthesizeKokoro({ text, voice, signal }) {
  const run = async () => {
    if (signal?.aborted) throw abortError()
    const tts = await ensureKokoro()
    if (signal?.aborted) throw abortError()
    try {
      const audio = await tts.generate(text, { voice })
      if (signal?.aborted) throw abortError()
      return audio.toBlob()
    } catch (e) {
      if (e?.name === 'AbortError' || e?.code) throw e
      throw Object.assign(
        new Error('The free AI voice could not read that passage on this device. You can continue with the browser voice.'),
        { code: 'kokoro_failed', cause: e },
      )
    }
  }
  const result = queue.then(run, run)
  queue = result.catch(() => {})
  return result
}
