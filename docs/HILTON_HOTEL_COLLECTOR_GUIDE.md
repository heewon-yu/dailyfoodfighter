# 힐튼포숙지도 수집 가이드 — 403 없이 hilton.com에서 포인트·숙박권을 읽어 오는 실제 동선과 코드

`dailyfoodfighter.com/hotel/`(힐튼포숙지도)의 데이터가 어떻게 만들어졌는지, 그리고 나중에 D1 실시간 조회로 넘어갈 때 무엇을 어떤 규격으로 넣으면 되는지를 한 문서로 정리한 인계서다.

- 대상 호텔: **Waldorf Astoria · Conrad · LXR**(힐튼 하이엔드 3브랜드) 디렉터리 124건 = 영업 중 **119곳**
- 수집 방식: **비로그인 브라우저 사람 동선**. 서버·스크립트 직접 요청은 Akamai가 403으로 막는다(2절).
- 현재 배포 데이터: 디렉터리에서 판독한 **영업 중 119곳 전수** 스냅샷(2026-11-27 14:41·15:39 KST · 미관측 0) + 마스터 119곳
- 검증 기록: [`docs/hilton/measurement-2026-11-27.md`](hilton/measurement-2026-11-27.md) · 스크린샷 [`docs/hilton/screens/`](hilton/screens/)
- 코드: [`hotel/scripts/`](../hotel/scripts/) (빌드 2개 + 브라우저 판독 스니펫 3개 + **파이썬 원샷 수집기 `collect_locations.py`**)

---

## 0. 한눈에

| 항목 | 결론 |
|---|---|
| `curl`/직링크 | **403** — 본문 `Hilton Page Reference Code`, `/graphql/customer`는 `{"errors":[{"code":403,"message":"Forbidden"}]}` |
| 브라우저 최초 진입(홈·예약 딥링크 직행) | **403** `Something went wrong`(Reference No.) — 세션·쿠키 없이 `/book/`로 바로 들어가면 막힘 |
| 브랜드 디렉터리 `/en/locations/{brand}/` | **정상**. `Use Points` 체크만 하면 카드마다 `포인트 + Standard/Premium 라벨`이 그대로 나온다 |
| 호텔 상세 `/en/hotels/{7자리코드}/` → Check rooms & prices → Use Points & Money → More Rates | **정상**. 캡차 없이 15회 이상 연속 조회 가능 |
| 확보 규모 | 3개 디렉터리 **8페이지 로드 = 124건**(WA 3p · Conrad 3p · LXR 2p) → 영업 중 **119곳 전수**. 1차는 4페이지 80곳, 2차에서 잔여 4페이지 44장을 더 읽었다 |
| 주말숙박권 판정 | **More Rates(2단계) 안의 `Standard Room Reward` / `Premium Room Rewards` 텍스트**만이 정답. 1단계 객실 목록의 포인트 숫자로는 구분 불가 |
| robots.txt | `/book/`·`/find-hotels/`·`/search/` **Disallow(User-agent: \*)**, `/locations/`·`/en/hotels/`는 허용 |
| 현재 운영 결정 | **안전형** — 디렉터리(허용 경로) 요약 + 날짜 지정은 공식 링크/사람 조회. `/book/` **대량 자동 수집 금지** |

---

## 1. 왜 403인가 (Akamai)

hilton.com은 Akamai 봇 관리 뒤에 있다. 같은 URL이라도 **누가 어떤 상태로 요청했는지**로 갈린다.

| 접근 | 결과 (2026-11-27 실측) |
|---|---|
| `curl https://www.hilton.com/en/` | 403 — HTML 본문 `Hilton Page Reference Code` (Ref. `27.a772cd17.…`) |
| `curl /en/hotels/selcici-conrad-seoul/` · `/book/reservation/rooms/` · `/en/locations/…` | 모두 403 |
| `curl -X POST /graphql/customer` | 403 JSON `{"errors":[{"code":403,"message":"Forbidden","client-IP":"32.185.176.117"}]}` |
| `curl /graphql` · `/sitemap.xml` | 200이지만 본문 7바이트 `Success` 스텁(내용 없음) |
| `curl /robots.txt` | 200 정상 |
| 브라우저로 홈·예약 딥링크 **첫 진입** | 403 `Something went wrong`(Reference No.) |
| 브라우저로 **호텔 상세 → 예약 화면** 동선 | 정상, 15회 이상 연속 조회에도 차단·캡차 없음 |
| 쿠키 배너 | 최초 1회 `Reject All Cookies` → `Confirm My Choices` 처리 필요 |

**원인 정리**
1. Akamai 센서(쿠키·JS 챌린지·헤더 지문)를 통과한 브라우저 세션만 통과한다. `curl`은 서명이 없어 즉시 차단.
2. 쿠키가 없는 세션에서 `/book/…`으로 **직행**하면 "예약 흐름을 시작한 적 없는 손님"으로 보고 차단한다. 호텔 페이지에서 출발해 쿠키를 받은 뒤 이동하면 통과한다.
3. GraphQL(`/graphql/customer`, operation `getShopAvail`·`getRoomRates`) 직접 호출도 같은 이유로 403.

> 결론: **서버사이드 자동 수집은 이 구조에서 불가능**하다. 자동화하려면 실제 브라우저 세션(쿠키 + Akamai 센서)이 필요하고, 그건 사람 동선을 흉내 내는 것이므로 아래 4절의 수집 범위 제한(허용 경로만)과 함께 판단해야 한다.

---

## 2. 403 없이 가져오는 두 동선

### 2-1. 대량(요약) — 브랜드 디렉터리 + `Use Points`

디렉터리 URL(robots 허용 경로):

```
https://www.hilton.com/en/locations/waldorf-astoria/
https://www.hilton.com/en/locations/conrad-hotels/
https://www.hilton.com/en/locations/lxr-hotels/
```

절차(사람이 직접 하는 조작):

1. 위 URL을 연다. 최초 1회 쿠키 배너를 처리한다(`Reject All Cookies` → `Confirm My Choices`).
2. 상단 **`Use Points` 체크박스**를 켠다. → 카드마다 `From* 140,000 Points/night` + **`Standard Room Reward` 또는 `Premium Room Rewards`** 라벨이 붙는다.
3. 페이지당 **20곳**. 페이지 이동은 하단 페이지네이션. 브랜드별 규모: **Waldorf 45(3p) · Conrad 58(3p) · LXR 21(2p) = 124건 / 8페이지**.
4. DevTools 콘솔에 [`hotel/scripts/browser/locations_use_points.js`](../hotel/scripts/browser/locations_use_points.js)를 붙여 판독 결과를 JSON으로 복사한다.

실측 결과(2026-11-27):

- 1차 **4페이지(80장)로 80곳**, 2차 잔여 **4페이지(44장)** 판독 → 디렉터리 124건 전수 확인. 영업 중 **119곳 전부 관측**(미관측 0)
- 1차 80곳 집계는 **Standard 68 · Premium만 7 · Sold Out 2 · 포인트 없음(현금만) 1 · 개관예정 2**. 2차까지 합친 현재 집계는 **Standard 104 · Premium만 11 · Sold Out 3 · 포인트 없음 1**(개관예정·레지던스 제외)
- Premium만 있는 곳: Waldorf Shanghai on the Bund 298,000 / Ho'olei 606,000 / Conrad Shenzhen 127,000 / Conrad Altay Hemu 204,000 / Ka La'i Waikiki 222,000 / Beach Village at The Del 446,000 / Shore House at The Del 320,000
- Sold Out: Susona Bodrum, Sandblu Santorini / 현금만: Gajoen Tokyo / 개관예정: Conrad Bangkok Sukhumvit Queen's Park, Conrad Kuala Lumpur

**주의: 이 값은 "향후 30일 현재 재고 기준 최저"**다. 페이지에 `*Points are based on current availability over the next 30 days…`라고 명시돼 있고, **특정 날짜의 값이 아니다**. 그래서 앱 카드에도 `향후 30일 최저`라고 쓰고, 날짜별 실제 값은 `공식 날짜 조회`로 넘긴다.

### 2-2. 단건(날짜 지정) — 호텔 상세 → Check rooms & prices → More Rates

```
1) https://www.hilton.com/en/hotels/{7자리코드}/          ← 여기서 쿠키를 받는 것이 핵심
2) 체크인/체크아웃·인원 지정 → "Check rooms & prices"      ← /book/reservation/rooms/ 로 이동
3) "Use Points & Money" 체크                              ← 객실마다 "Pay with Points: N per night" 표시
4) 한 객실의 "More Rates"                                 ← /book/reservation/rates/ (Step 2 of 3 Select a Rate)
5) "Points & Money" 칸의 "Standard Room Reward / Premium Room Rewards" + "N Points per night" 판독
```

URL 패턴(코드만 알면 슬러그는 몰라도 된다 — `/en/hotels/{code}/`가 정식 슬러그로 302된다):

```
https://www.hilton.com/en/hotels/{code}/
https://www.hilton.com/en/book/reservation/rooms/?ctyhocn={CODE}&arrivalDate=YYYY-MM-DD&departureDate=YYYY-MM-DD&redeemPts=true&room1NumAdults=2&displayCurrency=KRW
```

실측(콘래드 서울 `SELCICI`, 2026-12-15~16, 성인 2):

| 항목 | 값 |
|---|---|
| 포인트 | 1 King Bed Deluxe **Standard Room Reward · 80,000** / Premium 객실 174,000·181,000·188,000 |
| 현금(세금 포함, KRW) | Flexible 638,000 / Honors 625,240 / Advance 577,071 / Honors AP **548,218** / Breakfast 715,000 / Honors 조식 702,240 / AP 조식 654,071 / Honors AP 조식 621,368 / Sweeten 669,900 |
| 1포인트 가치 | 638,000÷80,000 = **₩7.98** · Honors AP 기준 548,218÷80,000 = **₩6.85** |
| 화면 문구 | `Prices include all taxes and fees in South Korean Won.` · `Sign in to pay with Points`(비로그인) |

대조 케이스(같은 날짜, 다른 호텔): 콘래드 도쿄 `TYOCICI`는 **Premium Room Rewards 293,000만** 있고 Standard가 없다 → **숙박권 사용 불가**. 월도프 아스토리아 방콕 `BKKWAWA` 2026-12-19(토)~20(일)은 주말인데도 **Standard 85,000** → 사용 가능.

### 2-3. 동선을 지키는 규칙

- **쿠키 배너를 먼저** 처리한다. 배너가 떠 있으면 체크박스 클릭이 먹히지 않는 경우가 있다.
- 페이지 전환은 **1~3초 간격**으로. 초 단위로 몰아치지 않는다(정상 동선 기준 캡차는 한 번도 나오지 않았다).
- **같은 세션 유지**. 새 탭/새 프로필에서 `/book/`으로 직행하면 다시 403이다.
- 예약 화면(`/book/…`) 딥링크는 **세션에 "Your stay" 문맥이 없을 때만** 쿼리의 날짜를 그대로 쓴다. 호텔 페이지에서 이미 날짜를 잡은 세션이면 그 stay로 덮어쓴다(2026-11-27 관측) → 날짜를 바꾸려면 `Edit stay`를 쓰거나 새 세션에서 호텔 페이지부터.
- 현금가를 원화로 보려면 **`Select currency` → `KRW - South Korean Won`**. 그러면 환율표 없이 원화 금액이 그대로 나온다(2026-11-27 확인).

---

## 3. 판독 함정

| # | 함정 | 정확한 처리 |
|---|---|---|
| 1 | **1단계 객실 목록의 포인트에는 라벨이 없다** — Deluxe 80,000과 Premium 객실 174,000이 똑같이 `Pay with Points: N per night`로만 보인다 | 객실별로 **More Rates → 2단계**로 들어가 `Standard Room Reward` / `Premium Room Rewards` 텍스트를 읽는다 |
| 2 | 디렉터리 카드는 **포인트 모드와 현금 모드가 배타적** — `Use Points`를 켜면 가격 자리가 포인트로 바뀌고 현금이 사라진다 | 같은 페이지에서 **토글 2회**(현금 1회 판독 → Use Points 켜고 포인트 1회 판독). 재로드 불필요 |
| 3 | 포인트 재고가 없는 호텔은 포인트 모드에서도 **현금가가 남는다**(Gajoen Tokyo `¥96,991`) | `Points/night`가 없는데 금액이 있으면 **"포인트 없음(현금만)"**, `Sold Out` 문구가 있으면 **재고 없음**으로 구분 |
| 4 | Sold Out은 카드 안 **별도 문단** | `Sold Out` 존재 + 포인트 없음 → `SOLD_OUT` |
| 5 | 세금 포함 여부 | 요금 화면의 `Prices include all taxes and fees in {통화}.` 문구를 **taxIncluded 플래그**로 저장. 이 문구가 없는 화면은 세금 포함으로 단정하지 않는다 |
| 6 | "From*" 최저가는 **가장 싼 요금제**(예: Honors AP)이고, `Flexible`은 더 비싸다 | 계산기에서는 사용자가 실제로 낼 요금제를 넣는다. 앱 카드의 `최저 현금가`는 최저 요금제 기준임을 표시 |
| 7 | 디렉터리 값은 **향후 30일 최저**, 날짜 지정 값이 아니다 | 문구를 그대로 노출하고 날짜 조회로 유도(`observedBasis` 필드) |
| 8 | **호텔 코드** — 디렉터리 카드의 링크 href는 슬러그(`/en/hotels/itmolol-roku-kyoto/`)이고, 코드는 카드 컨테이너에 있다 | `li[data-testid="hotel-card-ITMOLOL"]` → `data-testid`에서 7자리 코드. 요금 화면(`/rates/`)은 `ctyhocn` 쿼리를 잃으므로 코드는 1단계 URL/마스터에서 가져와 붙인다 |
| 9 | 이름 표기 차이 — `&`/`and`, 콤마, 브랜드 접미사 | `build_hotel_data.py`의 `norm()`으로 정규화 후 `(브랜드, 이름)` 매칭, 실패 시 prefix 매칭 |
| 10 | 비로그인 상태 | 포인트·현금·라벨은 다 보이지만 예약은 `Sign in to pay with Points` → 화면에 `signInRequired`로 남긴다 |
| 11 | 제외 유형 | HGV(휴가지 소유)·올인클루시브(Conrad Tulum, WA Riviera Maya)는 Standard가 있어도 숙박권 사용 불가 → 마스터에 `excluded`/`caution` 플래그 |

---

## 4. 실제 작동 코드

### 4-1. 디렉터리 판독 — `hotel/scripts/browser/locations_use_points.js`

핵심은 두 가지다: 카드 컨테이너의 `data-testid`에서 코드를, 카드 텍스트 줄에서 포인트·라벨을 읽는다.

```js
const CARD = 'li[data-testid^="hotel-card-"]';

const rows = [...document.querySelectorAll(CARD)].map((li) => {
  const code = li.getAttribute('data-testid').replace('hotel-card-', '').toUpperCase();
  const link = li.querySelector('a[href*="/en/hotels/"]');
  const lines = li.innerText.split('\n').map((s) => s.trim()).filter(Boolean);

  const pIdx = lines.findIndex((l) => /^Points\/night$/i.test(l));
  const points = pIdx > 0 ? Number(lines[pIdx - 1].replace(/[^\d]/g, '')) : null;
  const reward = lines.find((l) => /^(Standard Room Reward|Premium Room Rewards)$/i.test(l)) || null;

  const fIdx = lines.findIndex((l) => /^From\*$/i.test(l));
  const cashText = fIdx >= 0 ? lines[fIdx + 1] : null;

  return {
    code,
    name: link.innerText.split('\n')[0].trim(),
    points,
    reward,
    standard: reward === 'Standard Room Reward',
    premiumOnly: reward === 'Premium Room Rewards',
    cashAmount: points === null && cashText ? Number(cashText.replace(/[^\d]/g, '')) : null,
    soldOut: lines.includes('Sold Out')
  };
});
```

검증: 2026-11-27 15:2x KST, LXR 1페이지 20장 전부 코드·포인트·라벨 판독. 현금 모드(Use Points 해제) Waldorf 1페이지 20장에서 `OSAWAWA ¥80,627` 등 판독값이 기존 관측 샘플과 일치.

### 4-2. 객실 목록(1단계) — `hotel/scripts/browser/rooms_page.js`

```js
const pts = li.innerText.match(/Pay with Points:\s*([\d,]+)\s*per night/i);   // 라벨 없음
const quick = [...li.querySelectorAll('button')].find((b) => /^Quick Book/i.test(b.innerText.trim()));
const more  = [...li.querySelectorAll('button')].find((b) => /More Rates/i.test(b.innerText));
```

- `Quick Book`은 **기준 요금제**(예: `Flexible Rate ₩638,000`), `More Rates From`은 **최저가**(`₩548,218`)다.
- `Quick Book` 버튼은 `aria-label`이 아니라 자식 텍스트로 이름이 붙는다 → `aria-label` 선택자로는 잡히지 않는다(실측).

### 4-3. 요금 상세(2단계) — `hotel/scripts/browser/rates_page.js`

```js
// "Standard Room Reward" 다음 1~4줄 안에 "80,000 Points per night"
const rewards = [];
lines.forEach((line, i) => {
  if (/^(Standard Room Reward|Premium Room Rewards)$/.test(line)) {
    const ptsLine = lines.slice(i, i + 4).find((x) => /^[\d,]+ Points per night$/.test(x));
    rewards.push({ label: line, points: ptsLine ? Number(ptsLine.replace(/[^\d]/g, '')) : null });
  }
});

const standardAvailable = rewards.some((r) => r.label === 'Standard Room Reward');
const premiumOnly       = !standardAvailable && rewards.some((r) => r.label === 'Premium Room Rewards');
```

판정 규칙

| rewards | 의미 | 주말숙박권 |
|---|---|---|
| `Standard Room Reward` 있음 | Standard 재고 열림 | **사용 가능** |
| `Premium Room Rewards`만 | Premium만 열림 | 사용 불가 |
| 비어 있음 | 이 날짜 포인트 재고 없음 | 사용 불가 |

검증: 콘래드 서울 2026-12-15~16 · 1 King Bed Deluxe → `Standard Room Reward 80,000`, 현금 9개 요금제(최저 ₩548,218), `Prices include all taxes and fees in South Korean Won.`, `Sign in to pay with Points` → **₩6.85/P** 계산 일치.

### 4-4. 파이썬 원샷 수집기 — `hotel/scripts/collect_locations.py` (사람 손 없이 8페이지)

사람이 DevTools 콘솔에 스니펫을 붙이던 4-1~4-3을 **파이썬(Playwright) 한 번 실행**으로 대체한 버전이다.
수집 → 관측 JSON → `build_hotel_data.py` → `hotel/data/hotels.json` 까지 **파이썬만으로** 이어진다.
(Akamai 때문에 브라우저는 여전히 필요하다 — 아래 '왜 실제 Chrome인가'를 지킨다.)

```bash
# 0) 실제 Chrome을 CDP로 띄운다 (headed · 번들 Chromium/headless 금지)
open -na "Google Chrome" --args --remote-debugging-port=9222 --user-data-dir="$HOME/.hilton-chrome"
curl -s http://127.0.0.1:9222/json/version | head -c 120

# 1) 오프라인 자기검증(브라우저·네트워크 불필요) — 카드 판독 13규칙
python3 hotel/scripts/collect_locations.py --self-test

# 2) 8페이지 수집 (Waldorf 3 + Conrad 3 + LXR 2)
python3 hotel/scripts/collect_locations.py --attach http://127.0.0.1:9222 \
  --out hotel/scripts/data/observed_locations.json \
  --merge-existing hotel/scripts/data/observed_sample.json

# 3) 앱 데이터 빌드
python3 hotel/scripts/build_hotel_data.py --observed hotel/scripts/data/observed_locations.json
```

| 옵션 | 뜻 |
|---|---|
| `--attach http://127.0.0.1:9222` | **권장.** 사람이 한 번 열어 둔 실제 Chrome에 붙는다(쿠키·Akamai 센서 재사용) |
| `--launch` | 스크립트가 직접 실제 Chrome(`channel="chrome"`, headed)을 띄운다. 첫 실행에서 쿠키 배너 자동 처리 |
| `--brands waldorf-astoria conrad-hotels lxr-hotels` | 일부 브랜드만 |
| `--max-pages 3` | 브랜드당 최대 페이지(기본 3) |
| `--sleep 3` | 페이지·조작 사이 간격(초) |
| `--out` | 결과 JSON(기본 `data/observed_locations.json`) |
| `--merge-existing` | 기존 관측 JSON — 이번에 못 읽은 호텔 레코드를 유지(미관측 0 유지) |

**페이지 1장에서 하는 일 (재로드 없음)**

1. `Select currency` → **KRW - South Korean Won** (네이티브 `select`면 `select_option`, 아니면 버튼→검색→옵션 클릭)
2. **현금 모드** 판독 — `Use Points` 가 꺼진 상태의 `From*` 다음 줄(₩638,000)
3. **`Use Points` 체크** → 1.2~1.8초 대기 → **포인트 모드** 판독(`Points/night` 앞 줄 + `Standard Room Reward`/`Premium Room Rewards`)
4. 두 판독을 **카드 코드(`data-testid="hotel-card-XXXXXXX"`)** 로 합친다 → `rewardType` 결정
5. `rel=next`/`Next` 클릭 → 다음 페이지. 카드가 0장이면 즉시 중단

**중단 규칙(그 자리에서 멈추는 것이 맞다)**

| 감지 | 행동 |
|---|---|
| 문서 응답 401/403/429 | `Halt("HTTP_403")` — 즉시 중단, 받은 페이지까지 저장, exit 3 |
| `Something went wrong` · `Reference No.` · `Access Denied` · `Pardon Our Interruption` · 캡차 문구 | `Halt("BLOCKED_PAGE")` — 즉시 중단 |
| 카드 0장(`PAGE_EMPTY`) | 그 페이지에서 중단(구조 변경·차단) |

중단 뒤에는 **재시도하지 않는다.** 45~60분 뒤 새 세션으로 1페이지만 시험하고, 캡차는 우회하지 않고 사람에게 넘긴다.

**출력 규격** — `observed_sample.json` 과 같은 레코드 모양이라 `--merge-existing` 로 그대로 이어 쓸 수 있다.

```json
{ "meta": { "collectedAt": "2026-11-27T17:00:00+09:00", "method": "실제 Chrome(CDP) · /en/locations/ · Select currency=KRW · Use Points",
            "pages": [{"brand":"wa","page":1,"cards":20,"kept":19,"currency":"South Korean Won"}], "halted": null },
  "records": [{ "name":"Conrad Seoul","brand":"co","code":"SELCICI","points":80000,"rewardType":"STANDARD",
                "cashAmount":638000,"cashCurrency":"KRW","cashBasis":"디렉터리 최저 현금가(…KRW 표시로 판독)",
                "observedAt":"2026-11-27T17:00:00+09:00","observedAtLabel":"2026-11-27 17:00 KST" }] }
```

> 판독 규칙은 4-1 스니펫과 동일하며 `--self-test` 가 오프라인으로 검증한다:
> 포인트 모드의 `From*` 는 현금가가 아니고(`Points/night` 가 뒤따르면 건너뜀), 라벨이 없으면 저장하지 않으며,
> `Sold Out` 은 `SOLD_OUT`, 포인트 없이 금액만 있으면 `NO_POINTS` 다.
>
> `hotel/scripts/test_collect_locations.py` 는 가짜 디렉터리 HTML을 로컬 서버로 띄워
> **현금 판독 → Use Points 토글 → 포인트 판독 → 다음 페이지 → 병합 → 파싱**을 실제 Chromium으로 확인한다
> (`python3 -m playwright install chromium` 필요).

**왜 실제 Chrome인가 (Akamai)** — 1절 실측 그대로다. `curl`·직링크·번들 Chromium·headless 는
`Hilton Page Reference Code` 403 이고, `/book/` 직행도 세션에 stay 문맥이 없으면 403 이다.
`/en/locations/`(robots 허용)를 실제 Chrome 세션으로 2~3초 간격으로 8페이지만 읽는 것이 현재 결정과 맞는다.

### 4-5. 빌드 스크립트

```bash
# 1) 마스터(124건) 생성 — 브랜드 디렉터리 실측 목록을 RAW 테이블로 고정
python3 hotel/scripts/build_luxury.py
#   → hotel/scripts/data/hotels_luxury.json

# 2) 관측 119곳 + 마스터 → 앱 데이터
python3 hotel/scripts/build_hotel_data.py
#   → hotel/data/hotels.json  (앱이 읽는 파일)
#   → hotel/scripts/data/hotels_points_summary.json (감사용 요약)
```

`build_hotel_data.py`가 하는 일:

1. **이름 정규화 매칭** — `norm()`이 소문자·`&/and`·브랜드 접미사·콤마를 지운 뒤 `(브랜드, 이름)`으로 마스터와 관측 레코드를 잇는다. 실패하면 prefix 매칭 1건만 허용(2건 이상이면 assert로 중단).
2. **rewardType → status** — `STANDARD/PREMIUM → AVAILABLE`, `SOLD_OUT → SOLD_OUT`, `NO_POINTS/COMING_SOON → NOT_QUERIED`.
3. **원화 환산** — 관측 통화가 KRW가 아니면 `FX` 표(2026-11-27 exchangerate-api)로 곱한다. *(대안: 브라우저에서 통화를 KRW로 바꿔 읽으면 환율표 없이 원화값을 얻는다 — 2-3절)*
4. **1포인트 가치** — `valuePerPoint = cashKrw / points` (반올림 2자리).
5. **도시 집계** — 영업 중 호텔만 묶어 `cities[]`(도시별 총계·Standard 수·관측 수) 생성.
6. **제외/주의 플래그** — `CUNCICI`·`CUNWAWA`(올인클루시브) `excluded`, `OGGHOWA`(HGV 레지던스) `caution`.

### 4-6. 가치 계산식

```
1포인트 가치(원/P) = (세금 포함 현금가 − 포인트 결제 추가비용) / 필요 포인트
```

`staypoint-v3`의 calculator와 동일한 식이며, 앱(`hotel-app.js`)의 등급은 다음과 같다.

| 원/P | 판정 |
|---|---|
| ≥ 7.0 | 대박 — 포인트 결제가 확실히 유리 |
| 5.0 ~ 7.0 | 양호 — 포인트 결제 추천 |
| 3.5 ~ 5.0 | 보통 — 취향 차이 |
| < 3.5 | 현금 결제가 유리 |

숙박권(Free Night Reward)을 쓰면 **Standard Room Reward 1박의 현금가 전액**이 절약된다. 리조트피·도시세처럼 숙박권에 포함되지 않는 비용은 별도.

> 용어: 힐튼 글로벌 규정은 2022년부터 **요일 제한이 없다**. 우리 앱의 "주말숙박권(금·토·일)"은 **국내 제휴카드 발급 숙박권 기준**이므로, UI에도 그렇게 명시한다(`hotel/index.html` 2탭 안내문).

---

## 5. 데이터 구조

### 5-1. 마스터 `hotel/scripts/data/hotels_luxury.json` — 124건 / 영업 중 119곳

```json
{
  "code": "selcici", "name": "Conrad Seoul", "brand": "co",
  "brandLabel": "Conrad Hotels & Resorts", "brandShort": "Conrad",
  "city": "Seoul", "country": "South Korea", "countryCode": "KR",
  "region": "한국", "url": "https://www.hilton.com/en/hotels/selcici/",
  "status": "open", "statusLabel": "영업 중"
}
```

- 브랜드: `wa` 45 / `co` 58 / `lx` 21 (영업 중 43 / 55 / 21)
- 상태: `open` 119 · `coming_soon` 4 · `residence_only` 1
- 권역 8구분: 한국 · 일본 · 중국·동남아 · 남아시아·몰디브 · 중동·아프리카 · 유럽 · 미주 · 오세아니아·카리브

### 5-2. 관측 `hotel/scripts/data/observed_sample.json` — 영업 중 119곳 전수

```json
{ "name": "Waldorf Astoria Osaka", "brand": "wa", "points": 120000,
  "rewardType": "STANDARD", "cashAmount": 80627, "cashCurrency": "JPY",
  "cashBasis": "디렉터리 최저 현금가(향후 30일, Honors 할인 등 최저 요금)" }
```

집계: STANDARD 104 · PREMIUM 11 · SOLD_OUT 3 · COMING_SOON 2(개관예정 호텔) · NO_POINTS 1 — 영업 중 119곳 전수, 미관측 0

### 5-3. 앱 데이터 `hotel/data/hotels.json` — 124건(영업 중 119 관측) + 94 도시

`meta`(카운트·환율·관측 기준·API 설정) + `hotels[]`(**124건** = 영업 중 119 + 개관예정 4 + 레지던스 1 · 영업 중 119건은 `points`/`cashKrw`/`valuePerPoint` 채움) + `cities[]`(94개). 앱 스탯의 119·104는 `meta.counts` 기준이다.

---

## 6. D1 실시간 연동

지금은 `mode: "static"`(스냅샷)이고, D1을 붙이면 **`hotel/assets/hotel-api.js`의 한 줄**로 실시간으로 바뀐다.

### 6-0. 지금 상태 — **연결 완료 · `mode: "static"` 유지** (2026-11-27 실측)

| 항목 | 값 |
|---|---|
| D1 데이터베이스 | **`hotel-db`** · UUID **`fed061e3-2ce9-455b-bcb6-b6c754db183c`** · APAC/ICN · 2026-11-27 15:23 KST 생성 |
| Pages 바인딩 | **Production·Preview 모두 `HOTEL_DB` → `hotel-db`** (기존 `DB`·`SCALPING_KING_DB` 유지) |
| 스키마 | `functions/api/hotel/schema.sql` 그대로 적용 — `hotel_rate_observations`(PK 호텔·체크인·체크아웃·인원·객실·등급) + `hotel_master` |
| 적재 | `hotel_master` **124행**(`hotel/data/hotels.json` 전량) · `hotel_rate_observations` **5행**(SELCICI Standard/Premium, TYOCICI Premium, BKKWAWA Standard, CUNWAWA SOLD_OUT — 2026-12-15~16 실측 시드) |
| API 실측 | `GET /api/hotel/rates?…` **HTTP 200** (D1 응답) |
| 프론트 | `hotel/assets/hotel-api.js` → **`mode: "static"` 유지**(사용자 결정: 연결만 해두고 지금은 스냅샷 사용) |

> `hotel_master`에는 `status` 컬럼이 없다(code·name·brand·city·country·region·url·excluded·exclusion_note).
> 그래서 호텔의 영업 상태(칸쿤 `CUNWAWA` open 등)는 **마스터 JSON·앱 데이터**가 기준이고, D1 쪽에 맞출 값은 `excluded`·`exclusion_note` 뿐이다.
> `mode:"live"` 로 바꾸는 날에는 6-2절 3단계(관측 레코드 upsert)가 먼저다.

### 6-1. 구성

| 파일 | 역할 |
|---|---|
| `functions/api/hotel/schema.sql` | D1 테이블 정의 (`HOTEL_DB` 바인딩) |
| `functions/api/hotel/rates.js` | `GET /api/hotel/rates` — 도시·호텔·날짜로 조회, 24시간 지나면 `STALE` 강등 |
| `hotel/assets/hotel-api.js` | `HOTEL_API_CONFIG.mode` = `"static"` / `"live"` 전환점 + 응답 정규화 |
| `hotel/assets/hotel-app.js` | 화면 로직 (조회·주말 판정·가치 계산기) |

### 6-2. 전환 절차

```bash
# 1) D1 생성 + Pages 바인딩 — **완료**(2026-11-27, database hotel-db / UUID fed061e3-2ce9-455b-bcb6-b6c754db183c)
#    새 환경에서 처음부터 할 때만:
wrangler d1 create hotel-db
#   wrangler.toml / Pages 설정:  [[d1_databases]] binding = "HOTEL_DB"  database_name = "hotel-db"

# 2) 스키마 적용 — **완료**
wrangler d1 execute HOTEL_DB --file=functions/api/hotel/schema.sql --remote

# 3) 수집 레코드 upsert (PK: 호텔·체크인·체크아웃·인원·객실수·reward_type)
#    → 같은 날짜의 Standard/Premium을 두 행으로 저장한다
wrangler d1 execute HOTEL_DB --remote --command "INSERT INTO ... ON CONFLICT(...) DO UPDATE SET ..."

# 4) 프론트 전환: hotel/assets/hotel-api.js →  mode: "live"
# 5) 배포 후  GET /api/hotel/rates?city=Seoul&checkIn=2026-12-18&checkOut=2026-12-19&adults=2
```

### 6-3. 테이블 계약 (`schema.sql`)

```sql
CREATE TABLE IF NOT EXISTS hotel_rate_observations (
  hotel_code TEXT NOT NULL,      -- 7자리 대문자 (SELCICI)
  city       TEXT NOT NULL,      -- hotels.json 의 city 키 (Seoul)
  check_in   TEXT NOT NULL, check_out TEXT NOT NULL,
  adults     INTEGER NOT NULL DEFAULT 2, rooms INTEGER NOT NULL DEFAULT 1,
  currency   TEXT, cash REAL, extra REAL NOT NULL DEFAULT 0, points INTEGER,
  reward_type TEXT,              -- STANDARD | PREMIUM
  room_code  TEXT,
  status     TEXT NOT NULL,      -- AVAILABLE | SOLD_OUT | NOT_QUERIED | FAILED
  tax_included INTEGER NOT NULL DEFAULT 0,        -- 0 | 1
  conditions_matched INTEGER NOT NULL DEFAULT 0,  -- 0 | 1
  source     TEXT NOT NULL,      -- MANUAL | AUTHORIZED_API …
  observed_at TEXT NOT NULL,     -- ISO8601 (UTC)
  PRIMARY KEY (hotel_code, check_in, check_out, adults, rooms, reward_type)
);
```

설계 원칙(staypoint-v3 validator 계약 계승):
- 저장은 `AVAILABLE / SOLD_OUT / NOT_QUERIED / FAILED` 4가지. **`AVAILABLE`만 `points`·`cash`·`reward_type`을 채운다.**
- `observed_at`이 24시간을 넘으면 **API가 읽을 때 `STALE`로 강등**(`STALE_HOURS = 24`).
- `tax_included`·`conditions_matched`가 1이 아니면 레코드를 신뢰하지 않는다(세금 미포함/조건 불일치).

### 6-4. API (`rates.js`)

```
GET /api/hotel/rates?city=Seoul&checkIn=2026-12-18&checkOut=2026-12-19&adults=2
GET /api/hotel/rates?hotelCode=SELCICI&checkIn=...&checkOut=...&weekendOnly=1
```

- `weekendOnly=1`이면 **체크인이 금·토·일(KST)** 이 아니면 `400 weekend_only_fri_sat_sun`.
- 응답: `{ ok:true, source:"d1", observedAt, records:[{ hotelCode, city, checkIn, checkOut, adults, rooms, status, currency, cash, extra, points, rewardType, roomCode, taxIncluded, conditionsMatched, source, observedAt }] }`
- 바인딩이 없으면 `503 {ok:false,error:"database_unavailable"}` → 프론트는 static 스냅샷으로 계속 동작(무중단).

### 6-5. 수집 → D1 파이프라인 (앞으로)

```
[사람 브라우저 세션]
  /en/locations/{brand}/ (Use Points)          → locations_use_points.js  → 요약(80~124곳)
  /en/hotels/{code}/ → rooms → More Rates      → rooms_page.js / rates_page.js → 날짜별 정확 레코드
        │
        ▼
  hotels_luxury.json / observed_sample.json  (또는 바로 JSONL)
        │  build_hotel_data.py  (정규화·환율·가치 계산)
        ▼
  hotel/data/hotels.json   (정적 스냅샷 · 지금 서비스)
        │  (선택) 수집 레코드를 그대로 upsert
        ▼
  D1 hotel_rate_observations  →  /api/hotel/rates  →  프론트 mode:"live"
```

**`/book/` 대량 자동 수집은 하지 않는다** (7절). 사람이 조회한 결과를 레코드로 남기는 방식이 현재 결정과 맞는다.

---

## 7. robots.txt · 약관, 그리고 현재 결정

`https://www.hilton.com/robots.txt` (2026-11-27 확인):

```
User-agent: *
Disallow: /search/
Disallow: /book/
Disallow: /find-hotels/
Disallow: /guest/
Disallow: /auth/
Disallow: /confirmation/
Disallow: /personalized/
...
```

- **허용**: `/en/locations/…`(브랜드 디렉터리·Use Points 목록), `/en/hotels/{code}/`(호텔 상세)
- **금지**: `/book/…`(객실·요금·라벨이 나오는 화면), `/find-hotels/`, `/search/`

따라서 서비스는 **안전형**으로 운영한다.

| 범위 | 결정 |
|---|---|
| 디렉터리 요약(포인트·Standard/Premium 라벨) | **수록** — robots 허용 경로, 비로그인 공개 화면 |
| 날짜별 상세 요금(`/book/`) | **대량 자동 수집 금지**. 사용자가 버튼을 눌렀을 때 공식 페이지만 열어 주고, 화면에서 읽은 값은 사람이 확인·입력 |
| 자동화가 필요해질 때 | 힐튼 제휴/공식 API 등 **허가된 소스** 확보가 먼저(`AUTHORIZED_SOURCE_REQUIRED`) |

참고: 폐지한 `staypoint-v3`도 같은 이유로 실시간 힐튼 수집을 `DisabledHiltonProvider`로 막아 두었다. 이번 실측은 그 판단의 근거(403 + robots Disallow)를 그대로 확인해 준다.

---

## 8. 재현 체크리스트

- [ ] 새 브라우저 세션에서 `https://www.hilton.com/en/locations/lxr-hotels/` → 쿠키 배너 처리
- [ ] `Use Points` 체크 → 카드 20장에 `Points/night` + 라벨이 뜨는지
- [ ] `locations_use_points.js` 실행 → 20행 JSON (`code` 7자리 채워짐)
- [ ] 현금 모드로 토글 → 같은 스크립트 → `cashAmount` 채워짐
- [ ] `Select currency` = KRW → 현금가가 `₩`로 바뀌는지
- [ ] `https://www.hilton.com/en/hotels/selcici-conrad-seoul/` → `Check rooms & prices` → `Use Points & Money`
- [ ] `rooms_page.js` → 객실별 `Pay with Points`·Quick Book·More Rates
- [ ] 한 객실 `More Rates` → `rates_page.js` → `Standard Room Reward` 라벨 + `cashMin` + `valuePerPoint`
- [ ] `python3 hotel/scripts/build_luxury.py` · `build_hotel_data.py` → `hotel/data/hotels.json` 재생성(현재 배포본과 동일)

---

## 9. 파일 색인

```
docs/HILTON_HOTEL_COLLECTOR_GUIDE.md      ← 이 문서
docs/hilton/measurement-2026-11-27.md     ← 실측 원본 기록(수치·URL·차단 양상)
docs/hilton/screens/*.png                 ← 증거 스크린샷 5장
hotel/README.md                           ← 서비스 개요·D1 전환 요약
hotel/scripts/README.md                   ← 스크립트·스니펫 실행법
hotel/scripts/build_luxury.py             ← 마스터 124건 생성
hotel/scripts/build_hotel_data.py         ← 관측+마스터 → hotel/data/hotels.json
hotel/scripts/collect_locations.py          ← 파이썬 원샷 수집기(8페이지·KRW·Use Points·403 가드)
hotel/scripts/test_collect_locations.py     ← 가짜 디렉터리로 수집기 동작 검증(Chromium 필요)
hotel/scripts/browser/locations_use_points.js
hotel/scripts/browser/rooms_page.js
hotel/scripts/browser/rates_page.js
hotel/scripts/data/hotels_luxury.json
hotel/scripts/data/observed_sample.json
hotel/scripts/data/hotels_points_summary.json
hotel/data/hotels.json                    ← 앱이 실제로 읽는 데이터
functions/api/hotel/schema.sql            ← D1 스키마
functions/api/hotel/rates.js              ← GET /api/hotel/rates
hotel/assets/hotel-api.js                 ← mode: static | live
```

---

## 10. 날짜 지정(12월·1월·2월) 실측 결과 — 2026-11-27

> **2026-12-02 갱신 — 이 절의 '날짜별 자동 수집 금지' 결정은 바뀌었다.** 유희원 님이
> "마일지도처럼 웹큐 방식(24시간·쿨다운)을 도입"하라고 지시해, **사용자가 요청한 호텔·월 1건만**
> 실제 Chrome 으로 읽는 구조를 넣었다(11절). 아래 기록은 그 판단의 근거(무엇이 막혔는지)로 남긴다.

'향후 30일' 밖(2026-12 ~ 2027-02) 값을 자동 수집으로 넓힐 수 있는지 실측한 기록. **결론: 안전 경로로는 불가.**

| 시도 | 결과 |
|---|---|
| `/en/locations/waldorf-astoria/?arrivalDate=2026-12-11&departureDate=2026-12-12` | 날짜 **무시**. 버튼은 여전히 `Add dates`, 각주도 `*Prices are based on current availability over the next 30 days...`, 카드가도 30일 최저값 그대로(오사카 WA ¥80,627). |
| 디렉터리 날짜 피커(2026-12-11~12-12) | `Update` 가 **목적지 입력 전에는 비활성**. `Seoul, South Korea` 입력 후 활성 → 아래 `/en/search/` 로 이동. |
| 이동한 주소 | `https://www.hilton.com/en/search/waldorf-astoria/?query=Seoul%2C%20South%20Korea&arrivalDate=2026-12-11&departureDate=2026-12-12&flexibleDates=false&numRooms=1&numAdults=1&numChildren=0&room1ChildAges=&room1AdultAges=&specialRateTokens=&sortBy=DISTANCE&f-brandCodes=WA` |
| 그 화면의 값 | 날짜 기준 실값이 나온다. 콘래드 서울 2026-12-11~12 = **₩668,382**(Honors Discount Advance Purchase) vs 디렉터리 30일 최저 **₩512,706**(+30%). `Use Points` 체크박스·`Points: low-high` 정렬도 이 화면에 있다. |
| robots.txt | `User-agent: *` 아래 `Disallow: /search/`·`/book/`·`/find-hotels/`. → 날짜별 값이 있는 화면은 **수집 금지 경로**다. |
| 차단 양상 | 이 과정에서 403·캡차·Access Denied는 없었다(`/en/locations/`·`/en/hotels/{code}/` 모두 정상). 문제는 차단이 아니라 **robots 정책**이다. |

### 결정 (사용자 확정: 2026-11-27)
1. 데이터는 **향후 30일 최저 스냅샷 유지**. 화면에는 관측 창을 `향후 30일(2026.11.27~2026.12.27)`처럼 **날짜로 명시**한다.
2. 30일 밖 날짜는 **링크로 넘긴다**. 디렉터리 탭의 `날짜 지정`(체크인·체크아웃·성인)을 켜면
   - 카드 `공식 날짜 조회` → `https://www.hilton.com/en/book/reservation/rooms/?ctyhocn={code}&arrivalDate=…&departureDate=…&redeemPts=true&room1NumAdults=…`
   - 카드 `같은 도시 날짜 목록` → `https://www.hilton.com/en/search/{brand-slug}/?query={도시}, {국가}&arrivalDate=…&…&f-brandCodes={WA|CO|LX}` (위 실측 주소 형식 그대로)
3. 화면 문구는 짧게 유지한다(2026-11-27 사용자 지시): 상단은 '힐튼 공식 서비스가 아닌 개인 제작 참고용 비교 도구' 1줄,
   기준은 `2026.11.27 ~ 2026.12.27 (향후 30일) 이내 최저가 기준 · 매월 1일 갱신`, 스탠다드 매진·현금가 미표시는 `!` 안내 1줄.
   '매월 1일 갱신'은 `scheduled-actions/🏨-힐튼포숙지도-월간-30일-최저가-갱신` 이 지킨다(등록 필요).
4. 주말숙박권 탭은 금·토·일 전용 달력(향후 12개월)이다. 금요일은 일요일 체크아웃(2박3일)까지, 토→일·일→월은 1박.
5. `collect_locations.py --checkin/--checkout` 은 **의도적으로 미지원**(지정하면 이유를 출력하고 exit 2). 날짜별 자동 수집을 다시 시도하려면 먼저 robots·약관 판단을 새로 세울 것.

---

## 11. 월별 달력 웹큐 — 2026-12-02 구현 (마일지도 방식)

### 11-1. 무엇이 바뀌었나

2026-11-27 결정은 "날짜별 값은 robots 금지 경로(`/book/`)에만 있고 대량 수집은 하지 않는다"였다.
2026-12-02 유희원 님이 **마일지도(/air/)와 같은 웹큐 방식**을 지시해, 아래처럼 바꿨다.

| 항목 | 지금 |
|---|---|
| 수집 단위 | **사용자가 화면에서 고른 호텔 1곳 × 한 달 × 성인 N명 = 1건** (전수 사전 수집 아님) |
| 실행 위치 | 집 아이맥의 **실제 Chrome**(CDP 127.0.0.1:9224) — 힐튼 전용 프로필 `~/.hilton-chrome-stable` |
| 저장 | D1 `hotel_calendar_observations` (날짜별 포인트·세금 포함 KRW·원/P·Standard/Premium/매진) |
| 신선도 | **rolling 24시간** — 24시간 안에 확인한 호텔-월은 다시 긁지 않는다 |
| 순서 | **마일지도와 완전 독립** — 힐튼 큐에 요청이 있으면 마일지도가 돌고 있어도 바로 1건 (2026-12-02 변경) |
| 차단 시 | 힐튼 전용 30분 쿨다운(`hotel/scripts/.runtime/hilton-cooldown.json`) 후 재개 |
| robots | `/book/` 은 여전히 `Disallow` 다. **사이트가 아니라 사용자가 요청한 1건만** 읽는 범위로 제한했다. |

### 11-2. 실제 화면 (2026-12-02 실측)

```
https://www.hilton.com/en/hotels/selcici-conrad-seoul/            ← 먼저 방문(쿠키·Akamai 세션)
https://www.hilton.com/en/book/reservation/flexibledates/?ctyhocn=SELCICI
        &arrivalDate=2026-12-15&departureDate=2026-12-16&redeemPts=true&room1NumAdults=2
```

| 관찰 | 값 |
|---|---|
| 정확한 경로 | **`/en/book/reservation/flexibledates/`** — 하이픈 넣은 `flexible-dates` 는 **404** |
| 달 탭 | `role=tab`, 접근성 이름 `December 2026` … `December 2028` (25개월) |
| 탭 전환 로딩 | 누른 뒤 **모든 날짜가 `Hotel sold out for …` 자리표시자**로 보이고, 실제 가격은 **약 10~12초 뒤** 채워진다 |
| 포인트 라벨 | `Best price, January 3 through January 4, 80,000 Points per night for 1 night. Standard Room Reward. Choose room.` |
| 현금 라벨 | `December 2 through December 3, ₩574,200 average per night for 1 night. Honors Discount. Choose room.` |
| 매진 라벨 | `Hotel sold out for December 8.` (버튼 disabled) |
| 지난 날짜 | `December 1.` (disabled, 가격 없음) |
| 통화 | `Select currency` native select. 현금 모드에서 `Prices include all taxes and fees in South Korean Won.` 동시 표시 |
| 통화 환산 | KRW 미지원 호텔(2026-12-02 추가) — KRW 가 없으면 USD → EUR → JPY → GBP → 페이지 기본 통화로 현금가를 읽고, 실시간 환율(`open.er-api.com` → `frankfurter.app` 폴백, 6시간 파일 캐시)을 곱해 `cashKrw` 저장. 환율 실패 시 현금가 비움 |
| 비로그인 | 포인트·현금·라벨 모두 보인다(예약만 로그인 필요) |

### 11-3. 구성 파일

```
functions/_lib/hotel-calendar.js        자동 스키마(2테이블+인덱스)·24h 신선도·큐 요약·워커 인증
functions/api/hotel/calendar.js         GET  /api/hotel/calendar       (D1 달력)
functions/api/hotel/refresh-request.js  GET/POST /api/hotel/refresh-request (요청·상태)
functions/api/hotel/refresh-queue.js    GET/POST /api/hotel/refresh-queue   (워커 인출·보고)
functions/api/hotel/ingest.js           POST /api/hotel/ingest         (날짜별 UPSERT)
functions/api/hotel/worker-status.js    GET/POST /api/hotel/worker-status   (가동·멈춤)
hotel/scripts/hilton_calendar_collector.py   실 Chrome 한 달 판독기
hotel/scripts/hilton_queue_worker.py         힐튼 웹큐 워커(마일지도와 독립 · 전용 Chrome 프로필)
hotel/scripts/imac/                          launchd plist·실행/설치 스크립트
```

### 11-4. 큐 규칙 (마일지도와 동일)

| 단계 | 규칙 |
|---|---|
| 요청 검증 | `invalid_hotel_code` · `invalid_month` · `invalid_adults` · **`unknown_hotel`**(hotel_master) · `past_month_not_allowed` · `month_too_far`(오늘+24개월) |
| 24시간 패스 | 그 호텔-월 관측·성공 조회가 24시간 안 → `fresh_enough` (큐에 넣지 않음) |
| 중복 | pending/processing 있음 → `deduped` (부분 유니크 인덱스) |
| 실패 직후 | 30분 안 같은 요청 → `failed_cooldown` + `retry_after_seconds` |
| 워커 인출 | 30분 넘은 processing 은 pending 복구, 지난 달·없는 호텔은 조회 없이 done |
| 보고 | `failed` 는 **최대 3회 맨 뒷순위 재시도**(retry_count), 이후 failed 확정 |

### 11-5. 아이맥 설치 (한 번)

```bash
bash hotel/scripts/imac/install_hilton_worker.sh
```

- 저장소를 `~/hilton-automation` 에 처음 한 번 클론하고, 이후에는 pull 한다.
- 파이썬은 **마일지도 venv**(`~/milemap-automation/.venv-stable/bin/python`)를 그대로 쓴다(playwright 재사용).
- 설치 전 `--self-test`(92항목)와 `test_hilton_calendar_collector.py`(94개 · 포트 분리 6건 포함)를 돌려 확인한다.
- 등록 후 상태: `launchctl print gui/$(id -u)/com.hilton.queue-worker`,
  밖에서 확인: `curl https://dailyfoodfighter.com/api/hotel/worker-status`.

**마일지도와 완전 독립 (2026-12-02 유희원 님 지시).**

| 항목 | 지금 |
|---|---|
| 브라우저 프로필 | `~/.hilton-chrome-stable` (환경변수 `HILTON_CHROME_PROFILE` 우선) · 포트 `9224` 유지 |
| 마일지도 상태 | 보지 않는다 — `MILEMAP_BUSY` 대기·`schedule.lock` 차용 제거 |
| 동시 실행 | 마일지도가 크롤 중이어도 힐튼 큐가 들어오면 즉시 1건 |
| 그대로 유지 | 힐튼 전용 403·429·캡차 30분 쿨다운, 수집기·워커 코드 변경 시 자동 재시작 |

프로필을 나누므로 두 워커가 같은 Chrome 세션을 동시에 건드리지 않는다. 확인:

```bash
python3 hotel/scripts/hilton_queue_worker.py --dry-run
# → "independent": true, "browser": {"profile": "~/.hilton-chrome-stable", "cdp_ready": true}
```

마일지도 Chrome 은 `9223`, 힐튼 Chrome 은 `9224` 를 쓴다(2026-12-02 포트 분리). 다른 프로그램이
9224 를 먼저 점유하고 있으면 힐튼 Chrome 은 그 포트를 열지 못하므로, 그때만 힐튼을 다른 포트로 옮긴다:

```bash
export HILTON_CDP=http://127.0.0.1:9225    # run_hilton_worker.sh 에 넣거나 launchd EnvironmentVariables 로
```

포트를 옮길 때는 힐튼 전용 Chrome 이 이미 떠 있는지도 같이 본다. 같은 `--user-data-dir`
(`~/.hilton-chrome-stable`)로 Chrome 이 떠 있으면 새 포트로 다시 띄워도 기존 프로세스로 넘어가
CDP 포트가 열리지 않는다:

```bash
pkill -f "user-data-dir=$HOME/.hilton-chrome-stable"   # 힐튼 Chrome 만 종료 → 워커가 9224 로 다시 띄운다
```

### 11-6. 현금가 단위·통화 오류 사고와 방어 (2026-12-02)

**증상.** 콘래드 서울(`SELCICI`) `2026-12` 달력 현금가가 1박 `58,378원`·원/P `0.73` 처럼 비정상 저가로 저장됐다.

**규명(실서버·실페이지 대조).**

| 확인 | 결과 |
|---|---|
| 실페이지(KRW) 실측 | 2026-12-02 07:35 라벨 `₩574,200` ~ `₩977,533` — 사이트 자체는 정상 |
| D1 저장값과 실측 라벨의 비 | 30일 전부 **9.83585~9.83598**(일정) → 오타가 아니라 **환산 배율이 한 번 잘못 곱해진 단위 오류** |
| 발생 시점 | `70fdce4`(08:38 KST, 통화 전환·환율 환산 추가)가 아이맥에 반영된 뒤 10:00:33 KST 실행분(큐 #1). 같은 날 06:02 `hotels.json`(478,515원)은 정상 |
| 같은 코드의 해외 호텔 | `OSAWAWA`(JPY) 120,000P·1,141,777원(원/P 9.51), `BKKWAWA` 85,000P·539,475원 — **정상 환산** |
| 실 Chrome 재현 | `Select currency` JPY↔KRW 전환을 100ms 간격으로 관찰 — 전환 중엔 전 셀이 `Hotel sold out` 자리표시자(로딩)로 바뀌고 "₩ 기호 + 엔화 숫자" 혼합은 나타나지 않음 |

→ 원인은 **KRW 지원 호텔에서 통화 상태가 어긋난 순간의 판독**이다. 그 실행의 `meta.cashCurrency`·`fxRate`·
`taxCurrency` 가 어디에도 남지 않아(큐 note 는 `days=…` 뿐) 정확한 통화는 사후 확정하지 못했다 → 아래처럼 남기도록 고쳤다.

**방어(3중).**

1. **통화 3중 대조** — `Select currency` 값 · `Prices include all taxes and fees in …` 문구 · 라벨 기호/코드가 같은 통화여야 저장.
   어긋나면 2.5초 뒤 재판독 → `&displayCurrency=KRW` 로 재로드 → 그래도 어긋나면 현금가 비움(`CURRENCY-GUARD`).
2. **단가 대역 가드** — 달 전체 원/P 중앙값이 1.5원 미만·40원 초과면 현금 전부 폐기(사고값 0.63~0.94 ⇒ 폐기,
   정상 2.19~13.67 ⇒ 통과). 1박 80,000원 미만·2,000만 원 초과는 그 날짜만 폐기(`CASH-GUARD`).
3. **서버측 최종 방어**(`functions/api/hotel/ingest.js`) — 같은 대역을 ingest 에서 한 번 더 검사해
   `cashDropped` 로 돌려준다. 아이맥이 옛 코드를 들고 있어도 D1 에 저가가 들어가지 않는다.

**진단 기록.** 워커가 큐 note 에 `cur=KRW fx=1.0 …`(필요 시 `guard=cash_currency_unverified(3)`)를 남기고,
`hilton_queue_worker.py` 는 **수집기 또는 워커 코드 파일이 바뀌면 스스로 재시작**한다(깃허브 푸시만으로 5분 내 반영).

**강제 재수집(24시간 신선도 우회).** `/api/hotel/refresh-request` 는 24시간 안에 확인된 호텔-월이면
`fresh_enough` 로 끝난다. 잘못된 값을 즉시 다시 받을 때는 **수집 토큰 + `force:true`** 를 쓴다.

```bash
curl -s -X POST https://dailyfoodfighter.com/api/hotel/refresh-request \
  -H "Authorization: Bearer $(cat ~/.config/milemap/air-ingest-token)" \
  -H 'Content-Type: application/json' \
  -d '{"hotelCode":"SELCICI","month":"2026-12","adults":2,"force":true}'
# → {"ok":true,"status":"queued_force",…}  (대기·처리 중이면 'deduped')
```

토큰 없는 공개 요청은 예전 그대로다(force 무시). 재수집 없이 이미 받은 정상 라벨로 D1 만 바로 고칠 때는
`POST /api/hotel/ingest` 에 `days` 를 직접 보내면 된다(2026-12-02 12:42 KST 실페이지 라벨 = `hotel/scripts/data/calendar/live-2026-12-02-selcici.json`).
