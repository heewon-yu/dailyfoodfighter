/* Everyday.zip — PWA 서비스 워커
 * 운영 원칙
 *  1) 화면(HTML)은 네트워크 우선 → 배포 직후에도 항상 새 화면이 뜬다. 실패할 때만 /offline(오프라인 안내)
 *  2) 정적 자산(CSS·JS·이미지)은 네트워크 우선 + 캐시 폴백 → 온라인에서는 늘 최신, 오프라인에서도 열린다
 *  3) 데이터(/air/data/, /hotel/data/, *.json)와 /api/ 는 캐시하지 않고 네트워크 직통 → 좌석·시세는 늘 실시간
 *  4) GET 이외 요청·다른 도메인(지도·분석·폰트)은 건드리지 않는다
 */
const CACHE_VERSION = 'zip-pwa-v2';
// Cloudflare Pages는 *.html 을 확장자 없는 주소로 308 이동시키므로 최종 주소를 쓴다
const OFFLINE_URL = '/offline';
const PRECACHE_URLS = [
  OFFLINE_URL,
  '/assets/icons/everyday-zip-relief-192.png',
  '/assets/icons/everyday-zip-relief-180.png'
];
const STATIC_CACHE_LIMIT = 80;

/* ---------- install: 오프라인 페이지 프리캐시 ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    // 하나가 실패해도 install 전체가 깨지지 않도록 개별 처리
    await Promise.all(PRECACHE_URLS.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (!res || (res.status !== 200 && res.type !== 'opaque')) return;
        // 308 리다이렉트를 따라간 응답은 그대로 저장하면 내비게이션 폴백에 쓸 수 없어서
        // 상태·헤더만 복사한 새 응답으로 저장한다
        const body = await res.blob();
        await cache.put(url, new Response(body, {
          status: 200,
          statusText: 'OK',
          headers: { 'Content-Type': res.headers.get('Content-Type') || 'text/html; charset=utf-8' }
        }));
      } catch (e) { /* 무시하고 진행 */ }
    }));
    await self.skipWaiting();
  })());
});

/* ---------- activate: 구버전 캐시 정리 ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => (key === CACHE_VERSION ? null : caches.delete(key))));
    await self.clients.claim();
  })());
});

/* ---------- helpers ---------- */
function isDataRequest(url) {
  return url.pathname.startsWith('/air/data/') ||
    url.pathname.startsWith('/hotel/data/') ||
    url.pathname.startsWith('/map/data/') ||
    url.pathname.startsWith('/macro/data/') ||
    url.pathname.startsWith('/card/data/') ||
    url.pathname.endsWith('.json');
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const keep = new Set(PRECACHE_URLS);
  // 오프라인 페이지·아이콘은 절대 지우지 않는다
  const removable = keys.filter((k) => !keep.has(new URL(k.url).pathname));
  const excess = keys.length - maxEntries;
  await Promise.all(removable.slice(0, excess).map((req) => cache.delete(req)));
}

function isCacheable(response) {
  return response && response.status === 200 && (response.type === 'basic' || response.type === 'default');
}

/* HTML: 네트워크 우선, 실패하면 캐시 → /offline (오프라인 안내) */
async function handleNavigation(request) {
  try {
    const path = new URL(request.url).pathname;
    const isHotelSearch = path === '/hotel/' || path === '/hotel' || path === '/hotel/index.html';
    const response = isHotelSearch ? await fetch(request, { cache: 'no-cache' }) : await fetch(request);
    if (isCacheable(response)) {
      const copy = response.clone();
      caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
    }
    return response;
  } catch (e) {
    const cached = await caches.match(request);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response('오프라인 상태입니다. 네트워크에 연결한 뒤 다시 시도해 주세요.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

/* 정적 자산: 네트워크 우선 + 캐시 폴백 */
async function handleStatic(request) {
  try {
    const response = await fetch(request);
    if (isCacheable(response)) {
      const copy = response.clone();
      caches.open(CACHE_VERSION).then(async (cache) => {
        await cache.put(request, copy);
        await trimCache(CACHE_VERSION, STATIC_CACHE_LIMIT);
      }).catch(() => {});
    }
    return response;
  } catch (e) {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw e;
  }
}

/* 데이터·API: 캐시에 쓰지 않고 네트워크 직통 */
async function handleData(request) {
  try {
    return await fetch(request);
  } catch (e) {
    const cached = await caches.match(request);
    if (cached) return cached;
    return new Response(JSON.stringify({ error: 'offline' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }
}

/* ---------- fetch ---------- */
self.addEventListener('fetch', (event) => {
  const request = event.request;

  // GET 이외(POST·PUT 등)는 손대지 않는다
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 다른 도메인(지도 타일·분석 스크립트 등)은 브라우저 기본 동작에 맡긴다
  if (url.origin !== self.location.origin) return;

  // /api/ 는 항상 네트워크 (Cloudflare Functions 응답을 캐시하면 안 된다)
  if (url.pathname.startsWith('/api/') || url.pathname.includes('/api/')) return;

  // Cloudflare 내부 경로도 건드리지 않는다
  if (url.pathname.startsWith('/cdn-cgi/')) return;

  // 서비스 워커·매니페스트 자체는 캐시 대상에서 제외
  if (url.pathname === '/sw.js' || url.pathname === '/manifest.webmanifest') return;

  // only-if-cached 는 same-origin 요청에서만 허용된다
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;

  if (isDataRequest(url)) {
    event.respondWith(handleData(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  event.respondWith(handleStatic(request));
});

/* 새로 배포된 서비스 워커로 즉시 전환 */
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
