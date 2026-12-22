"use strict";
/* /hotel/ 조회 흐름: 첫 화면 폼 → 도시·날짜 → 조회 → 탭 전환 → 새로고침. 실제 API·외부 요청 없음.
   node scripts/test_hotel_search_flow.cjs */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(process.env.HOTEL_ROOT || path.join(__dirname, ".."));
const app = "http://hotel.test";
const NOW = new Date("2026-12-22T03:00:00Z");

async function open(browser, width, mode = "fresh") {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : 900 }, serviceWorkers: "block", locale: "ko-KR" });
  const page = await context.newPage();
  const posts = [], reads = [], errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.install({ time: NOW });
  await page.addInitScript(() => { if (location.protocol !== "about:") localStorage.setItem("hotel-guide-popup-dismissed", "2026-12-22"); });
  await context.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== app) return route.abort();
    if (url.pathname.startsWith("/api/")) {
      if (request.method() === "POST") {
        posts.push(request.postDataJSON());
        return mode === "fail" ? route.fulfill({ status: 500, json: { ok: false } })
          : route.fulfill({ json: { ok: true, status: "queued", item: { id: 1, status: "pending", requestedAt: NOW.toISOString() } } });
      }
      reads.push(url.pathname);
      if (url.pathname.endsWith("/calendar")) {
        const month = url.searchParams.get("month");
        if (mode === "fail") return route.fulfill({ status: 503, json: { ok: false } });
        const days = mode === "fresh" ? Array.from({ length: 28 }, (_, i) => ({ date: `${month}-${String(i + 1).padStart(2, "0")}`,
          rewardType: "standard", points: 80000, cashKrw: 640000, valuePerPoint: 8, observedAt: "2026-12-22T00:00:00Z" })) : [];
        return route.fulfill({ json: { ok: true, days, freshness: { fresh: mode === "fresh", collected_at: mode === "fresh" ? "2026-12-22T00:00:00Z" : null } } });
      }
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname === "/assets/analytics.js") return route.fulfill({ body: "", contentType: "text/javascript" });
    let file = path.join(root, url.pathname);
    if (url.pathname.endsWith("/")) file = path.join(file, "index.html");
    return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  return { context, page, posts, reads, errors };
}
const ready = page => page.locator('#p-city option[value="Tokyo"], #p-city option[value="Seoul"]').first().waitFor({ state: "attached" });
const noOverflow = async (page, where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}: 가로 넘침`);

async function journey(browser, width) {
  const { context, page, posts, reads, errors } = await open(browser, width);
  await page.goto(`${app}/hotel/`);
  await ready(page);
  if (width < 600) {
    for (const id of ["#p-region", "#p-city", "#p-checkin", "#p-checkout", "#p-adults", "#form-points button"]) {
      const box = await page.locator(id).boundingBox();
      assert.ok(box && box.y + box.height <= 780, `${width}: ${id} 가 첫 화면 안에 있다`);
    }
  }
  assert.equal(await page.locator("#points-result").isVisible(), false, "들어오자마자 조회하지 않는다");
  assert.ok(!reads.some(url => url.endsWith("/calendar")));
  assert.equal(await page.locator(".dff-home-back").getAttribute("href"), "/");
  await noOverflow(page, `${width} 첫 화면`);

  await page.locator("#p-region").selectOption("");
  await page.locator("#p-city").selectOption("Tokyo");
  await page.locator("#p-checkin").fill("2027-02-10");
  await page.locator("#p-checkout").fill("2027-02-11");
  await page.locator("#p-adults").selectOption("3");
  await page.locator("#form-points button").press("Enter");
  await page.getByText(/2027-02-10 1박 · 09:00 KST 조회/).first().waitFor();
  assert.doesNotMatch(await page.locator("#points-result").innerText(), /D1|웹큐/, "내부 용어를 보이지 않는다");
  assert.equal(new URL(page.url()).search, "?city=Tokyo&in=2027-02-10&out=2027-02-11&adults=3");
  await noOverflow(page, `${width} 결과`);

  /* 탭을 바꿔도 도시·인원 유지, 요청 없음 */
  const before = reads.length;
  await page.locator("#tab-weekend").click();
  assert.equal(await page.locator("#w-city").inputValue(), "Tokyo");
  assert.equal(await page.locator("#w-adults").inputValue(), "3");
  const [calendar, submit] = await Promise.all(["#w-cal", "#form-weekend .panel__submit"].map(id => page.locator(id).boundingBox()));
  assert.ok(submit.y >= calendar.y + calendar.height, "날짜를 고른 다음에 조회 버튼이 온다");
  await noOverflow(page, `${width} 주말숙박권`);
  await page.locator("#tab-directory").click();
  assert.ok(await page.locator("#dir-grid .hcard").count() > 0);
  await noOverflow(page, `${width} 디렉터리`);
  await page.locator("#tab-points").click();
  assert.equal(await page.locator("#p-checkin").inputValue(), "2027-02-10");
  assert.equal(reads.length, before);

  /* 새로고침해도 조건이 남고, 조회는 다시 누를 때만 */
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.querySelector("#p-city").value === "Tokyo");
  assert.deepEqual(await page.evaluate(() => ["#p-checkin", "#p-checkout", "#p-adults"].map(id => document.querySelector(id).value)), ["2027-02-10", "2027-02-11", "3"]);
  assert.equal(await page.locator("#points-result").isVisible(), false);
  assert.deepEqual(posts, [], "12시간 안 결과는 새 요청을 만들지 않는다");

  /* 주말숙박권 링크 복원 */
  await page.goto("about:blank");
  await page.goto(`${app}/hotel/?city=Tokyo&in=2027-02-12&out=2027-02-14&adults=1#weekend`);
  await ready(page);
  await page.waitForFunction(() => document.querySelector("#w-date").value === "2027-02-12");
  assert.equal(await page.locator("#w-checkout").inputValue(), "2027-02-14");
  assert.match(await page.locator("#w-month-label").innerText(), /2027년 2월/);

  /* 요약 표는 펼칠 때 채운다 */
  await page.locator(".hero-summary summary").click();
  assert.ok(await page.locator(".hero-summary__table tbody tr").count() > 100);
  await noOverflow(page, `${width} 요약`);
  assert.deepEqual(errors, []);
  await context.close();
}

async function states(browser) {
  for (const [mode, pattern] of [["empty", /조회 요청/], ["fail", /매진이라는 뜻이 아닙니다/]]) {
    const { context, page, posts } = await open(browser, 390, mode);
    await page.goto(`${app}/hotel/`);
    await ready(page);
    await page.locator("#form-points button").click();
    await page.locator("#points-sync").getByText(pattern).waitFor();
    assert.equal(posts.length, mode === "empty" ? 1 : 0, `${mode}: 요청 수`);
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1280]) {
      await journey(browser, width);
      console.log(`${width}px: 첫 화면·조회·탭 유지·새로고침·요청 수·가로 넘침 PASS`);
    }
    await states(browser);
    console.log("미조회·조회 실패 구분 PASS");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
