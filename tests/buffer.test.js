import { describe, it, expect } from 'vitest'
import { shouldStartNow, bufferTargetSeconds } from '../src/lib/audio/narrator.js'
import { audioCacheKey, evictionKeys, MAX_AUDIO_ENTRIES } from '../src/lib/audio/audioCache.js'
import { KOKORO_CHUNK } from '../src/lib/text/chunker.js'

describe('buffer-ahead decision', () => {
  const base = { readySeconds: 0, targetSeconds: 40, genRatio: null, extraWaitMs: 0, firstReady: false, planExhausted: false }
  it('never starts before the first chunk is ready', () => {
    expect(shouldStartNow({ ...base, readySeconds: 99 })).toBe(false)
  })
  it('fast devices start as soon as the first chunk lands', () => {
    expect(shouldStartNow({ ...base, firstReady: true, genRatio: 0.8, readySeconds: 7 })).toBe(true)
    expect(shouldStartNow({ ...base, firstReady: true, genRatio: 1.15, readySeconds: 7 })).toBe(true)
  })
  it('slow devices bank the target before starting', () => {
    expect(shouldStartNow({ ...base, firstReady: true, genRatio: 1.6, readySeconds: 20 })).toBe(false)
    expect(shouldStartNow({ ...base, firstReady: true, genRatio: 1.6, readySeconds: 40 })).toBe(true)
  })
  it('extra wait is capped so buffering never feels like a hang', () => {
    expect(shouldStartNow({ ...base, firstReady: true, genRatio: 2, readySeconds: 10, extraWaitMs: 25_000 })).toBe(true)
  })
  it('short books start when everything is generated', () => {
    expect(shouldStartNow({ ...base, firstReady: true, genRatio: 2, readySeconds: 12, planExhausted: true })).toBe(true)
  })
  it('buffer target scales with playback speed, capped', () => {
    expect(bufferTargetSeconds(1)).toBe(40)
    expect(bufferTargetSeconds(1.5)).toBe(60)
    expect(bufferTargetSeconds(3)).toBe(90)
    expect(bufferTargetSeconds(0.75)).toBe(40)
  })
  it('chunk sizes favour generation efficiency', () => {
    expect(KOKORO_CHUNK.first).toBeLessThanOrEqual(140)
    expect(KOKORO_CHUNK.rest).toBeGreaterThanOrEqual(340)
  })
})

describe('audio cache keys and eviction', () => {
  it('same voice+text hits, different voice or text misses', async () => {
    const a = await audioCacheKey('af_heart', 'Hello world.')
    expect(await audioCacheKey('af_heart', 'Hello world.')).toBe(a)
    expect(await audioCacheKey('af_bella', 'Hello world.')).not.toBe(a)
    expect(await audioCacheKey('af_heart', 'Hello world!')).not.toBe(a)
  })
  it('evicts oldest beyond the cap', () => {
    const entries = Array.from({ length: MAX_AUDIO_ENTRIES + 3 }, (_, i) => ({ key: `k${i}`, updatedAt: i }))
    expect(evictionKeys(entries)).toEqual(['k0', 'k1', 'k2'])
    expect(evictionKeys(entries.slice(0, 10))).toEqual([])
  })
})
