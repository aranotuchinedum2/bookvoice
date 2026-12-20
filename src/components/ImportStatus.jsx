import { AlertTriangle, Loader2, X } from 'lucide-react'

/** Progress while a file is parsed, plus honest error / warning messages afterwards. */
export default function ImportStatus({ progress, error, warnings, notice, onCancel, onDismiss }) {
  if (progress) {
    const pct = progress.total ? Math.round((progress.current / progress.total) * 100) : null
    return (
      <div role="status" aria-live="polite" className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center gap-3">
          <Loader2 className="animate-spin text-accent" size={20} aria-hidden="true" />
          <div className="min-w-0 flex-1 font-medium">{progress.message}</div>
          <button onClick={onCancel} className="min-h-11 rounded-full border border-line px-4 text-sm hover:bg-soft">
            Cancel
          </button>
        </div>
        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-line"
          role="progressbar"
          aria-label="Import progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct ?? undefined}
        >
          <div className={`h-full rounded-full bg-accent transition-all ${pct == null ? 'w-1/3 animate-pulse' : ''}`} style={pct == null ? undefined : { width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-xs text-muted">Your file is read inside this browser tab. Nothing is uploaded.</p>
      </div>
    )
  }
  if (error) {
    return (
      <div role="alert" className="flex gap-3 rounded-2xl border border-danger/50 bg-surface p-4">
        <AlertTriangle className="mt-0.5 shrink-0 text-danger" size={20} aria-hidden="true" />
        <div className="flex-1">
          <p className="font-semibold text-danger">Couldn’t open this book</p>
          <p className="mt-1 text-sm">{error}</p>
        </div>
        <button onClick={onDismiss} aria-label="Dismiss message" className="grid size-11 place-items-center rounded-full hover:bg-soft">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    )
  }
  if (warnings?.length || notice) {
    return (
      <div role="status" className="flex gap-3 rounded-2xl border border-line bg-soft p-4 text-sm">
        <div className="flex-1">
          {notice && <p>{notice}</p>}
          {warnings?.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
        <button onClick={onDismiss} aria-label="Dismiss message" className="grid size-8 place-items-center rounded-full hover:bg-paper">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    )
  }
  return null
}
