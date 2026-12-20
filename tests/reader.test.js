// @vitest-environment jsdom
// Regression: opening a book (sample / upload / library) must render the reader,
// never a blank page. A typo'd identifier in PlayerBar (KOKORO_KOKORO_VOICES)
// crashed the reader on mount for every non-browser voice.
import { describe, it, expect, vi, beforeAll } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

// Never load the real 90 MB model in tests; narration failure is handled by the app.
vi.mock('../src/lib/audio/kokoro.js', () => ({
  synthesizeKokoro: async () => { throw Object.assign(new Error('mock'), { code: 'mock' }) },
  useKokoroState: () => ({ status: 'idle', progress: null }),
  getKokoroState: () => ({ status: 'idle', progress: null }),
  kokoroSupported: () => true,
}))

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.speechSynthesis = {
    getVoices: () => [],
    speak: vi.fn(),
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text }
  }
  globalThis.Audio = class {
    play() { return Promise.resolve() }
    pause() {}
    load() {}
    removeAttribute() {}
    setAttribute() {}
    addEventListener() {}
    removeEventListener() {}
  }
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  Element.prototype.scrollIntoView = vi.fn()
  window.scrollTo = vi.fn()
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ aiEnabled: false, limits: null, usage: {} }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  }))
})

describe('opening a book', () => {
  it('sample book opens the reader (not a blank page) with the default Kokoro voice', async () => {
    const { default: App } = await import('../src/App.jsx')
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(React.createElement(App)) })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    const sampleBtn = [...el.querySelectorAll('button')].find((b) => b.textContent.includes('sample book'))
    expect(sampleBtn).toBeTruthy()
    await act(async () => {
      sampleBtn.click()
      await new Promise((r) => setTimeout(r, 100))
    })
    // Reader is showing: book title, chapter text and player controls.
    expect(el.textContent).toContain('Alice')
    expect(el.querySelector('[aria-label="Play"], [aria-label="Pause"]')).not.toBeNull()
    expect(el.textContent).toContain('(free AI)')
    await act(async () => root.unmount())
  })
})
