// GET /api/status -> whether AI voices are available here, the limits, and this visitor's usage today.
// Lets the UI default to the browser voice when no key is configured, and show remaining allowance.
import { readConfig, clientKey, sendError, checkMethodAndOrigin } from './_lib/guard.js'
import { dailyUsed, rateLimit, nextResetAt } from './_lib/limiter.js'

export default function handler(req, res) {
  if (!checkMethodAndOrigin(req, res, 'GET')) return
  const cfg = readConfig()
  const ip = clientKey(req)
  const rl = rateLimit(`status:${ip}`, cfg.burst.status)
  if (!rl.ok) return sendError(res, 429, 'rate_limited', 'Too many requests.')
  const used = (scope) => dailyUsed(`chars:${scope}:${ip}`)
  res.setHeader('Cache-Control', 'no-store')
  return res.status(200).json({
    aiEnabled: cfg.aiEnabled,
    resetsAt: nextResetAt(),
    limits: { book: cfg.dailyChars.book, sample: cfg.dailyChars.sample, preview: cfg.dailyChars.preview, summaries: cfg.dailySummaries },
    usage: {
      book: used('book'),
      sample: used('sample'),
      preview: used('preview'),
      summaries: dailyUsed(`summaries:${ip}`),
    },
  })
}
