/** Cloudflare Pages Functions 공통 HTTP 응답 도구. */
export function json(data, status = 200, cache = 'no-store', headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cache,
      ...headers
    }
  });
}

export function methodNotAllowed(allow = 'GET') {
  return json({ ok: false, error: 'method_not_allowed' }, 405, 'no-store', { Allow: allow });
}

/**
 * Pages Functions `onRequest` 메서드 라우터.
 * 'GET/HEAD → onRequestGet, POST → onRequestPost, 그 밖 405' 분기를 엔드포인트마다
 * 복사해 두던 것을 한 곳으로 모은다. post 를 넘기지 않으면 POST 도 405 다.
 */
export function routeHandler({ get, post }) {
  return async function onRequest({ request, env }) {
    const method = request.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD') return get({ request, env });
    if (post && method === 'POST') return post({ request, env });
    return json({ ok: false, error: 'method_not_allowed' }, 405);
  };
}

export async function readJson(request) {
  try {
    return { value: await request.json() };
  } catch (error) {
    return { response: json({ ok: false, error: 'invalid_json' }, 400) };
  }
}
