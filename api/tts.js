// POST /api/tts  { text, voice, scope: "book" | "sample" | "preview", speed? }  ->  audio/mpeg
//
// Cost protection, in order: method/origin -> key present -> JSON shape -> input validation ->
// scope verification -> per-IP burst limit -> per-IP daily character cap -> per-instance global cap.
// The OpenAI key is read from process.env only and never leaves this file. Request text is never logged.
import { VOICE_IDS, SCOPES, SPEED_MIN, SPEED_MAX } from '../shared/constants.js'
import { readConfig, clientKey, sendError, checkMethodAndOrigin, readJsonBody } from './_lib/guard.js'
import { rateLimit, consumeDaily, refundDaily, nextResetAt } from './_lib/limiter.js'
import { isSampleText, isPreviewText } from './_lib/sample.js'

const OPENAI_URL = 'https://api.openai.com/v1/audio/speech'

export default async function handler(req, res) {
  if (!checkMethodAndOrigin(req, res, 'POST')) return
  const cfg = readConfig()
  if (!cfg.aiEnabled) {
    return sendError(res, 503, 'ai_disabled', 'AI voices are not enabled on this deployment. Use the free browser voice.')
  }
  const body = readJsonBody(req, res)
  if (!body) return

  // ---- validation
  const { voice, scope } = body
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text) return sendError(res, 400, 'empty_text', 'No text to narrate.')
  if (text.length > cfg.ttsMaxChars) {
    return sendError(res, 413, 'text_too_long', `Text is too long (max ${cfg.ttsMaxChars} characters per request).`)
  }
  if (!VOICE_IDS.includes(voice)) return sendError(res, 400, 'bad_voice', 'Unknown voice.')
  if (!SCOPES.includes(scope)) return sendError(res, 400, 'bad_scope', 'Unknown scope.')
  let speed
  if (body.speed !== undefined) {
    // The BookVoice client never sends speed (it uses playbackRate so speed changes are instant and
    // never double-applied). Accepted only for other clients, within a sane range.
    if (typeof body.speed !== 'number' || !(body.speed >= SPEED_MIN && body.speed <= SPEED_MAX)) {
      return sendError(res, 400, 'bad_speed', `Speed must be between ${SPEED_MIN} and ${SPEED_MAX}.`)
    }
    speed = body.speed
  }
  if (scope === 'sample' && !isSampleText(text)) {
    return sendError(res, 400, 'not_sample_text', 'The "sample" scope only accepts text from the built-in sample book.')
  }
  if (scope === 'preview' && !isPreviewText(text)) {
    return sendError(res, 400, 'not_preview_text', 'The "preview" scope only accepts the preview sentence.')
  }

  // ---- limits
  const ip = clientKey(req)
  const burst = rateLimit(`tts:${ip}`, cfg.burst.tts)
  if (!burst.ok) {
    res.setHeader('Retry-After', String(burst.retryAfterSec))
    return sendError(res, 429, 'rate_limited', 'Too many requests. Please wait a moment.', { retryAfterSec: burst.retryAfterSec })
  }
  const cap = cfg.dailyChars[scope]
  const dailyKey = `chars:${scope}:${ip}`
  const daily = consumeDaily(dailyKey, text.length, cap)
  if (!daily.ok) {
    const reason =
      scope === 'book'
        ? `You've used today's free AI narration for uploaded books (${cap.toLocaleString('en-US')} characters per day).`
        : scope === 'sample'
          ? `You've used today's AI narration of the sample book (${cap.toLocaleString('en-US')} characters per day).`
          : 'Too many voice previews today.'
    return sendError(res, 429, 'daily_cap', `${reason} The free browser voice is unlimited. AI narration resets at midnight UTC.`, {
      scope,
      limit: cap,
      remaining: daily.remaining,
      resetsAt: nextResetAt(),
    })
  }
  const globalUse = consumeDaily('chars:global', text.length, cfg.globalDailyChars)
  if (!globalUse.ok) {
    refundDaily(dailyKey, text.length)
    return sendError(res, 503, 'global_cap', 'AI narration is at capacity for today on this server. Please use the browser voice or try tomorrow.', {
      resetsAt: nextResetAt(),
    })
  }
  const refund = () => {
    refundDaily(dailyKey, text.length)
    refundDaily('chars:global', text.length)
  }

  // ---- upstream
  try {
    const payload = { model: process.env.OPENAI_TTS_MODEL || 'tts-1', voice, input: text, response_format: 'mp3' }
    if (speed !== undefined) payload.speed = speed
    const upstream = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25000),
    })
    if (!upstream.ok) {
      refund() // don't charge the visitor's allowance for our upstream failure
      console.error('tts upstream status', upstream.status) // status only, never the body or the text
      if (upstream.status === 429 || upstream.status === 401 || upstream.status === 403) {
        return sendError(res, 503, 'ai_unavailable', 'AI voices are temporarily unavailable. You can use the free browser voice.')
      }
      return sendError(res, 502, 'upstream_error', 'The AI voice service returned an error. Try again, or use the browser voice.')
    }
    const audio = Buffer.from(await upstream.arrayBuffer())
    res.setHeader('Content-Type', 'audio/mpeg')
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Quota-Scope', scope)
    res.setHeader('X-Quota-Limit', String(cap))
    res.setHeader('X-Quota-Remaining', String(daily.remaining))
    res.setHeader('Access-Control-Expose-Headers', 'X-Quota-Scope, X-Quota-Limit, X-Quota-Remaining')
    return res.status(200).send(audio)
  } catch (err) {
    refund()
    console.error('tts failure', err?.name || 'error')
    return sendError(res, 504, 'upstream_timeout', 'The AI voice service did not respond in time. Try again, or use the browser voice.')
  }
}
