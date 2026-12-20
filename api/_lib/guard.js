// Shared request guards for the API functions. NEVER log request bodies (book text) from here or anywhere else.
import crypto from 'node:crypto'
import { DEFAULT_LIMITS } from '../../shared/constants.js'

const num = (v, d) => {
  const n = Number(v)
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d
}

/** Reads limits from env (with the defaults from shared/constants.js). Evaluated per request so tests can change env. */
export function readConfig(env = process.env) {
  const d = DEFAULT_LIMITS
  return {
    aiEnabled: Boolean(env.OPENAI_API_KEY) && env.AI_VOICES_ENABLED !== 'false',
    ttsMaxChars: num(env.TTS_MAX_CHARS, d.ttsMaxChars),
    summaryMaxChars: num(env.SUMMARY_MAX_CHARS, d.summaryMaxChars),
    burst: {
      tts: num(env.TTS_BURST_PER_MIN, d.burstPerMinute.tts),
      summary: num(env.SUMMARY_BURST_PER_MIN, d.burstPerMinute.summary),
      status: d.burstPerMinute.status,
    },
    dailyChars: {
      book: num(env.TTS_DAILY_CHARS, d.dailyChars.book),
      sample: num(env.SAMPLE_DAILY_CHARS, d.dailyChars.sample),
      preview: num(env.PREVIEW_DAILY_CHARS, d.dailyChars.preview),
    },
    dailySummaries: num(env.SUMMARY_DAILY_COUNT, d.dailySummaries),
    globalDailyChars: num(env.GLOBAL_DAILY_CHARS, d.globalDailyChars),
  }
}

/** Hashed client key. Vercel sets x-real-ip / overwrites x-forwarded-for, so these can't be spoofed by the caller there. */
export function clientKey(req) {
  const h = req.headers || {}
  const raw =
    h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown'
  return crypto.createHash('sha256').update(String(raw)).digest('hex').slice(0, 20)
}

export function sendError(res, status, code, message, extra = {}) {
  res.setHeader('Cache-Control', 'no-store')
  return res.status(status).json({ error: { code, message, ...extra } })
}

/** Returns true if the request may proceed; otherwise a response has already been sent. */
export function checkMethodAndOrigin(req, res, method) {
  if (req.method !== method) {
    res.setHeader('Allow', method)
    sendError(res, 405, 'method_not_allowed', `Use ${method}.`)
    return false
  }
  // Browsers always send Origin on cross-origin POSTs. Reject other sites using our endpoint from a page.
  const origin = req.headers?.origin
  if (origin) {
    const host = req.headers['x-forwarded-host'] || req.headers.host
    let originHost = ''
    try {
      originHost = new URL(origin).host
    } catch {
      /* invalid origin header */
    }
    if (originHost !== host) {
      sendError(res, 403, 'bad_origin', 'Cross-origin requests are not allowed.')
      return false
    }
  }
  return true
}

/** Parses a JSON body (Vercel pre-parses it when Content-Type is JSON). Returns null after sending an error. */
export function readJsonBody(req, res) {
  const type = String(req.headers?.['content-type'] || '')
  if (!type.includes('application/json')) {
    sendError(res, 415, 'unsupported_media_type', 'Send JSON with Content-Type: application/json.')
    return null
  }
  const len = Number(req.headers?.['content-length'] || 0)
  if (len > 64 * 1024) {
    sendError(res, 413, 'too_large', 'Request body is too large.')
    return null
  }
  let body = req.body
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body)
    } catch {
      body = null
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    sendError(res, 400, 'bad_json', 'Request body must be a JSON object.')
    return null
  }
  return body
}
