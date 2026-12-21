// Persistent cache of generated Kokoro audio (IndexedDB). Generation is
// the slow part of BookVoice; once a chunk has been generated, replaying
// it — same book, same voice, any later visit — should be instant and
// gap-free. Keyed by voice + SHA-256 of the chunk text, so it is safe
// across books and positions. Speed is playbackRate, never baked in.
import { dbGet, dbPut, dbGetAll, dbDelete } from '../storage/db.js'

const STORE = 'audioCache'
export const MAX_AUDIO_ENTRIES = 400 // ~400 chunks ≈ 2.5 hours of narration

export async function audioCacheKey(voice, text) {
  const data = new TextEncoder().encode(`${voice}\u0000${text}`)
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data)
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  }
  // Non-secure-context fallback: FNV-1a (collision risk negligible here,
  // and a wrong hit would only ever be another chunk of the same voice).
  let h = 0x811c9dc5
  for (const b of data) {
    h ^= b
    h = Math.imul(h, 0x01000193)
  }
  return `fnv${(h >>> 0).toString(16)}-${text.length}`
}

/** Keys to evict so only the newest `max` entries remain. Pure, for tests. */
export function evictionKeys(entries, max = MAX_AUDIO_ENTRIES) {
  if (entries.length <= max) return []
  return [...entries]
    .sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0))
    .slice(0, entries.length - max)
    .map((e) => e.key)
}

let putsSincePrune = 0
async function prune() {
  try {
    const all = await dbGetAll(STORE)
    for (const key of evictionKeys(all)) await dbDelete(STORE, key)
  } catch {
    /* cache is best-effort */
  }
}

export async function getCachedAudio(voice, text) {
  try {
    const rec = await dbGet(STORE, await audioCacheKey(voice, text))
    return rec?.blob instanceof Blob ? rec.blob : null
  } catch {
    return null
  }
}

export async function putCachedAudio(voice, text, blob) {
  try {
    await dbPut(STORE, { key: await audioCacheKey(voice, text), blob, bytes: blob.size, updatedAt: Date.now() })
    if (++putsSincePrune >= 25) {
      putsSincePrune = 0
      prune()
    }
  } catch {
    /* quota / private mode: narration still works, just uncached */
  }
}

/**
 * fetchAudio wrapper: cache first, generate on miss, store for next time.
 * Aborted generations are never cached.
 */
export function withAudioCache(synthesize) {
  return async ({ text, voice, signal, scope }) => {
    const hit = await getCachedAudio(voice, text)
    if (hit) {
      try { hit.fromCache = true } catch { /* frozen blob: ratio learning just sees a fast gen */ }
      return hit
    }
    const blob = await synthesize({ text, voice, signal, scope })
    if (!signal?.aborted) putCachedAudio(voice, text, blob)
    return blob
  }
}
