# hotel/scripts — 힐튼포숙지도 데이터 생성·수집 도구

힐튼포숙지도(`/hotel/`)의 데이터는 **비로그인 브라우저로 hilton.com 공개 화면을 읽어** 만든다.
`curl`·직링크·번들 Chromium·headless는 Akamai가 403(`Hilton Page Reference Code`)으로 막는다.
자세한 배경·판독 함정·D1 연동은 [`docs/HILTON_HOTEL_COLLECTOR_GUIDE.md`](../../docs/HILTON_HOTEL_COLLECTOR_GUIDE.md) 참고.

## 구성

```
scripts/
  collect_locations.py          ★ 파이썬 원샷 수집기 — /en/locations/ 8페이지 자동 순회
                                  (Select currency=KRW · Use Points 토글 · 403/캡차 즉시 중단)
  daily_locations_update.py    매일 전수 검증 후 정적 JSON 커밋·푸시(LLM/API 호출 없음 · 실행 전 git pull)
  repair_cash_collision.py     현금가=포인트 오염 레코드를 직전 정상 커밋 현금가로 복원(2026-11-28 사고 복구)
  test_collect_locations.py     가짜 디렉터리 HTML로 수집 동작 검증(실제 Chromium 필요)
  test_daily_locations_update.py 일일 갱신의 부분수집·이전결과 잔류 차단 테스트
  build_luxury.py               마스터 124건(영업 중 119) 생성 — 브랜드 디렉터리 실측 목록(RAW 테이블)
  build_hotel_data.py           관측 JSON + 마스터 → hotel/data/hotels.json (앱 데이터)
  data/
    hotels_luxury.json          마스터(코드·이름·브랜드·도시·국가·권역·상태)
    observed_sample.json        디렉터리 관측 영업 중 119곳 전수(포인트·Standard/Premium·현금·통화)
    observed_locations.json     collect_locations.py 출력(생성물, 필요할 때 커밋)
    hotels_points_summary.json  관측 요약(감사용, build_hotel_data.py가 함께 갱신)
  browser/
    locations_use_points.js     /en/locations/{brand}/ 카드 20장 판독 (사람이 콘솔에서 실행하는 버전)
    rooms_page.js               /book/reservation/rooms/ 객실별 포인트·Quick Book·More Rates
    rates_page.js               /book/reservation/rates/ Standard/Premium 라벨·현금·원/P
```

## 파이썬만으로 끝까지 (권장 · 2026-11-28 추가)

```bash
# 0) 실제 Chrome을 CDP로 띄운다 (headed · 이 세션의 쿠키·Akamai 센서를 그대로 쓴다)
open -na "Google Chrome" --args --remote-debugging-port=9222 --user-data-dir="$HOME/.hilton-chrome"

# 1) 오프라인 자기검증 (브라우저·네트워크 불필요)
python3 hotel/scripts/collect_locations.py --self-test

# 2) 8페이지 수집 (Waldorf 3 + Conrad 3 + LXR 2) — 페이지당 1회 로드 · 2~3초 간격
python3 hotel/scripts/collect_locations.py --attach http://127.0.0.1:9222 \
  --out hotel/scripts/data/observed_locations.json \
  --merge-existing hotel/scripts/data/observed_sample.json

# 3) 앱 데이터 빌드 (파이썬만)
python3 hotel/scripts/build_hotel_data.py --observed hotel/scripts/data/observed_locations.json

# 4) 확인 — counts {'open':119,'standard':104,'premium':11,'other':4} · hotels 124(영업 중 119 관측 + 개관예정·레지던스 5) · cities 94
python3 -c "import json;d=json.load(open('hotel/data/hotels.json'));print(d['meta']['counts'],len(d['hotels']),len(d['cities']))"
```

- `--launch` 를 주면 스크립트가 직접 실제 Chrome(`channel="chrome"`, headed)을 띄우고 쿠키 배너를 자동 처리한다.
- `--brands waldorf-astoria conrad-hotels lxr-hotels` / `--max-pages 3` / `--sleep 3` 로 범위·간격을 조절한다.
- 결과 JSON은 `observed_sample.json` 과 같은 레코드 모양이라 `--merge-existing` 으로 **이번에 못 읽은 호텔을 유지**한다.

### 중단 규칙 (여기서 멈추는 것이 정답)

| 감지 | 행동 |
|---|---|
| 문서 응답 401/403/429 | 즉시 중단 · 받은 페이지까지 저장 · exit 3 |
| `Something went wrong` · `Reference No.` · `Access Denied` · `Pardon Our Interruption` · 캡차 문구 | 즉시 중단(`BLOCKED_PAGE`) |
| 카드 0장 | 그 페이지에서 중단(`PAGE_EMPTY`) |

중단 뒤 재시도 금지 → 45~60분 뒤 새 세션으로 1페이지만 시험. **캡차는 우회하지 않고 사람에게 넘긴다.**

## 매일 자동 갱신(LLM·Codex 토큰 없음)

`daily_locations_update.py`를 사용자 Mac의 `LaunchAgent`에서 하루 한 번 실행한다.
ChatGPT 예약이나 AI API는 호출하지 않으며, 실제 Chrome과 Python/Git만 사용한다.

```bash
python3 hotel/scripts/daily_locations_update.py \
  --runtime-dir "$HOME/Library/Application Support/DailyFoodFighter Hilton Collector/runtime"
```

실행 순서: 잠금 → **`git pull --ff-only origin main`(최신 수집기 코드로 시작)** → `--self-test` → 수집 → 검증 → 빌드 → 커밋·푸시.
작업트리에 미커밋 변경이 있거나 `main` 이 아니거나 fast-forward 가 안 되면 그 자리에서 `UpdateError` 로 멈추고
파일·원격을 건드리지 않는다(`last-status.json` 에 원인 기록).

다음 조건을 모두 만족할 때만 `main`에 커밋·푸시한다.

1. 브랜드 디렉터리 8페이지를 모두 읽음
2. 마스터의 영업 중 호텔 119곳이 모두 이번 실행 시각으로 관측됨
3. 401/403/429·캡차·구조 변경·브랜드 오류가 없음
4. 빌드 후 영업 중 119곳에 미관측 레코드가 없음
5. **현금가가 포인트와 같은 레코드가 0건**(`|cashAmount - points| < 10` → 즉시 실패)
6. **포인트가 읽힌 호텔의 90% 이상에서 현금가도 읽힘**(전면 미판독 스냅숏 배포 방지)
7. 변경 파일이 정적 JSON 세 개와 생성된 `hotel/index.html`(초기 HTML 요약 표·폴백 날짜)로만 제한됨
   — 스냅숏을 빌드한 뒤 `scripts/hotel_static_summary.py` 를 같은 클론에서 실행해 같은 커밋에 넣는다.

실패하면 이전 정상 JSON과 GitHub를 유지하고 `last-status.json`에 원인을 기록한다.
일별 원본은 Git 저장소 밖 `runtime/snapshots/YYYY-MM-DD.json`에 보존한다.

### 수집기가 지키는 판독 규칙

1. 카드 코드는 `li[data-testid="hotel-card-XXXXXXX"]` 에서 읽는다(슬러그가 바뀌어도 안정적).
2. 포인트 모드의 `From* 140,000 / Points/night` 는 **현금가가 아니다** — 뒤에 `Points/night` 가 오는 `From*` 는 건너뛴다.
3. **현금가는 `Use Points` 를 끈 뒤 카드가 실제로 현금 표기로 다시 그려진 것을 확인하고서만 읽는다.**
   - 모든 카드에서 `Points/night` 가 사라지고 통화 표기(또는 `Sold Out`)가 보일 때까지 기다린다(`CASH_MODE_WAIT_MS`, 기본 20초).
   - 끝까지 바뀌지 않는 페이지는 현금가를 **비워 둔다** — 포인트 숫자를 현금가로 쓰지 않는다.
   - 통화 표기 없이 숫자만 있는 값은 화면의 통화 안내가 확인된 경우에만 인정한다.
4. `Standard Room Reward` / `Premium Room Rewards` 텍스트만 등급 근거다. 라벨이 없으면 그 카드는 **저장하지 않는다**(추정 금지).
5. `Sold Out` → `SOLD_OUT`, 포인트 없이 금액만 → `NO_POINTS`.
6. 통화는 금액에 붙은 기호·코드(₩·$·€·¥·KRW …)를 우선하고, 숫자만 있을 때 화면의
   `Prices include all taxes and fees in …` 문구로 판단한다.
7. 카드 텍스트가 사진 캐러셀 카운터(`1 / 12`)로 시작하면 호텔명에서 뺀다.

`--self-test` 가 위 규칙을 오프라인으로 검증하고, `test_collect_locations.py` 가
**현금 판독 → Use Points 토글 → 포인트 판독 → 다음 페이지 → 병합 → 파싱**을 실제 Chromium으로 확인한다.
Use Points 해제 직후 카드가 늦게 바뀌는 경우(`delayed`)와 끝까지 안 바뀌는 경우(`stuck`)도 회귀 시나리오로 들어 있다.

### 2026-11-28 현금가 오염(#28)과 복구

`33e5175` 자동 수집이 `Use Points` 해제 직후 포인트 숫자를 현금가로 읽어 **58곳이 `cashAmount == points`(1.0원/P)** 로 저장됐다.
수집기·검증 가드를 고친 뒤, 이미 배포된 스냅숏은 직전 정상 커밋의 현금가로 되돌린다.

```bash
python3 hotel/scripts/repair_cash_collision.py --from-ref 33e5175~1 --dry-run   # 계획만
python3 hotel/scripts/repair_cash_collision.py --from-ref 33e5175~1             # 복원 + 빌드 + 0건 확인
```

복원 레코드는 `cashObservedAt`(현금가 관측 시각)과 `cashBasis`(복원 사유)를 남기고,
`meta.cashRecovered` 에 대상 58곳과 출처를 기록한다. 다음 정상 수집에서 전면 교체된다.

## 빌드

```bash
python3 hotel/scripts/build_luxury.py      # → scripts/data/hotels_luxury.json
python3 hotel/scripts/build_hotel_data.py  # → hotel/data/hotels.json
python3 hotel/scripts/build_hotel_data.py --observed scripts/data/observed_locations.json  # 새 관측으로 빌드
```

`build_hotel_data.py`는 이름을 정규화(`&`/`and`·브랜드 접미사·콤마 제거)해 마스터와 관측 레코드를 잇고,
`rewardType → status`, 통화 → 원화(`FX` 표), `valuePerPoint = cashKrw / points`, 도시 집계,
제외/주의 플래그를 계산한다. 현재 `hotel/data/hotels.json`은 이 두 스크립트의 출력과 동일하다
(단, `meta.generatedAt` 은 빌드 시각으로 갱신된다).

## 브라우저 스니펫 실행법 (사람이 콘솔에서 할 때)

스니펫은 **읽기 전용**이다. 클릭·입력은 사람이 직접 한다(체크박스·통화 선택).

1. 크롬(또는 원격 브라우저)에서 hilton.com을 연다. 쿠키 배너는 `Reject All Cookies` → `Confirm My Choices`.
2. **디렉터리(요약)**: `/en/locations/lxr-hotels/` 등 → `Use Points` 체크 → DevTools 콘솔에
   `locations_use_points.js` 붙여넣기 → `copy(JSON.stringify(window.HILTON_LOCATION_ROWS, null, 1))`
   - 현금가도 필요하면 `Use Points`를 해제하고 같은 스니펫을 한 번 더 실행한다(카드 가격 자리가 배타적).
   - `Select currency`를 `KRW - South Korean Won`으로 두면 현금가가 원화로 나온다.
3. **날짜별 단건**: `/en/hotels/{코드}/` → Check rooms & prices → `Use Points & Money` 체크
   → `rooms_page.js` (객실별 포인트) → 한 객실 `More Rates` → `rates_page.js` (Standard/Premium 라벨)

판정: `Standard Room Reward`가 있으면 숙박권 사용 가능, `Premium Room Rewards`만 있으면 불가,
라벨이 없으면 그 날짜 포인트 재고 없음.

## 하지 않는 것

- `/book/` 경로의 대량 자동 수집 (robots.txt `Disallow`, 403). 사람이 한 건씩 확인하는 조회만.
- 힐튼 계정 로그인 (전부 비로그인 공개 화면 기준).
- 캡차·Akamai 챌린지 우회(프록시 회전·헤드리스 위장 등). 막히면 멈추고 사람에게 넘긴다.

---

## 월별 달력 웹큐 (2026-12-02 추가)

`/hotel/` 카드의 **월별 달력** 버튼이 요청한 `호텔 + 월 + 성인` 1건을 **집 아이맥의 실제 Chrome**이
읽어 D1(`hotel_calendar_observations`)에 저장한다. 화면은 저장값을 달력으로 그리고,
12시간이 지났거나 없는 달은 `/api/hotel/refresh-queue` 큐에 넣고 워커가 1건씩 처리한다.

| 파일 | 역할 |
|---|---|
| `hilton_calendar_collector.py` | 한 달 판독기(실 Chrome CDP). `--self-test` 92항목 · `--once --hotel-code --month` |
| `hilton_queue_worker.py` | 웹큐 워커. **마일지도와 독립** — 큐에 요청이 있으면 바로 1건(전용 프로필 `~/.hilton-chrome-stable`). 힐튼 전용 30분 쿨다운 · **수집기·워커 코드가 바뀌면 스스로 재시작** |
| `imac/com.hilton.queue-worker.plist` | launchd 상주(KeepAlive) |
| `imac/run_hilton_worker.sh` | 실행 래퍼(마일지도 venv 의 파이썬 재사용) |
| `imac/install_hilton_worker.sh` | 클론/풀 · 자체검증 · launchd 등록 원클릭 |
| `test_hilton_calendar_collector.py` | 오프라인 테스트 94개(포트 분리 검증 포함) |
| `data/calendar/live-sample-2026-12-cash.json` | 2026-12-02 실서버 현금 라벨 샘플(회귀 테스트용) |
| `data/calendar/live-2026-12-02-selcici.json` | 2026-12-02 12:42 KST 실페이지 재판독(정상 원화) 포인트·현금 라벨 |

### 판독 규칙 (2026-12-02 실측)

```
https://www.hilton.com/en/book/reservation/flexibledates/     ← 하이픈 없는 이 경로가 정답
  ?ctyhocn=SELCICI&arrivalDate=YYYY-MM-DD&departureDate=YYYY-MM-DD&redeemPts=true&room1NumAdults=2
```

- 달 탭은 `role=tab` 접근성 이름 `January 2027` 형식(25개월). 탭을 누르면 **10초 넘게 모든 날짜가
  `Hotel sold out for …` 자리표시자**로 보인다 → 가격 라벨이 그려질 때까지 기다린 뒤 판독한다.
- 날짜 버튼 `aria-label` 만 신뢰한다.
  - 포인트: `… 80,000 Points per night for 1 night. Standard Room Reward.`
  - 현금: `… ₩574,200 average per night for 1 night. Honors Discount.`
  - 매진: `Hotel sold out for December 8.`
- `Use Points & Money` 토글로 포인트/현금을 같은 달력에서 두 번 읽고(재로드 없음) 날짜로 합친다.
- 현금은 **KRW 표기를 우선** 저장한다. 호텔이 KRW 를 지원하지 않으면(해외 호텔)
  `Select currency` 를 **USD → EUR → JPY → GBP → 페이지 기본 통화** 순으로 바꿔 읽고,
  실시간 환율(`open.er-api.com` → `frankfurter.app` 폴백, 6시간 캐시)을 곱해 `cashKrw` 를 만든다.
  환율을 못 받으면 그 달 현금가는 비운다(다른 통화 숫자를 원화로 보여 주는 사고 방지).
  통화를 바꾼 뒤에는 새 통화 라벨이 그려질 때까지 기다린다(이전 통화 라벨 오독 방지).
- **통화 3중 대조**(2026-12-02 사고 후): `Select currency` 선택값 · `Prices include … in …` 문구 ·
  라벨의 통화 기호/코드가 모두 같은 통화여야 저장한다. 어긋나면 2.5초 뒤 한 번 다시 읽고,
  그래도 어긋나면 `&displayCurrency=KRW` 로 달력을 한 번 다시 연 뒤 판독한다. 계속 어긋나면
  그 달 현금가는 비우고 포인트만 저장한다(`CURRENCY-GUARD`).
- **단가 대역 가드**: 달 전체 1포인트 가치 중앙값이 1.5원 미만·40원 초과면 현금가를 전부 비우고,
  1박 80,000원 미만·2,000만 원 초과인 날짜는 그 날만 비운다(`CASH-GUARD`).
  서버(`/api/hotel/ingest`)도 같은 대역을 한 번 더 본다 — 옛 코드로 도는 워커도 D1을 오염시키지 못한다.

### 실행

```bash
# 자체검증(브라우저 없이)
python3 hotel/scripts/hilton_calendar_collector.py --self-test
python3 hotel/scripts/test_hilton_calendar_collector.py

# 한 건 수집(업로드 없이 확인)
python3 hotel/scripts/hilton_calendar_collector.py --once \
  --hotel-code SELCICI --month 2027-01 --adults 2 --attach http://127.0.0.1:9224 --dry-run

# 워커: 상태·게이트 확인 → 한 차례 → 상주
sh hotel/scripts/imac/run_hilton_worker.sh --dry-run
sh hotel/scripts/imac/run_hilton_worker.sh --once
sh hotel/scripts/imac/run_hilton_worker.sh
```

### 마일지도와 겹치지 않게

1. `/api/air/worker-status` 로 마일지도 `pending·processing` 확인 (0 이면 힐튼 차례)
2. 마일지도 로컬 `.runtime/daily-not-before.json`(25건마다 30분 휴지)이 미래면 그 틈에 힐튼 1건
3. 힐튼 크롤 동안 마일지도 `schedule.lock` 을 빌려 09:05 증분·큐와 브라우저를 동시에 쓰지 않는다
4. 403·429·캡차 → `.runtime/hilton-cooldown.json` 30분 (마일지도 쿨다운 파일은 건드리지 않는다)
