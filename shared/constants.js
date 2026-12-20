// Constants shared by the browser app (src/) and the serverless functions (api/).
// Keeping the voice allowlist and cost limits in ONE place means the UI and the server can't drift apart.

export const VOICES = [
  { id: 'nova', label: 'Nova', blurb: 'Warm, natural female voice. Great for fiction.' },
  { id: 'shimmer', label: 'Shimmer', blurb: 'Soft and clear. Good for non-fiction.' },
  { id: 'alloy', label: 'Alloy', blurb: 'Neutral and balanced. Works for anything.' },
  { id: 'echo', label: 'Echo', blurb: 'Natural male voice. Good for biography.' },
  { id: 'fable', label: 'Fable', blurb: 'Expressive, storyteller tone.' },
  { id: 'onyx', label: 'Onyx', blurb: 'Deep and authoritative male voice.' },
]
export const VOICE_IDS = VOICES.map((v) => v.id)
export const BROWSER_VOICE = 'browser'

// The one sentence every voice preview speaks (public domain: Alice's Adventures in Wonderland).
export const PREVIEW_SENTENCE =
  'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.'

// Playback speed is applied exactly once, client-side (audio.playbackRate for AI voices,
// utterance.rate for the browser voice). The API *can* accept a speed (validated to this range) but the
// BookVoice client never sends it, so speed is never applied twice.
export const SPEED_MIN = 0.75
export const SPEED_MAX = 2
export const SPEED_STEPS = [0.75, 1, 1.25, 1.5, 1.75, 2]

// Which budget a request is charged to. "sample" and "preview" are verified server-side to contain
// ONLY built-in text, so they cannot be used to narrate arbitrary text for free.
export const SCOPES = ['book', 'sample', 'preview']

// Defaults. The server lets you override most of these with environment variables (see README).
export const DEFAULT_LIMITS = {
  ttsMaxChars: 1000, // max characters in one /api/tts request (client chunks are <= ~650)
  summaryMaxChars: 12000, // max characters of chapter text sent to /api/summary
  burstPerMinute: { tts: 30, summary: 4, status: 60 }, // per-IP request rate, rolling minute
  dailyChars: { book: 20000, sample: 12000, preview: 2000 }, // per-IP, per UTC day
  dailySummaries: 8, // per-IP, per UTC day
  globalDailyChars: 600000, // per server instance, per UTC day (best effort)
}
