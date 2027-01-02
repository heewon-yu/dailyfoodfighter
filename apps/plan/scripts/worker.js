// Only public files under this scope. No API calls, foreign tiles or user records.
const prefix = 'moyeo-shell-'
const version = prefix + '__VERSION__'
const shell = JSON.parse('__SHELL_FILES__')
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      await cache.addAll(shell.map((path) => new Request(path, { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith(prefix) && key !== version) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const r = event.request,
    u = new URL(r.url)
  if (r.method !== 'GET' || u.origin !== self.location.origin || !u.pathname.startsWith('/plan/')) return
  const entry = u.pathname === '/plan/' || u.pathname === '/plan/index.html'
  if (
    !entry &&
    !shell.includes(u.pathname) &&
    !u.pathname.startsWith('/plan/images/photos/') &&
    !u.pathname.startsWith('/plan/food/')
  )
    return
  event.respondWith(
    (async () => {
      const cache = await caches.open(version)
      const key = entry ? '/plan/' : u.pathname
      const saved = await cache.match(key)
      if (saved && !entry && !u.pathname.startsWith('/plan/food/')) return saved
      try {
        const resp = await fetch(r)
        if (!resp.ok && saved && resp.status >= 500) return saved
        if (resp.ok && resp.type === 'basic' && !entry)
          await cache.put(key, resp.clone()).catch(() => {})
        return resp
      } catch {
        return saved || Response.error()
      }
    })(),
  )
})
