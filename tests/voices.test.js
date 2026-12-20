import { describe, it, expect } from 'vitest'
import { KOKORO_VOICES, KOKORO_IDS, DEFAULT_VOICE, validVoice } from '../src/lib/audio/voices.js'
import { KOKORO_CHUNK } from '../src/lib/text/chunker.js'

describe('free voices', () => {
  it('curated Kokoro set, default is Heart', () => {
    expect(KOKORO_VOICES.length).toBeGreaterThanOrEqual(6)
    expect(DEFAULT_VOICE).toBe('af_heart')
    expect(KOKORO_IDS).toContain(DEFAULT_VOICE)
    expect(new Set(KOKORO_IDS).size).toBe(KOKORO_IDS.length)
  })
  it('old OpenAI voice ids map to the default; browser stays', () => {
    expect(validVoice('nova')).toBe('af_heart')
    expect(validVoice('onyx')).toBe('af_heart')
    expect(validVoice('browser')).toBe('browser')
    expect(validVoice('bm_george')).toBe('bm_george')
    expect(validVoice(null)).toBe('af_heart')
  })
  it('kokoro chunks are shorter than server chunks so generation keeps up', () => {
    expect(KOKORO_CHUNK.first).toBeLessThan(KOKORO_CHUNK.rest)
    expect(KOKORO_CHUNK.rest).toBeLessThanOrEqual(400)
  })
})
