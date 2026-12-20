import { Loader2, Play, Square } from 'lucide-react'
import { KOKORO_VOICES } from '../lib/audio/voices.js'
import { useKokoroState } from '../lib/audio/kokoro.js'
import { togglePreview, usePreviewState } from '../lib/audio/voicePreview.js'
import { useBrowserVoices } from '../hooks/useBrowserVoices.js'

/**
 * Voice dropdown + preview. Kokoro voices are free and run on the device;
 * the first use downloads the model once (~90 MB), shown honestly below.
 */
export default function VoicePicker({ value, onSelect, onBeforePreview, browserVoiceURI }) {
  const preview = usePreviewState()
  const kokoro = useKokoroState()
  const { supported } = useBrowserVoices()
  const loading = preview.loading === value
  const playing = preview.playing === value
  const downloading = kokoro.status === 'loading'

  return (
    <div>
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor="voice-picker">
          Voice
        </label>
        <select
          id="voice-picker"
          value={value}
          onChange={(e) => onSelect(e.target.value)}
          className="min-h-12 min-w-0 flex-1 rounded-full border border-line bg-surface px-4 font-medium"
        >
          <optgroup label="Free AI voices (on your device)">
            {KOKORO_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label} — {v.blurb}
              </option>
            ))}
          </optgroup>
          <optgroup label="Device voice">
            <option value="browser" disabled={!supported}>
              Browser voice — free, instant
            </option>
          </optgroup>
        </select>
        <button
          onClick={() => {
            onBeforePreview?.()
            togglePreview(value, { browserVoiceURI })
          }}
          aria-label={`${playing || loading ? 'Stop' : 'Play'} voice preview`}
          className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-4 font-medium hover:bg-soft"
        >
          {loading ? (
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          ) : playing ? (
            <Square size={16} aria-hidden="true" />
          ) : (
            <Play size={16} aria-hidden="true" />
          )}
          {loading ? 'Loading' : playing ? 'Stop' : 'Preview'}
        </button>
      </div>

      {kokoro.status === 'ready' && (
        <p className="mt-2 text-sm text-muted" role="status">
          Voices ready.
        </p>
      )}
      {downloading && (
        <div className="mt-2" role="status">
          <p className="text-sm text-muted">
            {kokoro.preloading ? 'Preparing voices in the background' : 'Downloading the free AI voice once'} (~90 MB)
            {kokoro.progress != null ? ` — ${kokoro.progress}%` : '…'} It is cached after this.
          </p>
          <div
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-line"
            role="progressbar"
            aria-label="Voice download progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={kokoro.progress ?? 0}
          >
            <div className="h-full bg-accent transition-all" style={{ width: `${kokoro.progress ?? 0}%` }} />
          </div>
        </div>
      )}
      {preview.error && (
        <p role="alert" className="mt-2 rounded-xl border border-danger/40 px-3 py-2 text-sm text-danger">
          {preview.error.message}
        </p>
      )}
    </div>
  )
}
