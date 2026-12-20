// Global, device-level preferences in localStorage (theme, font size...). Per-book state (position,
// voice, speed) lives in IndexedDB with the book instead.
import { useSyncExternalStore } from 'react'

const KEY = 'bookvoice:settings:v2'

// Everyone lands on the cream paper first, whatever their device theme;
// the header switch (or Settings) makes an explicit choice that persists.
export const DEFAULT_THEME = 'light'

/** The header switch is light/dark only; sepia stays a Settings choice. */
export const toggledTheme = (theme) => (theme === 'dark' ? 'light' : 'dark')

const defaults = () => ({
  theme: DEFAULT_THEME, // light | sepia | dark
  fontSize: 19, // px
  highlightMode: 'word', // word (word + sentence) | sentence | off
  defaultVoice: null, // null = decide from server availability on first use
  browserVoiceURI: null,
})

function load() {
  try {
    return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return defaults()
  }
}

let state = load()
const listeners = new Set()

export const getSettings = () => state

export function updateSettings(patch) {
  state = { ...state, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* storage full or blocked: keep in memory */
  }
  listeners.forEach((l) => l())
}

export function useSettings() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}

export const THEME_COLORS = { light: '#fdf6e3', sepia: '#f3e8d2', dark: '#171c26' }
