import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { sentenceRangeAt } from '../lib/text/tokenize.js'

// Words are rendered once as <span data-w="index">. The moving "now speaking" highlight is applied by
// toggling classes directly on the DOM (see the layout effect), so a 4-per-second word update never
// re-renders the hundreds of spans on a page.
const Paragraph = memo(function Paragraph({ words, start, end, marks }) {
  const out = []
  for (let i = start; i < end; i++) {
    out.push(
      <span key={i} data-w={i} className={marks[i] ? 'mark' : undefined}>
        {words[i].t}
      </span>,
    )
    if (i < end - 1) out.push(' ')
  }
  return <p>{out}</p>
})

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function PageView({ model, fontSize, highlights, activeWord, following, mode, onReadFrom, onSelect }) {
  const root = useRef(null)
  const spans = useRef([])
  const lit = useRef([])
  const lastUserScroll = useRef(0)

  const marks = useMemo(() => {
    const m = new Uint8Array(model.words.length)
    for (const h of highlights) for (let i = h.start; i < Math.min(h.end, m.length); i++) m[i] = 1
    return m
  }, [model, highlights])

  // cache the span list whenever the page content changes
  useLayoutEffect(() => {
    spans.current = Array.from(root.current?.querySelectorAll('[data-w]') || [])
    lit.current = []
  }, [model, marks])

  // moving highlight: sentence (soft) + word (strong). See chunker.js for how accurate this is.
  useLayoutEffect(() => {
    for (const el of lit.current) el.classList.remove('w-sent', 'w-now')
    lit.current = []
    if (activeWord == null || mode === 'off') return
    const all = spans.current
    const sentence = sentenceRangeAt(model, activeWord)
    for (let i = sentence.start; i < sentence.end; i++) {
      all[i]?.classList.add('w-sent')
      if (all[i]) lit.current.push(all[i])
    }
    if (mode === 'word' && all[activeWord]) all[activeWord].classList.add('w-now')

    if (following && Date.now() - lastUserScroll.current > 4000) {
      const rect = all[activeWord]?.getBoundingClientRect()
      if (rect && (rect.bottom > window.innerHeight - 210 || rect.top < 90)) {
        all[activeWord].scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
      }
    }
  }, [activeWord, model, mode, following, marks])

  // pause auto-follow for a few seconds after the reader scrolls manually
  useEffect(() => {
    const mark = () => {
      lastUserScroll.current = Date.now()
    }
    window.addEventListener('wheel', mark, { passive: true })
    window.addEventListener('touchmove', mark, { passive: true })
    return () => {
      window.removeEventListener('wheel', mark)
      window.removeEventListener('touchmove', mark)
    }
  }, [])

  // report text selections as word ranges (for "Highlight" / "Read from here")
  useEffect(() => {
    let timer
    const check = () => {
      const sel = window.getSelection()
      const el = root.current
      if (!sel || sel.isCollapsed || !el || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return onSelect(null)
      const range = sel.getRangeAt(0)
      let min = Infinity
      let max = -1
      spans.current.forEach((s, i) => {
        if (range.intersectsNode(s)) {
          if (i < min) min = i
          if (i > max) max = i
        }
      })
      onSelect(max >= 0 ? { start: min, end: max + 1 } : null)
    }
    const onChange = () => {
      clearTimeout(timer)
      timer = setTimeout(check, 150)
    }
    document.addEventListener('selectionchange', onChange)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', onChange)
    }
  }, [onSelect])

  const handleClick = (e) => {
    const el = e.target.closest?.('[data-w]')
    if (!el) return
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed && sel.toString().trim()) return // dragging to select, not a tap
    onReadFrom(Number(el.dataset.w))
  }

  return (
    // Click-to-read is pointer/touch only. Keyboard users have page/chapter navigation, and can start
    // from a text selection with the "Read from here" action.
    <div ref={root} className="reading" style={{ fontSize }} onClick={handleClick} lang="en">
      {model.paras.map((p, i) => (
        <Paragraph key={i} words={model.words} start={p.start} end={p.end} marks={marks} />
      ))}
    </div>
  )
}
