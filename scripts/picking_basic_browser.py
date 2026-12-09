"""Acceptance smoke for a locally built calculator using Chromium."""
import os
from playwright.sync_api import sync_playwright

base=os.environ["TEST_BASE"]
with sync_playwright() as runner:
    browser=runner.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"])
    for width in (375, 1440):
        page=browser.new_page(viewport={"width":width,"height":900})
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.route("**/*",lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
        with page.expect_response(lambda r:"picking-data.json?v=" in r.url and r.ok):
            page.goto(base+"/card/picking/")
        page.locator("#mtab-top5").click()
        assert page.locator("#pick-form input").count()==16
        assert page.locator("#pick-catalog tbody tr").count()==118
        assert "전월실적 충족 가정" in page.locator("#mpanel-top5").inner_text()
        confirmed=page.locator('button[data-sort="confirmed"]')
        maximum=page.locator('button[data-sort="max"]')
        assert confirmed.get_attribute("aria-pressed")=="true"
        static=page.locator("#pick-static .pick-sheet h3").all_text_contents()
        rates=page.locator("#pick-static .pick-sheet__rate b").all_text_contents()
        page.locator("#pick-preset").click()
        assert page.locator("#pick-live h3").count()==6
        assert page.locator("#pick-live .pick-sheet h3").all_text_contents()==static
        assert page.locator("#pick-live .pick-sheet__rate b").all_text_contents()==rates
        maximum.click()
        assert maximum.get_attribute("aria-pressed")=="true"
        assert "최대 혜택" in page.locator("#pick-live > h3").inner_text()
        assert "바우처·숙박권·포인트" not in page.locator("#pick-live").inner_text()
        assert "바우처·숙박권·포인트" not in page.locator("#pick-static").text_content()
        for root in ("#pick-live", "#pick-static"):
            assert page.locator(root+" .pick-sheet__pros h4").all_text_contents()==["특징"]*5
            assert page.locator(root+" .pick-sheet__cons[open]").count()==0
            assert page.locator(root+" .pick-sheet__grid dt").all_text_contents().count("확정 월 혜택")==5
            assert page.locator(root+" .pick-sheet__grid dt").all_text_contents().count("최대 월 혜택")==5
            assert "연 환산 혜택" not in page.locator(root).text_content()
        max_titles=page.locator("#pick-live .pick-sheet h3").all_text_contents()
        assert max_titles!=static
        assert page.locator("#pick-live .pick-sheet__rate b").all_text_contents()!=rates
        ordered=page.locator("#pick-catalog tbody tr").evaluate_all("(rows)=>rows.filter(r=>+r.dataset.max>0).map(r=>+r.dataset.maxRate)")
        assert ordered==sorted(ordered,reverse=True)
        confirmed.click()
        assert page.locator("#pick-live .pick-sheet h3").all_text_contents()==static
        assert page.locator("#pick-live .pick-sheet__rate b").all_text_contents()==rates
        assert "보수적 기대값" not in page.locator("#mpanel-top5").inner_text()
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        page.locator("input[data-cat]").evaluate_all("(els) => els.forEach(el => el.value='')")
        page.locator("#pick-calc").click()
        assert "월 소비금액을 입력" in page.locator("#pick-live").inner_text()
        page.locator("#mtab-manual").click()
        for key,val in (("spend","12000000"),("benefit","240000"),("fee","0"),("voucher","0"),("bonus","0"),("cashback","120000")):
            page.locator("#m-"+key).fill(val)
        assert page.locator("#m-r2").inner_text() == "2.00%"
        assert page.locator("#m-r3").inner_text() == "3.00%"
        assert not errors,errors
        page.close()
    browser.close()
print("PASS Chromium 375/1440: 118 cards, compact options, static/live TOP5, zero spend, fee-free comparison and separate manual first-year cashback, no overflow")
