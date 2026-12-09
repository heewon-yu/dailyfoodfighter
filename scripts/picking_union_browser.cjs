const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.TEST_BASE;
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium", headless:true, args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--single-process"]});
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", e=>errors.push(String(e)));
  await p.route("**/*", route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  for (const width of [375, 1440]) {
    await p.setViewportSize({width,height:900});
    const loaded = p.waitForResponse(r=>r.url().endsWith("picking-data.json")&&r.ok());
    await p.goto(base+"/card/picking/");
    const payload = await (await loaded).json();
    assert.equal(payload.cards.length,118);
    await p.locator("#mtab-top5").click();
    const staticTitles = await p.locator("#pick-static .pick-sheet h3").allTextContents();
    assert.equal(staticTitles.length,5);
    await p.locator("#pick-preset").click();
    await p.locator("#pick-live .pick-sheet").first().waitFor();
    const dynamicTitles = await p.locator("#pick-live .pick-sheet h3").allTextContents();
    assert.deepEqual(dynamicTitles,staticTitles);
    const staticRates = await p.locator("#pick-static .pick-sheet__rate b").allTextContents();
    const dynamicRates = await p.locator("#pick-live .pick-sheet__rate b").allTextContents();
    assert.deepEqual(dynamicRates,staticRates);
    await p.locator("input[data-cat]").evaluateAll(els=>els.forEach(el=>el.value=""));
    await p.locator("#pick-calc").click();
    assert.match(await p.locator("#pick-live").textContent(),/월 소비금액을 입력/);
    const footer = p.locator("footer a[href='/editorial-policy/']");
    assert.equal(await footer.count(),1);
    assert.deepEqual(errors,[]);
  }
  await browser.close();
  console.log("PASS Chromium: 375/1440px, real form, static/live TOP5+rates, zero state, footer, no JS errors");
})().catch(e=>{console.error(e);process.exit(1)});
