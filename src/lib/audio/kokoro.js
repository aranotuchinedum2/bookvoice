// Kokoro-82M free AI voices, generated entirely on the device in a Web
// Worker (kokoro-js / Transformers.js ONNX, Apache-2.0). No server, no
// per-day limit, no book text leaves the browser.
//
// Why a worker: generation is slower than realtime on many devices
// (measured ~1.1-1.5x realtime for book chunks on a server CPU, worse
// single-threaded in a browser). On the main thread that froze the whole
// page — spinner stopped, taps did nothing, phones discarded the page.
// In a worker the UI stays alive and honest progress can be shown.
//
// Queue rules (every promise settles, no deadlock):
//  * one generation runs at a time; the rest wait in order
//  * aborting a queued chunk removes and rejects it immediately
//  * aborting the running chunk rejects immediately; its late result is
//    discarded when the worker finishes it (inference cannot be cancelled)
//  * a generation that exceeds the timeout kills and respawns the worker
//    and rejects with a plain-language error, never an infinite spinner
import { useSyncExternalStore } from 'react'

let state = { status: 'idle', progress: null, preloading: false } // idle | loading | ready | error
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

export const kokoroSupported = () => typeof WebAssembly !== 'undefined' && typeof Worker !== 'undefined'

const LOAD_TIMEOUT_MS = 240_000 // ~90 MB model on a slow connection
const GENERATE_TIMEOUT_MS = 150_000 // a book chunk on a slow phone
const abortError = () => new DOMException('Aborted', 'AbortError')
const loadError = (cause) =>
  Object.assign(
    new Error('The free AI voice could not load on this device. Check your connection and try again, or continue with the browser voice.'),
    { code: 'kokoro_load_failed', cause },
  )
const genError = (cause) =>
  Object.assign(new Error('The free AI voice could not read that passage on this device. You can continue with the browser voice.'), {
    code: 'kokoro_failed',
    cause,
  })
const timeoutError = () =>
  Object.assign(
    new Error('The free AI voice is taking too long on this device. You can continue with the browser voice, which starts instantly.'),
    { code: 'kokoro_timeout' },
  )

let worker = null
let workerReady = null // promise settling on ready/load-error/timeout
let nextId = 1
const queue = [] // waiting jobs
let running = null // dispatched job

function spawnWorker() {
  worker = new Worker(new URL('./kokoroWorker.js', import.meta.url), { type: 'module' })
  let settle
  workerReady = new Promise((resolve, reject) => (settle = { resolve, reject }))
  workerReady.catch(() => {}) // surfaced through jobs / preload, not unhandled
  const loadTimer = setTimeout(() => {
    if (state.status === 'loading') {
      killWorker()
      set({ status: 'error', progress: null, preloading: false })
      settle.reject(loadError(new Error('model load timed out')))
    }
  }, LOAD_TIMEOUT_MS)
  worker.onmessage = (ev) => {
    const msg = ev.data || {}
    if (msg.type === 'progress') set({ progress: msg.progress })
    else if (msg.type === 'ready') {
      clearTimeout(loadTimer)
      set({ status: 'ready', progress: 100, preloading: false })
      settle.resolve()
    } else if (msg.type === 'load-error') {
      clearTimeout(loadTimer)
      set({ status: 'error', progress: null, preloading: false })
      settle.reject(loadError(new Error(msg.message)))
      failAll(loadError(new Error(msg.message)))
      killWorker() // next attempt respawns cleanly (e.g. connection came back)
    } else if (msg.type === 'result' || msg.type === 'error') {
      const job = running
      if (!job || job.id !== msg.id) return
      running = null
      clearTimeout(job.timer)
      if (!job.cancelled) {
        if (msg.type === 'result') job.resolve(new Blob([msg.buffer], { type: 'audio/wav' }))
        else job.reject(genError(new Error(msg.message)))
      }
      pump()
    }
  }
  worker.onerror = (e) => {
    clearTimeout(loadTimer)
    set({ status: 'error', progress: null, preloading: false })
    settle.reject(loadError(e))
    failAll(genError(e))
    killWorker()
  }
  set({ status: 'loading', progress: 0 })
  worker.postMessage({ type: 'init' })
  return worker
}

function killWorker() {
  try {
    worker?.terminate()
  } catch {
    /* already gone */
  }
  worker = null
  workerReady = null
  running = null
}

function failAll(err) {
  for (const job of queue.splice(0)) if (!job.cancelled) job.reject(err)
  if (running && !running.cancelled) {
    clearTimeout(running.timer)
    running.reject(err)
  }
  running = null
}

function pump() {
  if (running || !queue.length) return
  const job = queue.shift()
  if (job.cancelled) return pump()
  running = job
  job.timer = setTimeout(() => {
    // Worker is wedged (or the device is far too slow): kill it so the
    // next attempt starts clean, and settle everything waiting.
    const err = timeoutError()
    killWorker()
    set({ status: 'idle', progress: null, preloading: false })
    if (!job.cancelled) job.reject(err)
    failAll(err)
  }, GENERATE_TIMEOUT_MS)
  worker.postMessage({ type: 'generate', id: job.id, text: job.text, voice: job.voice })
}

function ensureWorker() {
  if (!kokoroSupported()) {
    throw Object.assign(new Error('This browser cannot run the free AI voice. The browser voice still works.'), { code: 'unsupported' })
  }
  if (!worker) spawnWorker()
  return workerReady
}

/**
 * Warm the model in the background after page load (CJ asked for voices
 * ready before play). Never blocks first paint or upload; skipped on
 * Save-Data / very slow connections, where it loads on first play instead.
 * Returns true if preload started.
 */
export function preloadKokoro() {
  if (!kokoroSupported() || worker) return false
  const conn = typeof navigator !== 'undefined' ? navigator.connection : null
  if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType || '')) return false
  set({ preloading: true })
  try {
    ensureWorker()
  } catch {
    set({ preloading: false })
    return false
  }
  return true
}

/**
 * Same shape the narrator's AiPlayer expects from fetchAudio:
 * ({text, voice, signal}) -> Promise<Blob of WAV audio>.
 */
export function synthesizeKokoro({ text, voice, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    let ready
    try {
      ready = ensureWorker()
    } catch (e) {
      return reject(e)
    }
    const job = { id: nextId++, text, voice, resolve, reject, cancelled: false, timer: 0 }
    const onAbort = () => {
      job.cancelled = true
      const i = queue.indexOf(job)
      if (i >= 0) queue.splice(i, 1)
      reject(abortError()) // settles now even if the worker is still busy
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    const settle = (fn) => (v) => {
      signal?.removeEventListener('abort', onAbort)
      fn(v)
    }
    job.resolve = settle(resolve)
    job.reject = settle(reject)
    // Wait for the model, then join the generation queue. If loading
    // fails, this job rejects with the load error instead of hanging.
    ready.then(
      () => {
        if (job.cancelled) return
        queue.push(job)
        pump()
      },
      (err) => {
        if (!job.cancelled) job.reject(err)
      },
    )
  })
}

// Test hook: reset module state between unit tests with a fake Worker.
export function __resetKokoroForTests() {
  killWorker()
  queue.length = 0
  nextId = 1
  state = { status: 'idle', progress: null, preloading: false }
}
