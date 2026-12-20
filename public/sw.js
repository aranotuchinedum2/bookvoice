/* BookVoice service worker.
 *
 * Goals: installable PWA, works offline for the app shell, and NEVER serves stale HTML after a deploy.
 *  - Navigations (the HTML): network-first with cache: "no-store". The cached copy is only a fallback when
 *    the network is unreachable. Hashed asset filenames change every deploy, so fresh HTML always points at a
 *    complete, consistent version of the app.
 *  - Icons / manifest: stale-while-revalidate.
 *  - Hashed /assets/*: cache-first (filenames change every deploy, so they can never go stale).
 *  - /api/*: never touched (never cached, never intercepted).
 *  - sw.js itself is served with no-cache by vercel.json, so browsers pick up a new worker promptly.
 * Bump CACHE to evict everything on the next activation.
 */
const CACHE = 'bookvoice-shell-v3'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})

async function networkFirst(request) {
  const cache = await caches.open(CACHE)
  try {
    const fresh = await fetch(request.url, { cache: 'no-store', credentials: 'same-origin' })
    if (fresh.ok) cache.put('/', fresh.clone())
    return fresh
  } catch {
    const cached = await cache.match('/')
    return cached || new Response('BookVoice is offline and has not been opened online yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } })
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(request)
  const refresh = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone())
      return res
    })
    .catch(() => cached)
  return cached || refresh
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request))
  } else if (/^\/(icons\/|manifest\.webmanifest)/.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request))
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(request)
        if (cached) return cached
        const fresh = await fetch(request)
        if (fresh.ok) cache.put(request, fresh.clone())
        return fresh
      }),
    )
  }
})
