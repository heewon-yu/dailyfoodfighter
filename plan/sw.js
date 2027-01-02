// Only public files under this scope. No API calls, foreign tiles or user records.
const prefix = 'moyeo-shell-'
const version = prefix + '71cdd2ee5efb37'
const shell = JSON.parse('["/plan/","/plan/manifest.webmanifest","/plan/mark.svg","/plan/app-192.png","/plan/app-512.png","/plan/pretendard.woff2","/plan/images/photos/hong-kong.webp","/plan/assets/m-Maps-D0J3oC5T.css","/plan/assets/m-Maps-cOzV1Ipn.js","/plan/assets/m-catalog-Dxz6kL3A.js","/plan/assets/m-index-CspRHMH-.js","/plan/assets/m-index-NGm3V5Ys.css","/plan/assets/m-layers-2x-Bpkbi35X.png","/plan/assets/m-marker-icon-hN30_KVU.png","/plan/assets/m-react-BXrxkg7V.js","/plan/assets/m-rolldown-runtime-Dl_DZoUm.js"]')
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
