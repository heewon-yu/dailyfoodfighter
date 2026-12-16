/**
 * 삭제한 옛 블로그 주소가 어떤 상태로 응답하는지 고정한다 (2026-12-17).
 *
 * 배경: Cloudflare Pages는 지운 파일의 사본을 데이터센터마다 최대 7일 보관하며
 * 200 + `public, s-maxage=604800` + 커지는 `Age`로 응답한다. 존 Purge로는 지워지지 않는다.
 * 그래서 Functions 미들웨어가 그 경로를 먼저 410으로 끊는다.
 */
import assert from 'node:assert/strict';
import { onRequest, isLegacyPath } from '../functions/_middleware.js';

const GONE = [
  '/posts',
  '/posts/',
  '/posts/tomato-nutrition-benefits/',
  '/en',
  '/en/',
  '/en/posts/salmon-nutrition-benefits/',
  '/en/nutrition-calculator/',
  '/category/ingredients/',
  '/tags/tomato/',
  '/tags.html',
  '/ingredients/',
  '/ingredients.md',
  '/nutrition-calculator/',
  '/Posts/Tomato-Nutrition-Benefits/',
];

const ALIVE = [
  '/',
  '/blog/',
  '/blog/travel-tips/',
  '/air/',
  '/air/calendar/',
  '/hotel/',
  '/card/',
  '/cal/',
  '/map/',
  '/macro/',
  '/benefits/',
  '/games/',
  '/about/',
  '/privacy/',
  '/contact/',
  '/editorial-policy/',
  '/api/macro',
  '/api/air/today',
  '/benefits/api/programs',
  '/enterprise/',
  '/tags-something/',
  '/english/',
  '/eating/',
];

for (const path of GONE) assert.equal(isLegacyPath(path), true, path + ' should be gone');
for (const path of ALIVE) assert.equal(isLegacyPath(path), false, path + ' must stay alive');

const next = async () => new Response('next', { status: 200 });
const ctx = (path, method = 'GET') => ({
  request: new Request('https://unit.invalid' + path, { method }),
  next,
});

for (const path of ['/posts/tomato-nutrition-benefits/', '/en/posts/salmon-nutrition-benefits/',
  '/category/ingredients/', '/tags/tomato/', '/nutrition-calculator/']) {
  const response = onRequest(ctx(path));
  assert.equal(response.status, 410, path + ' must answer 410');
  assert.equal(response.headers.get('Cache-Control'), 'no-store, max-age=0', path + ' must not be stored');
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.match(response.headers.get('Content-Type'), /^text\/html/);
  assert.match(await response.text(), /HTTP 410/);

  const head = onRequest(ctx(path, 'HEAD'));
  assert.equal(head.status, 410);
  assert.equal(await head.text(), '');
}

for (const path of ['/blog/', '/air/', '/api/macro', '/']) {
  const response = await onRequest(ctx(path));
  assert.equal(response.status, 200, path + ' must fall through to Pages');
  assert.equal(await response.text(), 'next');
}

console.log('PASS: 옛 블로그 접두사만 410(no-store), 서비스 경로는 그대로 통과');
