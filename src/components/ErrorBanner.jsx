import { AlertTriangle } from 'lucide-react'

/** Shown when narration fails. Never switches voice on its own: the user chooses. */
export default function ErrorBanner({ error, onRetry, onUseBrowser, onDismiss }) {
  if (!error) return null
  const capped = error.code === 'daily_cap' || error.code === 'global_cap'
  const hardFail = capped || error.code === 'ai_disabled'
  return (
    <div role="alert" className="mx-3 mb-2 rounded-2xl border border-danger/50 bg-surface p-3 shadow-lg">
      <div className="mx-auto flex max-w-2xl gap-3">
        <AlertTriangle className="mt-0.5 shrink-0 text-danger" size={20} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-danger">{capped ? 'AI narration limit reached' : 'Narration stopped'}</p>
          <p className="mt-0.5 text-sm">{error.message}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {!hardFail && (
              <button onClick={onRetry} className="min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:bg-soft">
                Try again
              </button>
            )}
            {error.canUseBrowser && (
              <button onClick={onUseBrowser} className="min-h-11 rounded-full bg-accent px-4 text-sm font-semibold text-accent-ink hover:brightness-110">
                Continue with the free browser voice
              </button>
            )}
            <button onClick={onDismiss} className="min-h-11 rounded-full px-4 text-sm text-muted hover:bg-soft">
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
