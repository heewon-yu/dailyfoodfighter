/**
 * 삭제한 옛 블로그 주소를 410 Gone으로 고정한다 (2026-12-17).
 *
 * 왜 필요한가
 *  Cloudflare Pages는 배포에서 지운 파일의 사본을 데이터센터마다 최대 7일간 보관하고,
 *  그 사본으로 응답할 때 `Cache-Control: public, s-maxage=604800`과 계속 커지는 `Age`를 붙여
 *  200을 돌려준다. 이 보관본은 존 캐시(zone cache)와 별개로 저장되기 때문에
 *  Purge Everything·URL purge·Development Mode 어느 것으로도 지워지지 않는다.
 *  (developers.cloudflare.com/pages/configuration/serving-pages/ — Asset retention)
 *
 *  Functions는 이 보관본보다 먼저 실행되므로, 여기서 410을 돌려주면 남은 보관본을 타지 않는다.
 *  `_redirects`는 301/302 계열만 지원해 410을 낼 수 없고, 이 경로들은 리다이렉트 없이
 *  없어진 주소로 두는 것이 사이트 방침이라(README 2026-12-16 정리 내역) 410을 쓴다.
 *
 * 범위
 *  지운 옛 글·목록 주소: /posts/, /en/, /category/, /tags/, /nutrition-calculator/
 *  살아 있는 서비스 경로(/blog/, /air/, /hotel/, /card/, /cal/, /map/, /macro/, /benefits/,
 *  /games/, /about/, /privacy/, /contact/, /editorial-policy/)는 절대 잡지 않는다.
 *  호출 범위는 루트 `_routes.json`의 include로 이 접두사들에만 한정한다.
 *
 * 되살릴 때
 *  같은 이름의 주소를 다시 쓰기로 하면 LEGACY_PREFIXES에서 그 접두사를 빼면 된다.
 */

const LEGACY_PREFIXES = [
  '/posts',
  '/en',
  '/category',
  '/tags',
  '/nutrition-calculator',
];

// 접두사로 잡기엔 넓거나 파일 하나였던 옛 주소.
const LEGACY_EXACT = [
  '/tags.html',
  '/ingredients',
  '/ingredients/',
  '/ingredients.md',
  '/en/category/',
  '/en/tags/',
];

function isLegacyPath(pathname) {
  const path = pathname.toLowerCase();
  if (LEGACY_EXACT.includes(path)) return true;
  return LEGACY_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(prefix + '/')
  );
}

const GONE_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>없어진 주소입니다 | Page gone | Everyday.zip</title>
<style>body{margin:0;background:#f5f8f6;color:#182b25;font:16px/1.65 system-ui,sans-serif}main{max-width:560px;margin:12vh auto;padding:28px}h1{font-size:2rem;line-height:1.3}a{color:#08734c}nav{display:flex;flex-wrap:wrap;gap:16px}small{color:#52645d}</style>
</head>
<body><main><small>Everyday.zip · HTTP 410</small>
<h1>없어진 주소입니다.</h1><p>이 주소의 글은 사이트 정리로 삭제되었습니다. 아래에서 현재 서비스를 찾아보세요.</p>
<nav aria-label="한국어 메뉴"><a href="/">홈</a><a href="/blog/">여행 가이드</a><a href="/air/">마일지도</a><a href="/hotel/">힐튼포숙지도</a><a href="/contact/">문의</a></nav>
<section lang="en"><h2>Gone</h2><p>This page was removed. Use the links above to reach our services.</p></section></main>
</body>
</html>
`;

const GONE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  // 보관본과 브라우저·중간 캐시가 이 응답을 저장하지 않게 한다.
  'Cache-Control': 'no-store, max-age=0',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function onRequest(context) {
  const { pathname } = new URL(context.request.url);
  if (!isLegacyPath(pathname)) return context.next();

  const method = context.request.method.toUpperCase();
  if (method === 'HEAD') {
    return new Response(null, { status: 410, headers: GONE_HEADERS });
  }
  return new Response(GONE_HTML, { status: 410, headers: GONE_HEADERS });
}

// 단위 테스트(tests/legacy-gone-410)에서 경로 판정만 따로 확인한다.
export { isLegacyPath };
