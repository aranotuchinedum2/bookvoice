import { describe, it, expect } from 'vitest'
import { DEFAULT_THEME, toggledTheme, THEME_COLORS } from '../src/lib/storage/settings.js'

describe('theme default + header switch', () => {
  it('everyone lands on the cream paper by default', () => {
    expect(DEFAULT_THEME).toBe('light')
    expect(THEME_COLORS[DEFAULT_THEME]).toBe('#fdf6e3')
  })

  it('switch flips light to dark and back', () => {
    expect(toggledTheme('light')).toBe('dark')
    expect(toggledTheme('dark')).toBe('light')
  })

  it('switch from sepia goes to dark (sepia stays a Settings choice)', () => {
    expect(toggledTheme('sepia')).toBe('dark')
  })
})
