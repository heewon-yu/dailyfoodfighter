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

export async function readJson(request) {
  try {
    return { value: await request.json() };
  } catch (error) {
    return { response: json({ ok: false, error: 'invalid_json' }, 400) };
  }
}
