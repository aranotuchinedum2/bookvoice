import { Minus, Plus } from 'lucide-react'
import VoiceList from './VoiceList.jsx'
import { useSettings, updateSettings } from '../lib/storage/settings.js'
import { useServerStatus, remainingChars } from '../lib/api/serverStatus.js'
import { useBrowserVoices } from '../hooks/useBrowserVoices.js'
import { SHORTCUTS } from '../hooks/useKeyboardShortcuts.js'
import { pickDefaultVoice } from '../lib/audio/speechPlayer.js'

const THEMES = [
  ['light', 'Light'],
  ['sepia', 'Sepia'],
  ['dark', 'Dark'],
]
const HIGHLIGHT_MODES = [
  ['word', 'Word + sentence'],
  ['sentence', 'Sentence only'],
  ['off', 'Off'],
]
const FONT_MIN = 14
const FONT_MAX = 32

const Section = ({ title, children }) => (
  <section className="mb-6">
    <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{title}</h3>
    {children}
  </section>
)

const Seg = ({ options, value, onChange, label }) => (
  <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
    {options.map(([id, text]) => (
      <button
        key={id}
        role="radio"
        aria-checked={value === id}
        onClick={() => onChange(id)}
        className={`min-h-11 rounded-full border px-4 text-sm font-medium ${value === id ? 'border-accent bg-accent text-accent-ink' : 'border-line hover:bg-soft'}`}
      >
        {text}
      </button>
    ))}
  </div>
)

export default function SettingsPanel({ pb }) {
  const settings = useSettings()
  const server = useServerStatus()
  const { supported, voices } = useBrowserVoices()
  const scope = pb.book?.format === 'sample' ? 'sample' : 'book'
  const left = remainingChars(scope)
  const selectedURI = pb.voiceURI || pickDefaultVoice(voices)?.voiceURI || ''

  return (
    <div>
      <Section title="Voice">
        <VoiceList value={pb.voice} onSelect={pb.setVoice} onBeforePreview={pb.pause} browserVoiceURI={pb.voiceURI} />
        {supported && (
          <label className="mt-3 block text-sm">
            <span className="mb-1 block font-medium">Device voice for the browser voice</span>
            <select
              value={selectedURI}
              onChange={(e) => pb.setBrowserVoice(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-line bg-paper px-3"
              disabled={!voices.length}
            >
              {!voices.length && <option>No voices reported by this browser</option>}
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang}){v.localService ? '' : ' · online'}
                </option>
              ))}
            </select>
          </label>
        )}
        {server.aiEnabled && left != null && (
          <p className="mt-3 rounded-xl bg-soft p-3 text-sm">
            AI narration left today for {scope === 'sample' ? 'the sample book' : 'your books'}: <strong>{left.toLocaleString('en-US')}</strong> characters
            (about {Math.round(left / 900)} min). Resets at midnight UTC. The browser voice is unlimited.
          </p>
        )}
      </Section>

      <Section title="Reading">
        <div className="mb-4 flex items-center gap-3">
          <span className="text-sm font-medium">Text size</span>
          <button
            onClick={() => updateSettings({ fontSize: Math.max(FONT_MIN, settings.fontSize - 1) })}
            aria-label="Smaller text"
            disabled={settings.fontSize <= FONT_MIN}
            className="grid size-11 place-items-center rounded-full border border-line hover:bg-soft"
          >
            <Minus size={18} aria-hidden="true" />
          </button>
          <span className="w-12 text-center tabular-nums" aria-live="polite">
            {settings.fontSize}px
          </span>
          <button
            onClick={() => updateSettings({ fontSize: Math.min(FONT_MAX, settings.fontSize + 1) })}
            aria-label="Larger text"
            disabled={settings.fontSize >= FONT_MAX}
            className="grid size-11 place-items-center rounded-full border border-line hover:bg-soft"
          >
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="mb-1 text-sm font-medium">Theme</p>
        <Seg label="Theme" options={THEMES} value={settings.theme} onChange={(theme) => updateSettings({ theme })} />
        <p className="mb-1 mt-4 text-sm font-medium">Highlight while reading aloud</p>
        <Seg label="Highlight mode" options={HIGHLIGHT_MODES} value={settings.highlightMode} onChange={(highlightMode) => updateSettings({ highlightMode })} />
        <p className="mt-2 text-xs text-muted">
          Sentence highlighting is dependable. Word highlighting is <strong>an estimate</strong> for AI voices (the audio has no word timestamps, so
          it can be off by a word or two) and uses real word events for the browser voice when your device provides them.
        </p>
      </Section>

      <Section title="Keyboard shortcuts">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {SHORTCUTS.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-xs leading-6">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-muted">Click or tap any word to start reading from it. With a keyboard, select text and use “Read from here”.</p>
      </Section>
    </div>
  )
}
