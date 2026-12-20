import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { synthesizeKokoro, preloadKokoro, __resetKokoroForTests, getKokoroState } from '../src/lib/audio/kokoro.js'

// Fake Worker: records messages, lets the test drive replies.
class FakeWorker {
  static instances = []
  constructor() {
    this.messages = []
    this.terminated = false
    FakeWorker.instances.push(this)
  }
  postMessage(msg) {
    this.messages.push(msg)
    if (msg.type === 'init' && FakeWorker.autoReady) queueMicrotask(() => this.emit({ type: 'ready' }))
  }
  emit(data) {
    this.onmessage?.({ data })
  }
  terminate() {
    this.terminated = true
  }
}
FakeWorker.autoReady = true

const wav = () => new ArrayBuffer(8)

beforeEach(() => {
  FakeWorker.instances = []
  FakeWorker.autoReady = true
  globalThis.Worker = FakeWorker
  __resetKokoroForTests()
})
afterEach(() => {
  __resetKokoroForTests()
  vi.useRealTimers()
})

describe('kokoro worker queue', () => {
  it('generates through the worker and resolves a WAV blob', async () => {
    const p = synthesizeKokoro({ text: 'Hello.', voice: 'af_heart' })
    await vi.waitFor(() => expect(FakeWorker.instances[0].messages.some((m) => m.type === 'generate')).toBe(true))
    const gen = FakeWorker.instances[0].messages.find((m) => m.type === 'generate')
    FakeWorker.instances[0].emit({ type: 'result', id: gen.id, buffer: wav() })
    const blob = await p
    expect(blob.type).toBe('audio/wav')
    expect(getKokoroState().status).toBe('ready')
  })

  it('aborting a queued chunk rejects it immediately and never dispatches it', async () => {
    const first = synthesizeKokoro({ text: 'One.', voice: 'af_heart' })
    const ctrl = new AbortController()
    const second = synthesizeKokoro({ text: 'Two.', voice: 'af_heart', signal: ctrl.signal })
    await vi.waitFor(() => expect(FakeWorker.instances[0].messages.filter((m) => m.type === 'generate')).toHaveLength(1))
    ctrl.abort()
    await expect(second).rejects.toMatchObject({ name: 'AbortError' })
    const gen = FakeWorker.instances[0].messages.find((m) => m.type === 'generate')
    FakeWorker.instances[0].emit({ type: 'result', id: gen.id, buffer: wav() })
    await expect(first).resolves.toBeInstanceOf(Blob)
    expect(FakeWorker.instances[0].messages.filter((m) => m.type === 'generate')).toHaveLength(1)
  })

  it('aborting the running chunk settles now; its late result is discarded and the queue advances', async () => {
    const ctrl = new AbortController()
    const first = synthesizeKokoro({ text: 'One.', voice: 'af_heart', signal: ctrl.signal })
    const second = synthesizeKokoro({ text: 'Two.', voice: 'af_heart' })
    await vi.waitFor(() => expect(FakeWorker.instances[0].messages.filter((m) => m.type === 'generate')).toHaveLength(1))
    ctrl.abort()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    const [g1] = FakeWorker.instances[0].messages.filter((m) => m.type === 'generate')
    FakeWorker.instances[0].emit({ type: 'result', id: g1.id, buffer: wav() })
    await vi.waitFor(() => expect(FakeWorker.instances[0].messages.filter((m) => m.type === 'generate')).toHaveLength(2))
    const g2 = FakeWorker.instances[0].messages.filter((m) => m.type === 'generate')[1]
    FakeWorker.instances[0].emit({ type: 'result', id: g2.id, buffer: wav() })
    await expect(second).resolves.toBeInstanceOf(Blob)
  })

  it('model load failure rejects waiting jobs with a plain-language error (no hang)', async () => {
    FakeWorker.autoReady = false
    const p = synthesizeKokoro({ text: 'Hello.', voice: 'af_heart' })
    await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1))
    FakeWorker.instances[0].emit({ type: 'load-error', message: 'network down' })
    await expect(p).rejects.toMatchObject({ code: 'kokoro_load_failed' })
    expect(FakeWorker.instances[0].terminated).toBe(true) // respawn cleanly next time
  })

  it('generation timeout kills the worker and rejects instead of spinning forever', async () => {
    vi.useFakeTimers()
    const p = synthesizeKokoro({ text: 'Hello.', voice: 'af_heart' })
    const assertion = expect(p).rejects.toMatchObject({ code: 'kokoro_timeout' })
    await vi.advanceTimersByTimeAsync(0) // ready + dispatch
    await vi.advanceTimersByTimeAsync(150_001)
    await assertion
    expect(FakeWorker.instances[0].terminated).toBe(true)
  })

  it('preload warms the worker once, and respects Save-Data', async () => {
    expect(preloadKokoro()).toBe(true)
    expect(FakeWorker.instances).toHaveLength(1)
    expect(preloadKokoro()).toBe(false) // already warming
    __resetKokoroForTests()
    FakeWorker.instances = []
    Object.defineProperty(navigator, 'connection', { value: { saveData: true, effectiveType: '4g' }, configurable: true })
    expect(preloadKokoro()).toBe(false)
    expect(FakeWorker.instances).toHaveLength(0)
    Object.defineProperty(navigator, 'connection', { value: { saveData: false, effectiveType: '2g' }, configurable: true })
    expect(preloadKokoro()).toBe(false)
    Object.defineProperty(navigator, 'connection', { value: undefined, configurable: true })
  })
})
