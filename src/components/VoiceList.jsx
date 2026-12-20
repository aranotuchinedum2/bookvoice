import { Loader2, Play, Square, Check } from 'lucide-react'
import { VOICES, BROWSER_VOICE } from '../../shared/constants.js'
import { useServerStatus } from '../lib/api/serverStatus.js'
import { togglePreview, usePreviewState } from '../lib/audio/voicePreview.js'
import { useBrowserVoices } from '../hooks/useBrowserVoices.js'
import { useSettings } from '../lib/storage/settings.js'

/**
 * Every voice with a preview button. When `onSelect` is given it also works as a radio group
 * (used in Settings); on the home screen it is preview-only.
 */
export default function VoiceList({ value, onSelect, onBeforePreview, browserVoiceURI }) {
  const server = useServerStatus()
  const preview = usePreviewState()
  const { supported } = useBrowserVoices()
  const settings = useSettings()
  const aiOff = server.loaded && !server.aiEnabled
  const uri = browserVoiceURI ?? settings.browserVoiceURI

  const row = (id, label, blurb, disabled, disabledReason) => {
    const loading = preview.loading === id
    const playing = preview.playing === id
    const selected = value === id
    return (
      <li key={id} className={`flex items-center gap-3 rounded-2xl border p-3 ${selected ? 'border-accent bg-soft' : 'border-line bg-surface'}`}>
        {onSelect && (
          <button
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(id)}
            disabled={disabled}
            className={`grid size-7 shrink-0 place-items-center rounded-full border-2 ${selected ? 'border-accent bg-accent text-accent-ink' : 'border-muted'}`}
            aria-label={`Use ${label}`}
          >
            {selected && <Check size={16} aria-hidden="true" />}
          </button>
        )}
        <div className="min-w-0 flex-1">
          <div className="font-medium">{label}</div>
          <div className="text-sm text-muted">{disabled ? disabledReason : blurb}</div>
        </div>
        <button
          onClick={() => {
            onBeforePreview?.()
            togglePreview(id, { browserVoiceURI: uri })
          }}
          disabled={disabled}
          aria-label={`${playing || loading ? 'Stop' : 'Play'} ${label} preview`}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-paper px-4 text-sm font-medium hover:bg-soft"
        >
          {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : playing ? <Square size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          {loading ? 'Loading' : playing ? 'Stop' : 'Preview'}
        </button>
      </li>
    )
  }

  return (
    <div>
      <ul role={onSelect ? 'radiogroup' : undefined} aria-label="Voices" className="grid gap-2">
        {VOICES.map((v) => row(v.id, `${v.label} (AI)`, v.blurb, aiOff, 'AI voices are not enabled on this deployment.'))}
        {row(
          BROWSER_VOICE,
          'Browser voice (free)',
          'Uses a voice built into your device. Free, unlimited, works offline.',
          !supported,
          'This browser has no built-in speech voice.',
        )}
      </ul>
      {preview.error && (
        <p role="alert" className="mt-3 rounded-xl border border-danger/40 px-3 py-2 text-sm text-danger">
          Preview failed: {preview.error.message}
        </p>
      )}
    </div>
  )
}
