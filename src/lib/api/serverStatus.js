// Tracks whether AI voices are available on this deployment and how much of today's allowance is left.
// Updated from GET /api/status and from the X-Quota-* headers on every /api/tts response.
import { useSyncExternalStore } from 'react'

let state = { loaded: false, aiEnabled: false, limits: null, usage: null, resetsAt: null, error: null }
const listeners = new Set()
const set = (patch) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

export const getServerStatus = () => state

let inflight = null
export function refreshServerStatus() {
  inflight = (async () => {
    try {
      const res = await fetch('/api/status', { cache: 'no-store' })
      if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) throw new Error('no api')
      const d = await res.json()
      set({ loaded: true, aiEnabled: !!d.aiEnabled, limits: d.limits, usage: d.usage, resetsAt: d.resetsAt, error: null })
    } catch {
      // e.g. `npm run dev` without the Vercel functions, or offline
      set({ loaded: true, aiEnabled: false, error: 'unreachable' })
    }
  })()
  return inflight
}
export const ensureServerStatus = () => (state.loaded ? Promise.resolve() : inflight || refreshServerStatus())

export function applyQuotaHeaders(headers) {
  const scope = headers.get('X-Quota-Scope')
  const limit = Number(headers.get('X-Quota-Limit'))
  const remaining = Number(headers.get('X-Quota-Remaining'))
  if (!scope || !Number.isFinite(limit) || !Number.isFinite(remaining)) return
  set({ usage: { ...(state.usage || {}), [scope]: limit - remaining }, limits: { ...(state.limits || {}), [scope]: limit } })
}

export function markCapReached(scope) {
  if (state.limits?.[scope] != null) set({ usage: { ...(state.usage || {}), [scope]: state.limits[scope] } })
}

export function remainingChars(scope) {
  if (!state.limits || !state.usage) return null
  return Math.max(0, (state.limits[scope] ?? 0) - (state.usage[scope] ?? 0))
}

export function useServerStatus() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}
