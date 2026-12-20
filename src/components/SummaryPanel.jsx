import { useEffect, useState } from 'react'
import { Loader2, Sparkles } from 'lucide-react'
import { fetchSummary } from '../lib/api/ttsClient.js'
import { getSummary, saveSummary } from '../lib/storage/library.js'
import { useServerStatus } from '../lib/api/serverStatus.js'
import { DEFAULT_LIMITS } from '../../shared/constants.js'

/** Builds the text sent for summarizing: the whole chapter if short, otherwise head + middle + tail excerpts. */
export function chapterExcerpt(chapter, max = DEFAULT_LIMITS.summaryMaxChars) {
  const full = chapter.pages.map((p) => p.text).join('\n\n')
  if (full.length <= max) return { text: full, truncated: false }
  const head = Math.floor(max * 0.42)
  const mid = Math.floor(max * 0.25)
  const tail = max - head - mid - 40
  const m = Math.floor(full.length / 2 - mid / 2)
  return { text: `${full.slice(0, head)}\n[…]\n${full.slice(m, m + mid)}\n[…]\n${full.slice(full.length - tail)}`, truncated: true }
}

export default function SummaryPanel({ book, chapter }) {
  const server = useServerStatus()
  const [summary, setSummary] = useState(null) // {text, createdAt}
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const excerpt = chapterExcerpt(chapter)

  useEffect(() => {
    let cancelled = false
    setSummary(null)
    setError(null)
    getSummary(book.id, chapter.id).then((s) => !cancelled && s && setSummary(s))
    return () => {
      cancelled = true
    }
  }, [book.id, chapter.id])

  const run = async () => {
    setLoading(true)
    setError(null)
    try {
      const text = await fetchSummary({ text: excerpt.text, chapterTitle: chapter.title, bookTitle: book.title })
      await saveSummary(book.id, chapter.id, text)
      setSummary({ text, createdAt: Date.now() })
    } catch (e) {
      setError(e.message || 'Could not create a summary.')
    } finally {
      setLoading(false)
    }
  }

  const aiOff = server.loaded && !server.aiEnabled
  return (
    <div>
      <h3 className="font-semibold">{chapter.title}</h3>
      {summary && (
        <div className="mt-3 rounded-2xl bg-soft p-4">
          <p className="whitespace-pre-line leading-relaxed">{summary.text}</p>
          <p className="mt-3 text-xs text-muted">AI-generated, saved on this device. It can contain mistakes.</p>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-danger/40 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <button
        onClick={run}
        disabled={loading || aiOff}
        className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-full bg-accent px-5 font-semibold text-accent-ink hover:brightness-110"
      >
        {loading ? <Loader2 className="animate-spin" size={18} aria-hidden="true" /> : <Sparkles size={18} aria-hidden="true" />}
        {summary ? 'Summarize this chapter again' : 'Summarize this chapter'}
      </button>
      <p className="mt-3 text-sm text-muted">
        {aiOff
          ? 'Summaries need AI features, which aren’t enabled on this deployment.'
          : `Only when you press the button, up to ${excerpt.text.length.toLocaleString('en-US')} characters of this chapter are sent to OpenAI${
              excerpt.truncated ? ' (excerpts from the start, middle and end, because the chapter is long)' : ''
            }. Nothing is summarized automatically. Limit: ${server.limits?.summaries ?? DEFAULT_LIMITS.dailySummaries} summaries per day.`}
      </p>
    </div>
  )
}
