// Browser-side client for /api/tts and /api/summary.
// NOTE: we deliberately send NO speed. Speed is applied once, via audio.playbackRate, so changing it
// is instant and never double-applied (v1 applied it twice in some paths).
import { applyQuotaHeaders, markCapReached } from './serverStatus.js'

export class TtsError extends Error {
  constructor(code, message, { status = 0, retryable = false, scope } = {}) {
    super(message)
    this.name = 'TtsError'
    this.code = code
    this.status = status
    this.retryable = retryable
    this.scope = scope
  }
}

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })

async function postJson(url, body, signal) {
  let res
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  } catch (e) {
    if (e?.name === 'AbortError') throw e
    throw new TtsError('network', 'Could not reach the narration server. Check your connection.', { retryable: true })
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    const err = data?.error
    if (err?.code === 'daily_cap' && err.scope) markCapReached(err.scope)
    throw new TtsError(err?.code || `http_${res.status}`, err?.message || `The server returned an error (${res.status}).`, {
      status: res.status,
      retryable: res.status >= 500 && res.status !== 503,
      scope: err?.scope,
    })
  }
  return res
}

/** Fetches narration audio. Retries once on network/5xx errors; never retries quota errors. */
export async function fetchSpeech({ text, voice, scope, signal }) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await postJson('/api/tts', { text, voice, scope }, signal)
      applyQuotaHeaders(res.headers)
      const blob = await res.blob()
      if (!blob.size) throw new TtsError('empty_audio', 'The server returned empty audio.', { retryable: true })
      return blob
    } catch (e) {
      if (e?.name === 'AbortError' || !(e instanceof TtsError) || !e.retryable || attempt >= 1) throw e
      await sleep(700, signal)
    }
  }
}

export async function fetchSummary({ text, chapterTitle, bookTitle }) {
  const res = await postJson('/api/summary', { text, chapterTitle, bookTitle })
  const data = await res.json()
  return String(data.summary || '')
}
