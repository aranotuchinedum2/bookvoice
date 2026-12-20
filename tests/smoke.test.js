// @vitest-environment jsdom
// Merged-final smoke test: the real App renders the landing + sample path with no API key.
import { describe, it, expect, vi, beforeAll } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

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
    addEventListener() {}
    removeEventListener() {}
  }
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  // No API key configured on this deployment.
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ aiEnabled: false, limits: null, usage: {} }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  }))
})

describe('merged final smoke', () => {
  it('renders landing with sample button and voice previews, no key needed', async () => {
    const { default: App } = await import('../src/App.jsx')
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(React.createElement(App)) })
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    const text = el.textContent
    expect(text).toContain('Listen to the sample book')
    // Simplified home: no privacy/limits/voice-list sections.
    expect(text).not.toContain('Your book stays on your device')
    expect(text).not.toContain("What's free, and the limits")
    expect(text).not.toContain('Hear the voices first')
    // Voices are a dropdown, defaulting to a free Kokoro voice.
    const picker = el.querySelector('#voice-picker')
    expect(picker).not.toBeNull()
    expect(picker.value).toBe('af_heart')
    const buttons = [...el.querySelectorAll('button')].map((b) => b.textContent)
    expect(buttons.some((b) => b.includes('sample book'))).toBe(true)
    // Header theme switch: lands on cream (light), switch off.
    const themeSwitch = el.querySelector('[role="switch"][aria-label="Dark theme"]')
    expect(themeSwitch).not.toBeNull()
    expect(themeSwitch.getAttribute('aria-checked')).toBe('false')
    await act(async () => root.unmount())
  })
})
