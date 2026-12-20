import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import tts from '../api/tts.js'
import summary from '../api/summary.js'
import status from '../api/status.js'
import { resetLimiter, rateLimit, consumeDaily } from '../api/_lib/limiter.js'
import { PREVIEW_SENTENCE } from '../shared/constants.js'
import { SAMPLE_PLAIN } from '../src/data/sampleBook.js'

function mockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v
    },
    status(c) {
      this.statusCode = c
      return this
    },
    json(b) {
      this.body = b
      return this
    },
    send(b) {
      this.body = b
      return this
    },
  }
  return res
}
const req = (body, extra = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-real-ip': '1.2.3.4', host: 'bookvoice.test', ...extra.headers },
  body,
  ...extra.top,
})

const realFetch = globalThis.fetch
beforeEach(() => {
  resetLimiter()
  process.env.OPENAI_API_KEY = 'sk-test-not-real'
  delete process.env.AI_VOICES_ENABLED
  delete process.env.TTS_DAILY_CHARS
  globalThis.fetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  globalThis.fetch = realFetch
  vi.restoreAllMocks()
})

describe('/api/tts validation', () => {
  it('rejects non-POST', async () => {
    const res = mockRes()
    await tts({ method: 'GET', headers: {} }, res)
    expect(res.statusCode).toBe(405)
    expect(res.headers.allow).toBe('POST')
  })
  it('returns 503 (and never calls OpenAI) when no key is configured', async () => {
    delete process.env.OPENAI_API_KEY
    const res = mockRes()
    await tts(req({ text: 'Hello', voice: 'nova', scope: 'book' }), res)
    expect(res.statusCode).toBe(503)
    expect(res.body.error.code).toBe('ai_disabled')
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
  it('requires a JSON content type', async () => {
    const res = mockRes()
    await tts(req('x', { headers: { 'content-type': 'text/plain' } }), res)
    expect(res.statusCode).toBe(415)
  })
  it.each([
    [{ text: '', voice: 'nova', scope: 'book' }, 400, 'empty_text'],
    [{ text: 'x'.repeat(1001), voice: 'nova', scope: 'book' }, 413, 'text_too_long'],
    [{ text: 'Hi', voice: 'alexa', scope: 'book' }, 400, 'bad_voice'],
    [{ text: 'Hi', voice: 'nova', scope: 'free' }, 400, 'bad_scope'],
    [{ text: 'Hi', voice: 'nova', scope: 'book', speed: 9 }, 400, 'bad_speed'],
    [{ text: 'Hi', voice: 'nova', scope: 'book', speed: '2' }, 400, 'bad_speed'],
    [{ text: 12, voice: 'nova', scope: 'book' }, 400, 'empty_text'],
  ])('rejects bad input %#', async (body, status, code) => {
    const res = mockRes()
    await tts(req(body), res)
    expect(res.statusCode).toBe(status)
    expect(res.body.error.code).toBe(code)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
  it('rejects cross-origin browser requests', async () => {
    const res = mockRes()
    await tts(req({ text: 'Hi', voice: 'nova', scope: 'book' }, { headers: { origin: 'https://evil.example' } }), res)
    expect(res.statusCode).toBe(403)
  })
})

describe('/api/tts scopes', () => {
  it('accepts real sample text and the exact preview sentence', async () => {
    let res = mockRes()
    await tts(req({ text: SAMPLE_PLAIN.slice(200, 400), voice: 'onyx', scope: 'sample' }), res)
    expect(res.statusCode).toBe(200)
    res = mockRes()
    await tts(req({ text: PREVIEW_SENTENCE, voice: 'echo', scope: 'preview' }), res)
    expect(res.statusCode).toBe(200)
  })
  it('refuses arbitrary text in the free scopes', async () => {
    let res = mockRes()
    await tts(req({ text: 'Narrate my own book for free please', voice: 'nova', scope: 'sample' }), res)
    expect(res.statusCode).toBe(400)
    expect(res.body.error.code).toBe('not_sample_text')
    res = mockRes()
    await tts(req({ text: 'Something else entirely', voice: 'nova', scope: 'preview' }), res)
    expect(res.body.error.code).toBe('not_preview_text')
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
})

describe('/api/tts happy path and caps', () => {
  it('returns mp3 bytes, quota headers, sends the key only upstream, and does not forward speed unless asked', async () => {
    const res = mockRes()
    await tts(req({ text: 'Hello there.', voice: 'nova', scope: 'book' }), res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('audio/mpeg')
    expect(res.headers['x-quota-remaining']).toBe(String(20000 - 12))
    const [url, init] = globalThis.fetch.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/audio/speech')
    expect(init.headers.Authorization).toBe('Bearer sk-test-not-real')
    expect(JSON.parse(init.body)).toEqual({ model: 'tts-1', voice: 'nova', input: 'Hello there.', response_format: 'mp3' })
    expect(JSON.stringify(res.body?.toString?.() ?? '')).not.toContain('sk-test')
  })
  it('enforces the per-IP daily character cap with a clear message, and other IPs are unaffected', async () => {
    process.env.TTS_DAILY_CHARS = '30'
    let res = mockRes()
    await tts(req({ text: 'x'.repeat(20), voice: 'nova', scope: 'book' }), res)
    expect(res.statusCode).toBe(200)
    res = mockRes()
    await tts(req({ text: 'y'.repeat(20), voice: 'nova', scope: 'book' }), res)
    expect(res.statusCode).toBe(429)
    expect(res.body.error.code).toBe('daily_cap')
    expect(res.body.error.message).toMatch(/browser voice is unlimited/)
    res = mockRes()
    await tts(req({ text: 'z'.repeat(20), voice: 'nova', scope: 'book' }, { headers: { 'x-real-ip': '9.9.9.9' } }), res)
    expect(res.statusCode).toBe(200)
  })
  it('refunds the allowance when OpenAI fails and never leaks upstream details', async () => {
    process.env.TTS_DAILY_CHARS = '20'
    globalThis.fetch = vi.fn(async () => new Response('{"error":"secret detail sk-abc"}', { status: 500 }))
    let res = mockRes()
    await tts(req({ text: 'x'.repeat(20), voice: 'nova', scope: 'book' }), res)
    expect(res.statusCode).toBe(502)
    expect(JSON.stringify(res.body)).not.toContain('secret')
    globalThis.fetch = vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 }))
    res = mockRes()
    await tts(req({ text: 'x'.repeat(20), voice: 'nova', scope: 'book' }), res)
    expect(res.statusCode).toBe(200)
  })
  it('applies a burst rate limit', async () => {
    process.env.TTS_BURST_PER_MIN = '2'
    const codes = []
    for (let i = 0; i < 3; i++) {
      const res = mockRes()
      await tts(req({ text: 'Hi.', voice: 'nova', scope: 'book' }), res)
      codes.push(res.statusCode)
    }
    delete process.env.TTS_BURST_PER_MIN
    expect(codes).toEqual([200, 200, 429])
  })
  it('never logs the request text', async () => {
    globalThis.fetch = vi.fn(async () => new Response('x', { status: 500 }))
    const spy = vi.spyOn(console, 'error')
    const log = vi.spyOn(console, 'log')
    await tts(req({ text: 'TOP SECRET BOOK TEXT', voice: 'nova', scope: 'book' }), mockRes())
    const all = JSON.stringify([...spy.mock.calls, ...log.mock.calls])
    expect(all).not.toContain('TOP SECRET')
  })
})

describe('/api/summary and /api/status', () => {
  const chapter = 'The chapter text goes on and on about rabbits. '.repeat(10)
  it('validates length and summarizes', async () => {
    let res = mockRes()
    await summary(req({ text: 'too short' }), res)
    expect(res.statusCode).toBe(400)
    res = mockRes()
    await summary(req({ text: 'x'.repeat(12001) }), res)
    expect(res.statusCode).toBe(413)
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'A summary.' } }] }), { status: 200 }))
    res = mockRes()
    await summary(req({ text: chapter, chapterTitle: 'One' }), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.summary).toBe('A summary.')
  })
  it('caps summaries per day', async () => {
    process.env.SUMMARY_DAILY_COUNT = '1'
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }))
    await summary(req({ text: chapter }), mockRes())
    const res = mockRes()
    await summary(req({ text: chapter }), res)
    delete process.env.SUMMARY_DAILY_COUNT
    expect(res.statusCode).toBe(429)
  })
  it('status reports availability and usage', async () => {
    await tts(req({ text: 'Hello there.', voice: 'nova', scope: 'book' }), mockRes())
    const res = mockRes()
    status({ method: 'GET', headers: { 'x-real-ip': '1.2.3.4' } }, res)
    expect(res.body.aiEnabled).toBe(true)
    expect(res.body.usage.book).toBe(12)
    expect(res.body.limits.book).toBe(20000)
    delete process.env.OPENAI_API_KEY
    const res2 = mockRes()
    status({ method: 'GET', headers: {} }, res2)
    expect(res2.body.aiEnabled).toBe(false)
  })
})

describe('limiter', () => {
  it('slides the window and consumes all-or-nothing', () => {
    expect(rateLimit('k', 2, 1000, 0).ok).toBe(true)
    expect(rateLimit('k', 2, 1000, 10).ok).toBe(true)
    expect(rateLimit('k', 2, 1000, 20).ok).toBe(false)
    expect(rateLimit('k', 2, 1000, 1500).ok).toBe(true)
    expect(consumeDaily('d', 8, 10, 0).ok).toBe(true)
    expect(consumeDaily('d', 5, 10, 0).ok).toBe(false)
    expect(consumeDaily('d', 2, 10, 0).remaining).toBe(0)
  })
})
