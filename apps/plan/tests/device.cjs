// Playwright is provisioned outside the repository. Always use a disposable profile.
const { chromium } = require('playwright')
const { mkdtemp, rm, readFile } = require('node:fs/promises')
const path = require('node:path')
const { tmpdir } = require('node:os')
const assert = require('node:assert/strict')
const url = process.argv[2] || 'http://127.0.0.1:4186/plan/'
const origin = new URL(url).origin
const errors = []
const privacy = []
const key = 'moyeo.travel.v1'
const read = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), key)
const btn = (s, name) => s.getByRole('button', { name, exact: true })
const dialog = (p) => p.locator('dialog[open]').last()
const providerCalls = new Set()
function checkRequest(r) {
  const u = new URL(r.url())
  const provider =
    u.origin === origin &&
    r.method() === 'POST' &&
    (u.pathname === '/cdn-cgi/rum' || u.pathname.startsWith('/cdn-cgi/challenge-platform/'))
  if (provider)
    providerCalls.add(u.pathname === '/cdn-cgi/rum' ? 'Cloudflare RUM' : 'Cloudflare security')
  const payload = r.url() + ' ' + (r.postData() || '')
  const secret = ['기기검증', 'MoyeoDeviceQA81294', 'moyeo.travel.v1'].some(
    (token) => payload.includes(token) || payload.includes(encodeURIComponent(token)),
  )
  if (
    secret ||
    u.pathname.includes('refresh-request') ||
    u.pathname.includes('/login') ||
    (r.method() !== 'GET' && !provider)
  )
    privacy.push([u.host, provider ? 'provider' : u.pathname, r.method(), secret])
}
const launch = async (profile) => {
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    acceptDownloads: true,
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Seoul',
    locale: 'ko-KR',
    isMobile: true,
    hasTouch: true,
  })
  const p = ctx.pages()[0] || (await ctx.newPage())
  p.setDefaultTimeout(8500)
  p.on('pageerror', (e) => errors.push(e.message))
  ctx.on('request', checkRequest)
  return { ctx, p }
}
async function main() {
  const profile = await mkdtemp(path.join(tmpdir(), 'moyeo-device-'))
  let ctx, p
  try {
    ;({ ctx, p } = await launch(profile))
    await p.goto(url)
    await p.waitForFunction(() => !!navigator.serviceWorker?.controller)
    const sw = await p.evaluate(async () => (await navigator.serviceWorker.ready).scope)
    assert.equal(sw, origin + '/plan/')
    await p.locator('.travel-card .save').first().click()
    await btn(p, '일정 만들기').first().click()
    await dialog(p).locator('summary').filter({ hasText: '여행 이름' }).click()
    await dialog(p).getByPlaceholder('홍콩 여행').fill('기기검증 · 홍콩')
    await dialog(p).getByPlaceholder('선택', { exact: true }).fill('300000')
    await dialog(p).getByPlaceholder('나, 친구').fill('나, 친구, 가족')
    await btn(dialog(p), '2박 3일 일정 만들기').click()
    await p.locator('.stop').first().waitFor()
    await p.locator('nav button').nth(3).click()
    await btn(p, '지출 기록').click()
    const entry = dialog(p)
    await btn(entry, '직접 입력').click()
    await entry.getByLabel('직접 입력 환율').fill('170')
    await entry.getByLabel('현지 금액', { exact: true }).fill('100')
    assert.equal(await entry.getByLabel('원화 금액', { exact: true }).inputValue(), '17,000')
    await entry.getByLabel('원화 금액', { exact: true }).fill('123456')
    assert.equal(await entry.getByLabel('현지 금액', { exact: true }).inputValue(), '726.21')
    await entry.getByPlaceholder(/점심 딤섬/).fill('기기검증 지출 MoyeoDeviceQA81294')
    await btn(entry, '123,456원 기록하기').click()
    await p.getByText('176,544원 남음').waitFor()
    const saved = await read(p)
    assert.equal(saved.saved.length, 1)
    assert.equal(saved.trips[0].days.length, 3)
    assert.equal(saved.trips[0].expenses[0].krw, 123456)
    assert.equal(saved.trips[0].expenses[0].rate, 170)
    assert.equal(saved.trips[0].members.length, 3)
    await btn(p, '설정').click()
    const downloaded = p.waitForEvent('download')
    await btn(dialog(p), '백업 저장').click()
    const backup = JSON.parse(await readFile(await (await downloaded).path(), 'utf8'))
    assert.deepEqual(backup, saved)
    await ctx.close()
    console.log('PASS · first visit, schedule, saved place, bidirectional money, members and backup')
    ;({ ctx, p } = await launch(profile))
    await ctx.setOffline(true)
    await p.goto(url + '#budget')
    await p.getByText('176,544원 남음').waitFor()
    assert.deepEqual(await read(p), saved)
    await p.locator('nav button').nth(2).click()
    assert.match(await p.locator('h1').innerText(), /기기검증/)
    await p.locator('.stop').first().waitFor()
    console.log('PASS · full browser restart offline, schedule and 123,456 KRW intact')
    await ctx.setOffline(false)
    await btn(p, '설정').click()
    await dialog(p)
      .locator('input[type=file]')
      .setInputFiles({
        name: 'bad.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{"version":1,"city":"bad"}'),
      })
    await p.getByText(/확인할 수 없어요/).waitFor()
    assert.deepEqual(await read(p), saved)
    await ctx.close()
    const b = await chromium.launch()
    try {
      const fresh = await b.newPage()
      fresh.context().on('request', checkRequest)
      fresh.setDefaultTimeout(9000)
      await fresh.goto(url + '#budget')
      await fresh.getByText('이번 여행의 예산은 얼마인가요?').waitFor()
      assert.equal((await read(fresh))?.trips?.length || 0, 0)
      await btn(fresh, '설정').click()
      await dialog(fresh)
        .locator('input[type=file]')
        .setInputFiles({
          name: 'moyeo.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(backup)),
        })
      await btn(dialog(fresh), '교체하고 복원').click()
      await fresh.locator('nav button').nth(3).click()
      await fresh.getByText('176,544원 남음').waitFor()
      assert.deepEqual(await read(fresh), saved)
    } finally {
      await b.close()
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(privacy, [])
    console.log(
      'PASS · invalid backup protected, new browser isolated, JSON restored, no sign-in, no app POST or test markers in URLs/bodies. Provider traffic',
      [...providerCalls],
    )
  } finally {
    if (ctx) await ctx.close()
    await rm(profile, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
