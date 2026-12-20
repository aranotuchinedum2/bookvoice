// Global keyboard shortcuts for the reader. Ignored while typing, while a dialog is open, with modifier
// keys, and (for Space/Enter) while a button/link/select has focus so normal keyboard use keeps working.
import { useEffect, useRef } from 'react'
import { SPEED_STEPS } from '../../shared/constants.js'

export const SHORTCUTS = [
  ['Space / K', 'Play or pause'],
  ['← / →', 'Previous / next page'],
  ['Shift + ← / →', 'Previous / next chapter'],
  ['J / L', 'Back / forward 10 seconds'],
  ['[ / ]', 'Slower / faster'],
  ['B', 'Bookmark this spot'],
  ['H', 'Highlight the current sentence (or your selection)'],
  ['Esc', 'Close a panel'],
]

export function useKeyboardShortcuts(handlers, enabled) {
  const ref = useRef(handlers)
  ref.current = handlers
  useEffect(() => {
    if (!enabled) return
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target
      const tag = t?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      const onControl = tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY'
      const h = ref.current
      const key = e.key
      let handled = true
      if ((key === ' ' || key === 'Enter') && onControl) return
      if (key === ' ' || key === 'k' || key === 'K') h.toggle()
      else if (key === 'ArrowLeft') (e.shiftKey ? h.goChapter(-1) : h.goPage(-1))
      else if (key === 'ArrowRight') (e.shiftKey ? h.goChapter(1) : h.goPage(1))
      else if (key === 'j' || key === 'J') h.skip(-10)
      else if (key === 'l' || key === 'L') h.skip(10)
      else if (key === '[' || key === ']') {
        const i = SPEED_STEPS.indexOf(h.rate())
        const next = SPEED_STEPS[Math.min(SPEED_STEPS.length - 1, Math.max(0, (i < 0 ? 1 : i) + (key === ']' ? 1 : -1)))]
        h.setRate(next)
      } else if (key === 'b' || key === 'B') h.bookmark()
      else if (key === 'h' || key === 'H') h.highlight()
      else handled = false
      if (handled) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}
