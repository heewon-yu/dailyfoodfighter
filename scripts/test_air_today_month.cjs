/* Run with Playwright; CHROMIUM_BIN may select a local browser executable. No live requests. */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const app = "http://milemap.test";
const checkedAt = "2026-12-11T23:40:00+09:00";
const cases = [
  ["near_term_first", "ICN", "ATL", "2026-12"],
  ["queue", "OKA", "ICN", "2027-01"],
  ["collection", "ICN", "HNL", "2027-02"]
];
function dataRow(origin, destination, month, day, cabin, status) {
  return { origin, destination, month, departure_date: month + "-" + day,
    program: "KE_SKYPASS", cabin, status, collected_at: checkedAt };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || undefined, args: ["--no-sandbox"] });
  try {
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      const errors = [], requests = [], writes = [];
      let scopeOffline = false, todayMode = "normal";
      page.on("pageerror", error => errors.push(error.message));
      await page.clock.setFixedTime(new Date("2026-12-11T15:56:00Z"));
      await page.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== app) return route.abort();
        if (req.method() !== "GET") {
          writes.push(req.method() + " " + url.pathname);
          return route.fulfill({ status: 405 });
        }
        let json;
        if (url.pathname === "/api/air/today") {
          if (todayMode === "offline") return route.fulfill({ status: 503 });
          json = { ok: true, date: "2026-12-12", items: cases.filter(([source]) => todayMode !== "empty" || source !== "queue").map(([source, origin, destination, month]) => ({
            source, origin, destination, month, checked_at: source === "queue" ? checkedAt : "2026-12-12T00:56:00+09:00", business_seen: true, first_seen: false
          })) };
        } else if (url.pathname === "/api/air/routes") {
          const scope = url.searchParams.get("scopes");
          requests.push(scope);
          const found = cases.find(([, o, d, m]) => scope === [o, d, m].join("-"));
          assert.ok(found, "must fetch just the selected route/month");
          if (scopeOffline) return route.fulfill({ status: 503 });
          const [, o, d, m] = found;
          json = { ok: true, scopes: [scope], items: [
            dataRow(o, d, m, "14", "business", "available"),
            dataRow(o, d, m, "14", "first", "available"),
            dataRow(o, d, m, "15", "business", "unavailable"),
            dataRow(o, d, m, "16", "first", "unknown"),
            dataRow("JFK", "ICN", m, "16", "first", "available")
          ] };
        } else if (url.pathname === "/api/air/manifest") {
          json = { ok: true, generated_at: checkedAt, months: [] };
        } else if (url.pathname === "/air/data/preview/index.json") {
          json = { mode: "production", generated_at: checkedAt, files: [
            { month: "2026-12", region: "north-america", path: "fixture-dec.json" },
            { month: "2027-01", region: "japan", path: "fixture-jan.json" }
          ] };
        } else if (url.pathname === "/air/data/preview/fixture-dec.json") {
          json = { items: [dataRow("ICN", "ATL", "2026-12", "14", "business", "available")] };
        } else if (url.pathname === "/air/data/preview/fixture-jan.json") {
          json = { items: [dataRow("OKA", "ICN", "2027-01", "14", "business", "available")] };
        } else if (url.pathname === "/api/air/changes") {
          json = { ok: true, scopes: [], items: [], changes: [] };
        } else if (url.pathname === "/assets/analytics.js") {
          return route.fulfill({ body: "", contentType: "text/javascript" });
        }
        if (json) return route.fulfill({ json });
        let file = path.join(root, url.pathname);
        if (url.pathname.endsWith("/")) file = path.join(file, "index.html");
        return fs.existsSync(file) && fs.statSync(file).isFile()
          ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
      });
      await page.goto(app + "/air/today/");
      const buttons = page.getByRole("button", { name: "월 전체 보기", exact: true });
      await page.locator(".air-today-subnav").waitFor();
      assert.equal(await buttons.first().isVisible(), false, "groups remain folded on entry");
      assert.match(await page.locator("#air-queue-last-success").textContent(), /23:40/);
      assert.match(await page.getByRole("link", { name: /대한항공 공식 보너스 좌석 조회/ }).getAttribute("href"), /^https:\/\/www\.koreanair\.com\/booking\/search\?bookingType=A$/);
      assert.equal(await page.locator(".air-today-subnav a").count(), 2);
      assert.equal(await page.locator("#daily-collection").count(), 0);
      assert.equal(await page.getByText("일일 증분 등 수집").count(), 0);
      assert.deepEqual(requests, [], "rendering the list must not fetch seat rows");
      for (const [i, [, origin, destination, month]] of cases.filter(([source]) => source !== "collection").entries()) {
        const group = ["near-term-first", "queue-refresh"][i];
        await page.locator(`.air-today-subnav a[href="#${group}"]`).click();
        const button = page.locator("#" + group).getByRole("button", { name: "월 전체 보기", exact: true });
        await button.click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("grid").waitFor();
        assert.equal(new URL(page.url()).pathname, "/air/today/");
        assert.match(await dialog.getByRole("heading", { level: 2 }).textContent(), /좌석 달력/);
        assert.match(await dialog.locator(".air-results-summary").textContent(), new RegExp(origin + ".*" + destination));
        assert.equal(requests.at(-1), [origin, destination, month].join("-"));
        const day = d => dialog.locator(`[role="gridcell"][aria-label^="${month}-${d} "]`);
        assert.equal(await day("14").locator(".calendar-day__mark").allTextContents().then(x => x.join("")), "PF");
        assert.match(await day("15").getAttribute("class"), /is-unavailable/);
        assert.match(await day("16").getAttribute("class"), /is-nodata/);
        await day("14").click();
        await dialog.getByRole("link", { name: /실시간 좌석 보기/ }).waitFor();
        assert.ok((await dialog.getByRole("link", { name: /실시간 좌석 보기/ }).getAttribute("href")).includes("departureDate=" + month + "-14"));
        assert.equal(await dialog.locator(".air-today-month__body").evaluate(e => e.scrollWidth > e.clientWidth), false);
        if (i % 2) await dialog.getByRole("button", { name: "닫기" }).click();
        else await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        assert.ok(await button.evaluate(e => e === document.activeElement));
      }
      assert.equal(requests.length, 2);
      await page.goto(app + "/air/today/#queue-refresh");
      await page.locator("#queue-refresh[open]").waitFor();
      await page.goto(app + "/air/today/#daily-collection");
      await page.locator("#near-term-first[open]").waitFor();
      assert.equal(await page.locator("#daily-collection").count(), 0);
      if (width === 390) {
        scopeOffline = true;
        await page.locator('.air-today-subnav a[href="#near-term-first"]').click();
        await page.locator("#near-term-first").getByRole("button", { name: "월 전체 보기", exact: true }).click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("grid").waitFor();
        assert.match(await dialog.locator(".air-inline-note").first().textContent(), /공개 스냅샷/);
        assert.deepEqual(await dialog.locator(".calendar-day__mark.cabin-p").allTextContents(), ["P", "P"]);
        await dialog.getByRole("button", { name: "닫기" }).click();
        await page.goto(app + "/air/calendar/?origin=ICN&destination=ATL&month=2026-12&data=static#air-calendar-slot");
        await page.getByRole("grid").waitFor();
        assert.match(await page.locator(".calendar-head").textContent(), /ICN.*ATL/);
        assert.match(await page.locator(".calendar-grid [aria-label^='2026-12-14 ']").getAttribute("class"), /is-available/);
      }
      // A transport failure intentionally pauses D1 for 60 seconds across navigation.
      if (scopeOffline) await page.clock.setFixedTime(new Date("2026-12-11T15:57:01Z"));
      for (const [mode, label] of [["empty", /최근 12시간 조회 결과가 아직 확인되지/], ["offline", /시각을 확인할 수 없어요/]]) {
        todayMode = mode;
        await page.goto(app + "/air/today/");
        await page.locator("#air-today-view[aria-busy=false]").waitFor();
        assert.match(await page.locator("#air-queue-last-success").textContent(), label);
      }
      assert.deepEqual(writes, []);
      assert.deepEqual(errors, []);
      console.log(`${width}px: two active lists, legacy links, P/F, empty vs unavailable, close/focus, no navigation/POST/overflow`);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
