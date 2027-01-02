const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const base = process.argv[2] || 'http://127.0.0.1:4186/plan/'
const isLocal = new URL(base).hostname === '127.0.0.1'
const btn = (loc, name) => loc.getByRole('button', { name, exact: true })
const dialog = (p) => p.locator('dialog[open]').last()
const close = (p) => btn(dialog(p), '닫기').click()
const nav = (p, n) => p.locator('nav button').nth(n).click()
const read = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('moyeo.travel.v1')))
const checkWidth = async (p, what) => {
  const data = await p.evaluate(() => {
    const el = [...document.querySelectorAll('dialog .sheet-scroll')].at(-1)
    return [document.documentElement.scrollWidth, innerWidth, el?.scrollWidth || 0, el?.clientWidth || 0]
  })
  assert.ok(data[0] <= data[1] + 1 && data[2] <= data[3] + 1, what + ' ' + data)
}
async function scenario(b, width) {
  const ctx = await b.newContext({
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    isMobile: width < 620,
    hasTouch: width < 620,
    viewport: { width, height: width < 620 ? 844 : 960 },
  })
  const p = await ctx.newPage()
  const errors = [],
    bad = [],
    lookup = []
  p.setDefaultTimeout(9000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', (r) => {
    const u = new URL(r.url())
    if (u.hostname === 'api.fxratesapi.com') lookup.push('FX ' + r.status())
    if (u.hostname === 'routing.openstreetmap.de') lookup.push('OSRM ' + r.status())
    if (u.pathname.includes('/api/plan/food')) lookup.push('food ' + r.status())
    if (
      u.hostname === new URL(base).hostname &&
      r.status() >= 400 &&
      !(isLocal && u.pathname.includes('/api/plan/food'))
    )
      bad.push([u.pathname, r.status()])
  })
  try {
    await p.goto(base)
    await p.locator('.hero-cta').waitFor()
    await p.evaluate(() => document.fonts.ready)
    assert.equal(await p.locator('.quick button').count(), 8)
    assert.equal(await p.locator('nav button').count(), 5)
    await checkWidth(p, '홈')
    for (const index of [0, 1, 2, 3, 5, 6]) {
      await p.locator('.quick button').nth(index).click()
      if (!index) {
        const link = await dialog(p).locator('a.primary').getAttribute('href')
        assert.match(link, /icn\/hkg\/\d{6}\/\d{6}/)
      }
      await checkWidth(p, '여행 메뉴 ' + index)
      await close(p)
    }
    await btn(p, '여행지 검색').click()
    const sheet = dialog(p)
    assert.equal(await sheet.locator('.city-tiles button').count(), 23)
    await sheet.locator('input[type=search]').fill('NRT')
    await sheet.locator('.city-tiles button').first().click()
    await p.locator('.hero-title').getByText('도쿄', { exact: true }).waitFor()
    await btn(p, '맛집').click()
    await sheet.locator('.feed-item').first().waitFor()
    assert.ok((await sheet.locator('.place-row').count()) >= 3)
    await btn(sheet, '타베로그').click()
    await sheet.locator('.row-main').first().click()
    const table = await sheet.getByText('타베로그에서 메뉴와 평가 보기').getAttribute('href')
    assert.ok(table.startsWith('https://tabelog.com/tokyo/'))
    await btn(sheet, '뒤로').click()
    await close(p)
    await p.locator('.quick button').last().click()
    await sheet.locator('.rate-btn').click()
    await btn(sheet, '직접 입력').click()
    await sheet.getByLabel('직접 입력 환율').fill('900')
    await btn(sheet, '환율 적용').click()
    await sheet.getByLabel('현지 금액', { exact: true }).fill('1000')
    assert.equal(await sheet.getByLabel('원화 금액', { exact: true }).inputValue(), '9,000')
    await sheet.getByLabel('원화 금액', { exact: true }).fill('18000')
    assert.equal(await sheet.getByLabel('현지 금액', { exact: true }).inputValue(), '2,000')
    await checkWidth(p, '환율')
    await close(p)
    await p.locator('.hero-cta').click()
    await btn(sheet, '3박 4일').click()
    await btn(sheet, '변경·추가').click()
    await sheet.getByLabel('도시 추가', { exact: true }).selectOption('osaka')
    await btn(sheet, '완료').click()
    await checkWidth(p, '여행 만들기')
    await btn(sheet, '3박 4일 일정 만들기').click()
    await p.locator('.stop').first().waitFor()
    await checkWidth(p, '여행')
    let data = await read(p)
    let t = data.trips[0]
    assert.deepEqual(
      t.days.map((d) => d.city),
      ['tokyo', 'tokyo', 'osaka', 'osaka'],
    )
    assert.ok(t.days[2].note.includes('이동'))
    await p.locator('.stop .row-main').first().click()
    await sheet.getByLabel('예약 시간 고정').fill('13:30')
    await btn(sheet, '일정 저장').click()
    await p.locator('.timeline-options button').last().click()
    await btn(sheet, '여행 전체').click()
    await btn(sheet, '최적 동선 계산').click()
    await btn(sheet, '동선 적용').click()
    assert.equal((await read(p)).trips[0].days[0].visits[0].time, '13:30')
    await btn(p, 'Google 지도 길찾기').click()
    assert.ok(
      (await sheet.locator('a').first().getAttribute('href')).startsWith(
        'https://www.google.com/maps/dir/',
      ),
    )
    await close(p)
    await btn(p, '장소 추가').click()
    await btn(sheet, '직접 추가').click()
    await sheet.getByLabel('장소 이름').fill('내 예약 식당')
    await btn(sheet, '일정 저장').click()
    assert.equal((await read(p)).trips[0].days[0].visits.at(-1).name, '내 예약 식당')
    await p.locator('.trip-tools button').first().click()
    await sheet.locator('input[type=checkbox]').first().check()
    await close(p)
    await nav(p, 3)
    await btn(p, '지출 기록').click()
    await sheet.getByLabel('현지 금액', { exact: true }).fill('1000')
    await btn(sheet, '9,000원 기록하기').click()
    await p.locator('.expense-row').first().waitFor()
    await p.locator('.rate-btn').click()
    await btn(sheet, '실시간 조회').click()
    await btn(sheet, '환율 적용').click()
    await p.reload()
    await p.getByText('지금까지 쓴 돈').waitFor()
    await checkWidth(p, '가계부')
    assert.equal(await p.locator('.total-box h2').innerText(), '9,000원')
    data = await read(p)
    assert.equal(data.trips[0].expenses[0].rate, 9)
    assert.ok(data.trips[0].checklist[0].done)
    assert.ok(!data.manual.JPY)
    await nav(p, 1)
    await p.locator('.leaflet-marker-icon').first().waitFor()
    await checkWidth(p, '지도')
    await btn(p, '일정 보기').click()
    await p.locator('.leaflet-overlay-pane path').first().waitFor()
    await nav(p, 0)
    await btn(p, '다크 모드').click()
    await p.reload()
    await p.locator('.hero').waitFor()
    assert.equal(await p.locator('html').getAttribute('data-theme'), 'dark')
    assert.deepEqual(errors, [])
    assert.deepEqual(bad, [])
    console.log(
      'PASS ' +
        width +
        'px · home, guides, Tokyo, Tabelog, manual rate, 3N4D multi-city, lock, directions, edit, 9,000 KRW snapshot, map, dark mode · ' +
        lookup.join(', '),
    )
  } catch (error) {
    console.error('ERROR', width, errors, bad)
    if (process.env.QA_DIR)
      await p.screenshot({ path: process.env.QA_DIR + '/failure' + width + '.png' })
    throw error
  } finally {
    await ctx.close()
  }
}
;(async () => {
  const b = await chromium.launch()
  try {
    for (const w of (process.env.WIDTHS || '390,1360').split(',').map(Number)) await scenario(b, w)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
