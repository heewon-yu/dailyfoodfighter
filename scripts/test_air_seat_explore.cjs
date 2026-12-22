"use strict";
/* /air/ 좌석 탐색 흐름: 첫 화면 조건 → 달력 → 월·방향 전환 → 상태 구분 → 뒤로가기.
   모든 응답은 고정 데이터다. 운영 서버·외부로는 요청하지 않는다.
   node scripts/test_air_seat_explore.cjs */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(process.env.AIR_ROOT || path.join(__dirname, ".."));
const app = "http://air.test";
const NOW = new Date("2026-12-22T03:00:00Z");           // 12:00 KST
const FRESH = "2026-12-22T00:00:00Z";                   // 3시간 전
const OLD = "2026-12-18T15:05:00Z";                     // 12.19 00:05 KST
const row = (origin, destination, date, status, collected_at, cabin = "business") => ({
  program: "KE_SKYPASS", origin, destination, departure_date: date, cabin, status, collected_at
});
const items = [
  row("ICN", "DPS", "2027-01-05", "unavailable", FRESH),
  row("ICN", "DPS", "2027-02-02", "available", FRESH),
  row("ICN", "DPS", "2027-02-03", "unavailable", FRESH),
  row("ICN", "DPS", "2027-02-04", "unknown", FRESH),
  row("ICN", "DPS", "2027-03-02", "available", OLD),
  row("ICN", "DPS", "2027-03-03", "unavailable", OLD),
  row("ICN", "DPS", "2027-04-02", "unknown", null),
  row("DPS", "ICN", "2027-02-09", "available", FRESH),
  row("DPS", "ICN", "2027-03-09", "unavailable", OLD)
];
const months = ["2027-01", "2027-02", "2027-03", "2027-04"];
const scope = month => `origin=ICN&destination=DPS&month=${month}&cabin=business`;

async function open(browser, width, { refresh = "queued", dataFail = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : 900 }, serviceWorkers: "block", locale: "ko-KR" });
  const page = await context.newPage();
  const posts = [], api = [], files = [], errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.install({ time: NOW });
  await page.addInitScript(() => {
    const hide = document.createElement("style");
    hide.textContent = "#air-pop{display:none!important}";
    document.addEventListener("DOMContentLoaded", () => document.head.append(hide));
  });
  await context.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== app) return route.abort();
    if (url.pathname.startsWith("/api/")) {
      api.push(`${request.method()} ${url.pathname}`);
      if (url.pathname.endsWith("/refresh-request")) {
        if (request.method() === "POST") posts.push(request.postDataJSON());
        return refresh === "fail" ? route.fulfill({ status: 500, json: { ok: false } })
          : route.fulfill({ json: { ok: true, status: refresh, item: { id: 1, status: "pending" } } });
      }
      if (url.pathname.endsWith("/changes")) return route.fulfill({ json: { ok: true, scopes: [] } });
      if (url.pathname.endsWith("/manifest")) return route.fulfill({ json: { ok: true, generated_at: NOW.toISOString() } });
      return route.fulfill({ status: 503, json: { ok: false } });
    }
    if (url.pathname === "/air/data/preview/index.json") return dataFail ? route.fulfill({ status: 500 }) : route.fulfill({ json: {
      mode: "production", generated_at: NOW.toISOString(), collection: { routes: ["ICN-DPS", "DPS-ICN"] },
      files: months.flatMap(month => ["southeast-asia", "europe"].map(region => ({ month, region, path: `snapshots/0123456789abcdef/${region}/${month}.json` }))) } });
    const part = url.pathname.match(/^\/air\/data\/preview\/snapshots\/\w+\/([a-z-]+)\/(\d{4}-\d{2})\.json$/);
    if (part) {
      files.push(part[1]);
      return route.fulfill({ json: { items: part[1] === "europe" ? [] : items.filter(item => item.departure_date.startsWith(part[2])) } });
    }
    if (url.pathname === "/assets/analytics.js") return route.fulfill({ body: "", contentType: "text/javascript" });
    let file = path.join(root, url.pathname);
    if (url.pathname.endsWith("/")) file = path.join(file, "index.html");
    return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  return { page, context, posts, api, files, errors };
}

const status = page => page.locator(".air-refresh");
const month = (page, value) => page.locator(`[data-focus-key="month:${value}"]`);
const noOverflow = async (page, where) => assert.ok(
  await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}: 가로 넘침`);

async function journey(browser, width) {
  const { page, context, posts, errors } = await open(browser, width);

  await page.goto(`${app}/air/`);
  const calendarLink = page.locator("#air-open-calendar");
  await page.locator('#air-month option[value="2027-02"]').waitFor({ state: "attached" });
  if (width < 600) {
    for (const id of ["#air-origin-input", "#air-destination-input", "#air-month", "#air-cabin", "#air-submit", "#air-open-calendar"]) {
      const box = await page.locator(id).boundingBox();
      assert.ok(box && box.y + box.height <= 780, `${width}: ${id} 가 첫 화면 안에 있다`);
    }
    assert.equal(await page.locator("#air-status").isVisible(), false);
    await page.locator("#air-more-toggle").press("Enter");
    assert.equal(await page.locator("#air-status").isVisible(), true, "상세 조건은 키보드로 펼친다");
    await page.locator("#air-more-toggle").press("Enter");
  }
  assert.equal(await page.locator(".dff-home-back").getAttribute("href"), "/");

  /* 검색을 누르지 않고 고른 값만으로 달력에 들어간다 */
  for (const [id, text] of [["origin", "ICN"], ["destination", "DPS"]]) {
    await page.locator(`#air-${id}-input`).fill(text);
    await page.locator(`#air-${id}-input`).press("Enter");
  }
  await page.locator("#air-month").selectOption("2027-03");
  await page.locator('#air-cabin [data-cabin="business"]').click();
  assert.ok(await page.locator("#air-destination-input").evaluate(e => e.scrollWidth <= e.clientWidth), `${width}: 공항명 잘림 없음`);
  await noOverflow(page, `${width} 검색`);
  await calendarLink.click();
  await page.locator(".calendar-grid").waitFor();
  assert.equal(new URL(page.url()).search, `?${scope("2027-03")}`);

  /* 월 띠: 있음·없음·미조회 구분 */
  assert.match(await month(page, "2027-02").innerText(), /1일/);
  assert.match(await month(page, "2027-01").innerText(), /없음/);
  assert.match(await month(page, "2027-04").innerText(), /미조회/);
  assert.match(await status(page).innerText(), /이전 조회 결과 · 2026\. 12\. 19\. 00:05 KST/, "배포 시각이 아닌 이 노선·월의 조회 시각");
  assert.match(await status(page).innerText(), /저장된 결과입니다/);

  /* 월·방향·날짜 이동은 저장된 결과만 쓰고, 월과 키보드 위치를 유지한다 */
  await month(page, "2027-02").press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.focusKey), "month:2027-02");
  assert.match(await status(page).innerText(), /최근 조회 결과[^]*12시간 내 조회 완료/);
  assert.match(await page.locator('[data-focus-key="day:2027-02-04"]').getAttribute("aria-label"), /미조회/);
  assert.match(await page.locator('[data-focus-key="day:2027-02-03"]').getAttribute("aria-label"), /좌석 없음/);
  await month(page, "2027-03").click();
  await page.locator('[data-focus-key="dir:1"]').press("Enter");
  assert.equal(new URL(page.url()).search, "?origin=DPS&destination=ICN&month=2027-03&cabin=business", "방향을 바꿔도 월·등급 유지");
  assert.equal(await page.locator('[data-focus-key="dir:1"]').getAttribute("aria-pressed"), "true");
  assert.match(await page.locator("#air-calendar-slot").innerText(), /보너스 좌석 표시가 없었습니다/);
  await month(page, "2027-02").click();
  await page.locator('[data-focus-key="day:2027-02-09"]').press("Enter");
  assert.match(await page.locator("#air-calendar-slot").innerText(), /2027\.02\.09 상세/);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.focusKey), "day:2027-02-09");
  await noOverflow(page, `${width} 달력`);
  await month(page, "2027-04").click();
  assert.match(await page.locator("#air-calendar-slot").innerText(), /미조회입니다[^]*좌석 없음과는 다릅니다/);
  assert.equal(await month(page, "2027-04").getAttribute("aria-pressed"), "true", "미조회 달에서도 월·방향을 잃지 않는다");
  assert.deepEqual(posts, [], "저장된 결과 탐색은 조회 요청을 보내지 않는다");
  assert.match(await page.locator('.air-nav a[href*="route/"], .air-nav a').first().getAttribute("href"), /month=2027-04/, "메뉴 링크도 현재 조건");

  /* 새 조회는 버튼을 눌렀을 때만 */
  await month(page, "2027-03").click();
  await page.locator("#air-cal-submit").click();
  await page.waitForFunction(() => /갱신 대기/.test(document.querySelector(".air-refresh")?.textContent));
  assert.deepEqual(posts, [{ origin: "DPS", destination: "ICN", month: "2027-03" }]);

  /* 뒤로가기: 검색하지 않고 고른 값이 남아 있고, 그 때문에 요청이 나가지 않는다 */
  await page.goBack();
  await page.locator(".air-dir").waitFor();
  assert.equal(await page.locator("#air-month").inputValue(), "2027-03");
  assert.match(await page.locator("#air-destination-input").inputValue(), /DPS/);
  assert.equal(await page.locator('#air-cabin [aria-pressed="true"]').getAttribute("data-cabin"), "business");
  await page.locator('[data-focus-key="dir:1"]').click();
  await page.locator('[data-focus-key="dir:1"][aria-pressed="true"]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get("month"), "2027-03");
  assert.equal(posts.length, 1, "뒤로가기·방향 탭은 새 요청이 아니다");
  await page.goBack();
  await page.locator('[data-focus-key="dir:0"][aria-pressed="true"]').waitFor();

  /* 왕복·노선 상세 */
  await page.goto(`${app}/air/?trip=round&${scope("2027-03")}`);
  await page.locator(".round-legs").waitFor();
  assert.match(await page.locator(".round-legs").innerText(), /조회 2026\. 12\. 19\. 00:05 KST/);
  await noOverflow(page, `${width} 왕복`);
  await page.goto(`${app}/air/route/?${scope("2027-03")}`);
  await status(page).waitFor();
  assert.match(await status(page).innerText(), /2026\. 12\. 19\. 00:05 KST/);
  await page.locator("#air-route-swap").click();
  await page.waitForFunction(() => /origin=DPS/.test(location.search) && document.querySelector(".air-refresh"));
  assert.equal(new URL(page.url()).searchParams.get("month"), "2027-03", "노선 상세도 방향 전환 시 월 유지");
  await noOverflow(page, `${width} 노선 상세`);
  assert.equal(posts.length, 1);
  assert.deepEqual(errors, []);
  await context.close();
}

async function states(browser) {
  /* 요청 실패 — 이전 결과는 남기고 실패라고 적는다 */
  let t = await open(browser, 390, { refresh: "fail" });
  await t.page.goto(`${app}/air/calendar/?${scope("2027-03")}`);
  await t.page.locator('.air-refresh[data-state="failed"]').waitFor();
  assert.match(await status(t.page).innerText(), /이전 조회 결과[^]*갱신 실패[^]*좌석이 없다는 뜻이 아닙니다/);
  assert.match(await t.page.locator('[data-focus-key="day:2027-03-02"]').getAttribute("class"), /is-available/);
  await t.context.close();

  /* 데이터 파일 실패 */
  t = await open(browser, 390, { dataFail: true });
  for (const page of ["", "calendar/", "route/"]) {
    await t.page.goto(`${app}/air/${page}?${scope("2027-03")}`);
    await t.page.getByRole("button", { name: "다시 불러오기" }).waitFor();
    assert.match(await t.page.locator(".air-empty").first().innerText(), /불러오지 못했습니다[^]*좌석이 없다는 뜻이 아닙니다/);
  }
  await t.context.close();

  /* 날짜 지정: 미조회와 좌석 없음 */
  t = await open(browser, 390);
  await t.page.goto(`${app}/air/?${scope("2027-02")}&out=2027-02-04`);
  await t.page.getByText("이 날짜는 미조회입니다").waitFor();
  await t.page.goto(`${app}/air/?${scope("2027-02")}&out=2027-02-03`);
  await t.page.getByText("예약 가능한 좌석 없음", { exact: true }).waitFor();
  assert.deepEqual(t.errors, []);
  await t.context.close();
}

/* 고른 노선의 권역만 받고, 전체 노선은 지도를 펼칠 때 받는다 */
async function loading(browser) {
  const t = await open(browser, 390);
  await t.page.goto(`${app}/air/calendar/?${scope("2027-02")}`);
  await t.page.locator(".calendar-grid").waitFor();
  assert.deepEqual([...new Set(t.files)], ["southeast-asia"]);
  assert.equal(t.files.length, months.length, "같은 파일을 두 번 받지 않는다");
  await Promise.all([t.page.waitForResponse(/\/europe\//), t.page.locator(".air-map-card__toggle").click()]);
  assert.match(await t.page.locator(".calendar-head").innerText(), /ICN[^]*DPS/);

  t.files.length = 0;
  await t.page.goto(`${app}/air/?${scope("2027-02")}`);
  await t.page.locator(".flight-card").waitFor();
  assert.deepEqual(t.files, ["southeast-asia"], "검색은 그 노선·월 파일 하나만 받는다");
  await t.context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1280]) {
      await journey(browser, width);
      console.log(`${width}px: 첫 화면·달력·월/방향 유지·키보드·뒤로가기·요청 수·가로 넘침 PASS`);
    }
    await loading(browser);
    console.log("노선별 데이터 로딩 PASS");
    await states(browser);
    console.log("최근·이전·미조회·좌석 없음·요청 실패·파일 실패 구분 PASS");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
