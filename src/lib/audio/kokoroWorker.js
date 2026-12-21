// Kokoro generation worker. Running ONNX/WASM inference here (not on the
// main thread) is what keeps the page responsive while a book is narrated:
// on the main thread each chunk froze the UI for seconds, the spinner
// stopped turning, and mobile browsers discarded the "hung" page on lock.
import { KokoroTTS } from 'kokoro-js'
import { env } from '@huggingface/transformers'

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX'

// With cross-origin isolation (COOP/COEP headers in vercel.json) WASM can
// use multiple threads, which is the single biggest generation speedup.
try {
  if (self.crossOriginIsolated && env?.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.numThreads = Math.max(1, Math.min(4, self.navigator?.hardwareConcurrency || 1))
  }
} catch {
  /* single-thread fallback is fine */
}

let ttsPromise = null
function ensure() {
  ttsPromise ??= (async () => {
    const files = new Map()
    try {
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
            if (total > 0) self.postMessage({ type: 'progress', progress: Math.min(99, Math.round((loaded / total) * 100)) })
          }
        },
      })
      // Warm-up: first inference pays WASM compile + phonemizer load.
      // Pay it here, during preload, not on the user's first play press.
      try {
        await tts.generate('Hello.', { voice: 'af_heart' })
      } catch {
        /* a real generation will surface any real error plainly */
      }
      self.postMessage({ type: 'ready' })
      return tts
    } catch (e) {
      ttsPromise = null
      self.postMessage({ type: 'load-error', message: String(e?.message || e) })
      throw e
    }
  })()
  return ttsPromise
}

let chain = Promise.resolve()
self.onmessage = (ev) => {
  const msg = ev.data || {}
  if (msg.type === 'init') {
    ensure().catch(() => {})
    return
  }
  if (msg.type === 'generate') {
    const { id, text, voice } = msg
    chain = chain.then(async () => {
      try {
        const tts = await ensure()
        const audio = await tts.generate(text, { voice })
        const blob = audio.toBlob()
        const buffer = await blob.arrayBuffer()
        self.postMessage({ type: 'result', id, buffer }, [buffer])
      } catch (e) {
        self.postMessage({ type: 'error', id, message: String(e?.message || e) })
      }
    })
  }
}
