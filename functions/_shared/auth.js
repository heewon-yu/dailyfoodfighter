import { json } from './http.js';

export function bearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** 길이와 전체 문자를 모두 비교해 토큰 접두사·길이 정보를 조기에 노출하지 않는다. */
export function constantTimeEqual(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  let mismatch = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    mismatch |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}

/**
 * 쓰기 API 공통 인증. `envNames` 순서대로 첫 토큰을 사용한다.
 * 기존 핸들러와 호환되도록 성공 시 빈 객체, 실패 시 `{ response }`를 반환한다.
 */
export function authorizeBearer(request, env, envNames) {
  const expected = envNames.map(name => env && env[name]).find(Boolean);
  if (!expected) {
    return { response: json({ ok: false, error: 'ingest_token_not_configured' }, 503) };
  }
  const provided = bearerToken(request);
  if (!provided) return { response: json({ ok: false, error: 'unauthorized' }, 401) };
  if (!constantTimeEqual(provided, expected)) {
    return { response: json({ ok: false, error: 'forbidden' }, 403) };
  }
  return {};
}
