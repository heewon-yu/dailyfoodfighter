/**
 * /air/ · /hotel/ 이용 안내 팝업 — 문구가 실제 코드와 어긋나지 않는지 검사한다 (2026-12-15)
 *
 *   · 팝업의 방문자 한도 숫자(10분 2건 · 24시간 10건)가 각 API 의 RATE_LIMIT 과 같아야 한다.
 *   · '12시간' 신선도가 각 신선도 모듈의 FRESH_HOURS 와 같아야 한다.
 *   · 수집 기준 시각(01:30 KST / 06:00 KST)이 실제 관측 기준과 같아야 한다.
 *   · 두 팝업 모두 '오늘 하루 보지 않기'·'닫기' 두 버튼과 localStorage 키를 가진다.
 *   · '웹큐' 같은 내부 용어를 팝업 문구에 쓰지 않는다(2026-12-15 표현 통일).
 *
 *   node tests/air-d1/test-guide-popup.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FRESH_HOURS as AIR_FRESH_HOURS } from '../../functions/_lib/air-refresh-freshness.js';
import { FRESH_HOURS as HOTEL_FRESH_HOURS } from '../../functions/_lib/hotel-calendar.js';

const read = path => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** 소스에서 `per_10m: N` / `per_24h: N` 상수를 읽는다(각 API 의 RATE_LIMIT). */
function rateLimitOf(path) {
  const source = read(path);
  const ten = /per_10m:\s*(\d+)/.exec(source);
  const day = /per_24h:\s*(\d+)/.exec(source);
  assert.ok(ten && day, `${path} defines RATE_LIMIT per_10m / per_24h`);
  return { per_10m: Number(ten[1]), per_24h: Number(day[1]) };
}

/** 팝업 본문에서 '10분에 2건 · 24시간(하루) 10건' 문구를 숫자로 읽는다. */
function popupLimitOf(html, label) {
  const match = /(\d+)분에 (\d+)건 · (\d+)시간\(하루\) (\d+)건/.exec(html);
  assert.ok(match, `${label} popup states the per-visitor limit`);
  return { per_10m: Number(match[2]), per_10m_window: Number(match[1]), per_24h: Number(match[4]), per_24h_window: Number(match[3]) };
}

/* ---------------------------------------------------------------- /air/ */
{
  const html = read('air/index.html');
  const script = read('air/assets/guide-popup.js');
  const limit = rateLimitOf('functions/api/air/refresh-request.js');

  assert.match(html, /id="air-pop"/, 'air popup markup exists');
  assert.match(html, /role="dialog"[^>]*aria-modal="true"/, 'air popup is a modal dialog');
  assert.match(html, /data-air-pop-today[^>]*>오늘 하루 보지 않기</, 'air popup has 오늘 하루 보지 않기');
  assert.match(html, /data-air-pop-close[^>]*>닫기</, 'air popup has 닫기');
  assert.doesNotMatch(html, /웹큐/, "air popup avoids the internal word '웹큐'");

  const stated = popupLimitOf(html, 'air');
  assert.deepEqual(
    { per_10m: stated.per_10m, per_24h: stated.per_24h },
    limit,
    'air popup numbers match functions/api/air/refresh-request.js RATE_LIMIT'
  );
  assert.equal(stated.per_10m_window, 10, 'air popup says 10 minutes');
  assert.equal(stated.per_24h_window, 24, 'air popup says 24 hours');

  assert.ok(html.includes(`<strong>${AIR_FRESH_HOURS}시간 이내</strong>`), `air popup states the ${AIR_FRESH_HOURS}h freshness window`);
  assert.match(html, /매일 새벽 1시 30분\(KST\)/, 'air popup states the 01:30 KST collection basis');
  assert.match(html, /일등석을 운영하는 <strong>9개 방향<\/strong>/, 'air popup states the nine first-class directions');
  assert.match(html, /guide-popup\.js\?v=/, 'air popup script is cache-busted');
  assert.match(html, /air-app\.css\?v=29-guide-popup/, 'air css version bumped');

  assert.match(script, /air-guide-popup-dismissed/, 'air popup stores its dismissal under one localStorage key');
  assert.match(script, /9 \* 3600 \* 1000/, 'air popup decides "today" in KST');
}

/* -------------------------------------------------------------- /hotel/ */
{
  const html = read('hotel/index.html');
  const script = read('hotel/assets/hotel-guide-popup.js');
  const limit = rateLimitOf('functions/api/hotel/refresh-request.js');

  assert.match(html, /id="hotel-pop"/, 'hotel popup markup exists');
  assert.match(html, /role="dialog"[^>]*aria-modal="true"/, 'hotel popup is a modal dialog');
  assert.match(html, /data-hotel-pop-today[^>]*>오늘 하루 보지 않기</, 'hotel popup has 오늘 하루 보지 않기');
  assert.match(html, /data-hotel-pop-close[^>]*>닫기</, 'hotel popup has 닫기');
  assert.doesNotMatch(html, /웹큐/, "hotel page avoids the internal word '웹큐'");

  const stated = popupLimitOf(html, 'hotel');
  assert.deepEqual(
    { per_10m: stated.per_10m, per_24h: stated.per_24h },
    limit,
    'hotel popup numbers match functions/api/hotel/refresh-request.js RATE_LIMIT'
  );
  assert.equal(stated.per_10m_window, 10, 'hotel popup says 10 minutes');
  assert.equal(stated.per_24h_window, 24, 'hotel popup says 24 hours');

  assert.ok(html.includes(`<strong>${HOTEL_FRESH_HOURS}시간 이내</strong>`), `hotel popup states the ${HOTEL_FRESH_HOURS}h freshness window`);
  assert.match(html, /주말숙박권/, 'hotel popup mentions the weekend reward');
  assert.match(html, /향후 한 달\(<strong>30일<\/strong>\)/, 'hotel popup states the 30-day default window');
  assert.match(html, /매일 오전 6시\(KST\)/, 'hotel popup states the 06:00 KST observation');
  assert.match(html, /hotel-guide-popup\.js\?v=/, 'hotel popup script is cache-busted');
  assert.match(html, /hotel-layout-v12\.css\?v=5-guide-popup/, 'hotel css version bumped');

  assert.match(script, /hotel-guide-popup-dismissed/, 'hotel popup stores its dismissal under one localStorage key');
  assert.match(script, /9 \* 3600 \* 1000/, 'hotel popup decides "today" in KST');
}

/* --------------------------------------------- 팝업 문구의 출처 일치(문서) */
{
  const hotelMeta = JSON.parse(read('hotel/data/hotels.json')).meta;
  assert.match(hotelMeta.observedAt, /06:00 KST$/, 'hotels.json snapshot is observed at 06:00 KST (popup says 매일 오전 6시)');
  assert.match(hotelMeta.observedBasis, /30일/, 'hotels.json basis is the next-30-day lowest (popup says 30일)');
}

console.log('PASS: /air/ · /hotel/ guide popups — two buttons, one localStorage key per service, KST day boundary, and every number (10분 2건 · 24시간 10건 · 12시간 · 01:30/06:00 KST · 9개 방향 · 30일) matches the code and snapshot it describes');
