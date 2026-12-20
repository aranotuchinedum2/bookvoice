import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Narrator } from '../src/lib/audio/narrator.js'

const realCreate = URL.createObjectURL
globalThis.requestAnimationFrame ??= () => 0
globalThis.cancelAnimationFrame ??= () => {}

class FakeAudio {
  constructor() {
    this.src = ''
    this.played = []
    this.currentTime = 0
    this.duration = 10
    this.playbackRate = 1
    this.defaultPlaybackRate = 1
  }
  addEventListener() {}
  play() {
    this.played.push(this.src)
    return Promise.resolve()
  }
  pause() {}
  removeAttribute() {
    this.src = ''
  }
  load() {}
}

const text = Array.from({ length: 12 }, (_, i) => `Sentence number ${i} is part of this test page.`).join(' ')
const book = { id: 'b', chapters: [{ id: 'c0', title: 'One', pages: [{ label: '1', text }] }] }

let audio, requests, blobs, narrator, events
const tick = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  vi.restoreAllMocks()
  audio = new FakeAudio()
  requests = []
  blobs = new Map()
  events = { onStatus: vi.fn(), onPosition: vi.fn(), onError: vi.fn(), onEnded: vi.fn() }
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    const u = realCreate.call(URL, b)
    blobs.set(u, b)
    return u
  })
  narrator = new Narrator({
    getBook: () => book,
    audio,
    events,
    fetchAudio: ({ text, voice, signal }) =>
      new Promise((resolve, reject) => {
        const req = { text, voice, signal, resolve: () => resolve(new Blob([text])) }
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        requests.push(req)
      }),
  })
  narrator.configure({ voice: 'nova', rate: 1, scope: 'sample' })
  narrator.setPosition({ c: 0, p: 0, w: 0 })
})

// narration blobs only (the 0.1 s silent WAV used to unlock audio on iOS is excluded)
const realPlays = () => audio.played.filter((s) => s && blobs.has(s) && blobs.get(s).type !== 'audio/wav')

describe('Narrator stale-request handling', () => {
  it('never plays audio from a request superseded by a jump', async () => {
    narrator.play()
    await tick()
    const first = requests[0]
    expect(first.text.startsWith('Sentence number 0')).toBe(true)
    narrator.seekTo({ c: 0, p: 0, w: 30 }, { autoplay: true }) // user clicks a later word
    await tick()
    expect(first.signal.aborted).toBe(true) // stale fetch is cancelled
    first.resolve() // ...and even if its response arrives anyway, it is ignored
    const second = requests.find((r) => r !== first && !r.signal.aborted)
    second.resolve()
    await tick()
    await tick()
    const played = realPlays()
    expect(played).toHaveLength(1)
    expect(await blobs.get(played[0]).text()).toBe(second.text)
    expect(second.text.startsWith('Sentence number 0')).toBe(false)
  })

  it('ignores a late response after a voice change', async () => {
    narrator.play()
    await tick()
    const nova = requests[0]
    narrator.configure({ voice: 'onyx' })
    await tick()
    expect(nova.signal.aborted).toBe(true)
    nova.resolve()
    const onyx = requests.find((r) => r.voice === 'onyx')
    expect(onyx).toBeTruthy()
    onyx.resolve()
    await tick()
    await tick()
    expect(realPlays()).toHaveLength(1)
  })

  it('applies speed once, instantly, without refetching or sending a speed parameter', async () => {
    narrator.play()
    await tick()
    requests[0].resolve()
    await tick()
    await tick()
    const before = requests.length
    narrator.configure({ rate: 1.5 })
    expect(audio.playbackRate).toBe(1.5)
    await tick()
    expect(requests.length).toBe(before)
    expect(requests.every((r) => !('speed' in r))).toBe(true)
    expect(realPlays()).toHaveLength(1)
  })

  it('surfaces a fetch failure as an error state instead of switching voices', async () => {
    const failing = new Narrator({
      getBook: () => book,
      audio: new FakeAudio(),
      events,
      fetchAudio: () => Promise.reject(Object.assign(new Error('Daily limit'), { code: 'daily_cap' })),
    })
    failing.configure({ voice: 'nova', rate: 1, scope: 'book' })
    failing.setPosition({ c: 0, p: 0, w: 0 })
    failing.play()
    await tick()
    await tick()
    expect(failing.status).toBe('error')
    expect(failing.settings.voice).toBe('nova')
    expect(events.onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'daily_cap' }))
  })
})
