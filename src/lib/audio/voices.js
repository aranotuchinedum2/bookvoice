// Free voices shown in the UI: Kokoro-82M (runs on the device, no limits)
// plus the browser's built-in voice. OpenAI voices are no longer offered;
// the guarded /api endpoints stay in place but unexposed (summary only).
export const KOKORO_VOICES = [
  { id: 'af_heart', label: 'Heart', blurb: 'Warm female · US' },
  { id: 'af_bella', label: 'Bella', blurb: 'Bright female · US' },
  { id: 'af_nicole', label: 'Nicole', blurb: 'Soft female · US' },
  { id: 'af_sky', label: 'Sky', blurb: 'Clear female · US' },
  { id: 'am_michael', label: 'Michael', blurb: 'Natural male · US' },
  { id: 'am_fenrir', label: 'Fenrir', blurb: 'Deep male · US' },
  { id: 'bf_emma', label: 'Emma', blurb: 'Warm female · UK' },
  { id: 'bm_george', label: 'George', blurb: 'Storyteller male · UK' },
]
export const KOKORO_IDS = KOKORO_VOICES.map((v) => v.id)
export const DEFAULT_VOICE = 'af_heart'

/** Old saved OpenAI voice ids (nova, echo...) map to the default Kokoro voice. */
export const validVoice = (id) => (id === 'browser' || KOKORO_IDS.includes(id) ? id : DEFAULT_VOICE)
