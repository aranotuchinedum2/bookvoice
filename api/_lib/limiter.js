// Best-effort, in-memory rate limiting and daily quotas.
//
// HONEST LIMITS: Vercel runs many short-lived function instances. This state lives in module memory,
// so it is per-instance and is lost on cold start / redeploy. It stops casual abuse and runaway
// loops, NOT a determined attacker who can rotate IPs or trigger many cold starts. The real hard
// cap on spend is an OpenAI project budget limit (see README). We never store raw IPs: callers pass
// an already-hashed key.

const store = (globalThis.__bookvoiceLimiter ??= { rate: new Map(), daily: new Map() })

export const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10)

export function nextResetAt(now = Date.now()) {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
}

function sweep(now) {
  if (store.rate.size > 5000) {
    for (const [k, arr] of store.rate) if (!arr.length || now - arr[arr.length - 1] > 120000) store.rate.delete(k)
  }
  if (store.daily.size > 20000) {
    const today = dayKey(now)
    for (const k of store.daily.keys()) if (!k.endsWith(`|${today}`)) store.daily.delete(k)
  }
}

/** Sliding-window request limiter. */
export function rateLimit(key, max, windowMs = 60000, now = Date.now()) {
  sweep(now)
  const recent = (store.rate.get(key) || []).filter((t) => now - t < windowMs)
  if (recent.length >= max) {
    store.rate.set(key, recent)
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000)) }
  }
  recent.push(now)
  store.rate.set(key, recent)
  return { ok: true, retryAfterSec: 0 }
}

const dKey = (key, now) => `${key}|${dayKey(now)}`

export function dailyUsed(key, now = Date.now()) {
  return store.daily.get(dKey(key, now)) || 0
}

/** All-or-nothing: consumes `amount` only if it fits under `cap`. */
export function consumeDaily(key, amount, cap, now = Date.now()) {
  const k = dKey(key, now)
  const used = store.daily.get(k) || 0
  if (used + amount > cap) return { ok: false, used, remaining: Math.max(0, cap - used) }
  store.daily.set(k, used + amount)
  return { ok: true, used: used + amount, remaining: cap - used - amount }
}

export function refundDaily(key, amount, now = Date.now()) {
  const k = dKey(key, now)
  store.daily.set(k, Math.max(0, (store.daily.get(k) || 0) - amount))
}

/** Test helper. */
export function resetLimiter() {
  store.rate.clear()
  store.daily.clear()
}
