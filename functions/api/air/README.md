# /api/air/routes — 마일지도 D1 API

`air-db`(D1 바인딩 `AIR_DB`)의 보너스 좌석 달력을 읽고, **노선-월 단위로만** 부분 갱신하는 엔드포인트입니다.
스키마는 같은 폴더의 `schema.sql`(테이블 `air_award_dates`, `air_ingest_runs`).

## 읽기

```
GET /api/air/routes?origin=ICN&destination=ORD&month=2026-12&cabin=business
```

| 파라미터 | 설명 |
|---|---|
| `origin` / `destination` | IATA 3자리 (선택) |
| `month` | `YYYY-MM` (선택) |
| `cabin` | `business` \| `first` (선택) |
| `status` | `available` \| `unavailable` \| `unknown` (선택) |
| `from` / `to` | `YYYY-MM-DD` 출발일 범위 (선택) |
| `limit` | 기본 3000, 최대 20000 |

응답은 `{ ok:true, source:"d1", total, returned, limit, items:[…] }` 이고 `items`의 각 행은
`/air/` 달력 스냅샷(`air/data/preview/…`)의 item 과 같은 모양입니다
(`program, origin, destination, departure_date, month, cabin, status, seat_count, points,
first_combined, source_updated_at, collected_at, updated_at`).


**달(`month`)이나 노선(`origin`+`destination`), `scopes` 가운데 하나는 꼭 있어야 한다.** 없으면 표를 읽지 않고
400 `filter_required` 로 답한다. 조건 없는 조회 한 번이 정렬 때문에 약 16만 행을 읽어, 30번이면 계정 하루
무료 한도(500만 행)를 다 쓰기 때문이다. 예외는 색인으로 수십 행만 읽는 `cabin=first&status=available` 뿐이다.

## 쓰기 (수집기 전용)

```
POST /api/air/routes
Authorization: Bearer $AIR_INGEST_TOKEN
{ "origin":"ICN", "destination":"SIN", "month":"2027-05",
  "items":[ { "departure_date":"2027-05-01", "cabin":"business",
              "status":"available", "first_combined":false,
              "source_updated_at":"2026-11-28T01:30:00+09:00" } ] }
```

- `AIR_INGEST_TOKEN`(Pages 시크릿)이 설정돼 있지 않으면 **503**을 돌려주고 아무것도 쓰지 않습니다.
  토큰은 `Authorization: Bearer` 헤더로만 받습니다.
- `(program, origin, destination, month)` 범위의 행만 `ON CONFLICT DO UPDATE` 로 upsert 하고,
  같은 범위에서 이번 payload 에 없는 출발일 행만 정리합니다. **다른 노선·월 행과 그들의
  `collected_at` 은 그대로 둡니다.**
- `collected_at` 은 item 별 값 → body 의 `collected_at` → 현재 시각 순으로 채웁니다.
- 응답: `{ ok:true, scope:{…}, upserted, pruned, collected_at, updated_at }`

## 값 규칙

- `cabin`: `business`(프레스티지) / `first`(일등석)
- `status`: `business` 는 `prestigeAward` 가 true 면 `available`, 아니면 `unavailable`.
  `first` 는 `firstAward`/`firstAwardOrUpgrade` 가 true 면 `available`, 아니면 `unknown`.
- `first_combined`: 일등석+업그레이드 통합 표기(`firstAwardOrUpgrade`)일 때 1.

## 재조회 요청 큐 (`air_refresh_queue`)

웹에서 **최근 12시간 안에 확인하지 않은** 노선-월을 조회하면 그 노선-월만 집 PC 수집기가 다시 조회하도록 요청을 쌓는 큐입니다.
테이블·인덱스는 `schema.sql`(부분 유니크 인덱스 `idx_air_refresh_queue_active`)에 있습니다.

> **운영 정본**: 인출 순서·일등석 노선 산출 근거·12시간 신선도와 스킵 3중·검증 결과·되돌리기는
> [`docs/MILEMAP_QUEUE_POLICY.md`](../../../docs/MILEMAP_QUEUE_POLICY.md) 에 정리돼 있습니다.

### 요청 (공개 — `/air/` 프론트가 호출)

```
POST /api/air/refresh-request
{ "origin":"ICN", "destination":"ORD", "month":"2026-12" }
```

응답 `status`:

| status | 뜻 |
|---|---|
| `queued` | 새 요청을 큐에 넣었다 |
| `fresh_enough` | 그 노선-월을 최근 12시간 안에 확인했다(수집 `collected_at` 또는 성공 조회 `finished_at`) — 넣지 않고 최근 결과를 보여 준다 |
| `deduped` | 같은 노선-월이 이미 pending/processing — 새로 넣지 않았다 |
| `failed_cooldown` | 30분 안에 실패한 요청이 있다 — `retry_after_seconds` 뒤에 다시 |
| `rate_limited` | 같은 방문자(IP 해시)가 **10분 2건·24시간 10건**을 넘었다 — **HTTP 429** |

#### 방문자 레이트 리밋 (2026-12-15)

- 새 행을 만드는 요청만 센다. `fresh_enough`·`deduped`·`failed_cooldown` 은 큐에 넣지 않으므로 상한에 걸리지 않는다.
- 상한: `RATE_LIMIT.per_10m = 2`, `RATE_LIMIT.per_24h = 10` (`functions/api/air/refresh-request.js`).
  세는 기준은 같은 `requester`(IP 해시 앞 12자)의 `requested_at` 10분·24시간 창이다.
- **한도 판정과 적재는 한 문장(원자적 `INSERT … SELECT`)** 이다. 아래 `WHERE` 절이 두 창을 직접 세므로, 같은 방문자가
  서로 다른 노선을 동시에 요청해도 상한(2건/10건)을 넘지 못한다. 적재된 행이 0건이면 429 로 돌려준다.

```sql
INSERT INTO air_refresh_queue (origin, destination, month, status, requested_at, attempts, requester)
SELECT ?, ?, ?, 'pending', ?, 0, ?
 WHERE ? = 1   -- 우회: requester='anon'(IP 헤더 없는 로컬) 또는 AIR_ADMIN_TOKEN 일치
    OR ((SELECT COUNT(*) FROM air_refresh_queue WHERE requester = ? AND requested_at > ?) < 2
        AND (SELECT COUNT(*) FROM air_refresh_queue WHERE requester = ? AND requested_at > ?) < 10)
```

- `requested_at` 은 **최초 접수 시각**이며 재시도·stale 복구가 덮어쓰지 않는다. 그래서 같은 요청이 두 번 세어지지 않고,
  10분·24시간 창도 최초 접수 시각 기준으로 풀린다(재시도한 행은 `started_at` 으로만 인출 순서가 뒤로 간다).
- 초과 응답 (HTTP **429**, `Retry-After` 헤더 동봉):

```json
{ "ok": false, "status": "rate_limited", "error": "requester_rate_limited",
  "limit_window": "10m", "retry_after_seconds": 421,
  "limits": { "per_10m": 2, "per_24h": 10 },
  "queue": { "daily_limit": null, "requester_limit": { "per_10m": 2, "per_24h": 10 }, "fresh_policy": "rolling_12h" },
  "fresh": { "rows": 0, "collected_at": null, "hours": null, "fresh": false },
  "fresh_policy": "rolling_12h" }
```

- `limit_window` 는 두 제한 중 더 늦게 풀리는 창이며 `retry_after_seconds` 는 다음 한 건을 접수할 수 있을 때까지 남은 초다. 정확히 10분 또는 24시간이 지난 건은 해당 창에서 제외한다.
- IP 헤더가 없는 로컬·프리뷰 요청(`requester="anon"`)은 서로를 막지 않도록 상한을 적용하지 않는다.
- 인덱스: `idx_air_refresh_queue_requester (requester, requested_at)` — `schema.sql`·`tools/d1-indexes.sql` 에만 있다.
  **요청 처리 중 `CREATE INDEX` 를 실행하지 않는다**(2026-12-15 리뷰 반영). 새 환경에서는 아래로 한 번 적용한다.

```sh
npx wrangler d1 execute air-db --remote --file=tools/d1-indexes.sql
```

- 429 를 받은 화면은 `잠시 후 다시 요청해 주세요 (10분 2건 · 하루 10건 제한)` 안내를 띄우고,
  `retry_after_seconds` 동안 자동 재요청을 멈춘다(`localStorage: air-refresh-rate-limited-until`).

#### 관리자(유희원 님) 예외

사이트 주인의 요청은 상한을 받지 않는다. 헤더 값이 **`AIR_ADMIN_TOKEN`** 과 같을 때만 건너뛴다.
**토큰은 URL 쿼리로 받지 않는다**(로그·리퍼러 노출 방지). `AIR_ADMIN_TOKEN` 이 없으면 예외도 없다(fail-closed).

- **적재용 시크릿(`AIR_INGEST_TOKEN`)과 분리된 키다.** 적재 토큰은 큐 인출·보고·D1 쓰기 권한이므로
  레이트 리밋 우회에 쓰지 않는다. `AIR_INGEST_TOKEN` 값으로는 우회되지 않는다(테스트로 고정).
- **브라우저(`/air/`)에는 토큰을 두지 않는다.** `air/assets/app.js` 는 `localStorage` 를 읽지 않고
  요청 헤더도 붙이지 않는다(공용 PC·XSS 로 토큰이 남는 경로 제거). 우회가 필요하면 아래처럼 서버로 직접 요청한다.

```sh
# 터미널·curl — AIR_ADMIN_TOKEN 은 Cloudflare Pages > Settings > Variables and Secrets 에 넣은 그 값
export AIR_ADMIN_TOKEN='…'
curl -s -X POST https://dailyfoodfighter.com/api/air/refresh-request \
  -H 'Content-Type: application/json' \
  -H "x-air-admin-token: $AIR_ADMIN_TOKEN" \
  -d '{"origin":"ICN","destination":"NRT","month":"2026-12"}'
```

- 시크릿을 설정하지 않으면 관리자도 429 를 받는다(방문자와 동일).

```
GET /api/air/refresh-request?origin=ICN&destination=ORD&month=2026-12
```

프론트 상태 배지용 공개 조회. `{ ok, status:"none|pending|processing|done|failed", item, fresh, queue }`.
`fresh` 는 `{ rows, collected_at, hours, fresh, fresh_policy:"rolling_12h", fresh_date, today }` 이고
`fresh.fresh` 가 true 면 최근 12시간 안에 확인한 노선-월입니다. `queue` 는 `daily_limit: null`(일일 전체 상한 폐지)과
`requester_limit: { per_10m: 2, per_24h: 10 }`(방문자 상한 — 2026-12-15 부터 적용) 만 담습니다.

### 워커 (집 PC 전용 — `Authorization: Bearer $AIR_INGEST_TOKEN`)

```
GET  /api/air/refresh-queue            # pending 1건을 원자적으로 가져간다(processing, attempts+1)
GET  /api/air/refresh-queue?peek=1&limit=5   # 상태를 바꾸지 않고 대기 목록만 본다
POST /api/air/refresh-queue            # { "id":12, "status":"done"|"failed", "error_msg":"…", "note":"…" }
```

- 응답의 `fresh` 가 `true` 면 워커는 브라우저를 열지 않고 바로 `done` 을 보고해도 됩니다.
- **인출 순서(2026-12-09, claim·peek 동일)** — ① 30분 이상 기다린 요청 먼저(기아 방지)
  ② 그다음 일등석을 운영하는 노선(LAX·ORD·LHR·CDG·BOS, 양방향) ③ 같은 그룹 안에서는 오래된 요청 순(FIFO).
  순서는 전적으로 서버가 정한다 — **워커(집 아이맥) 코드는 바꿀 필요가 없다.**
  규칙 전문·일등석 5곳의 근거·검증·되돌리기: [`docs/MILEMAP_QUEUE_POLICY.md`](../../../docs/MILEMAP_QUEUE_POLICY.md).
  같은 노선-월 중복은 부분 유니크 인덱스로 pending/processing 1건만 유지되고(`deduped`),
  처리 후 12시간 안의 재요청은 `fresh_enough` 로 큐에 들어가지 않습니다.
- 30분 넘게 `processing` 인 행은 다음 `GET` 에서 자동으로 `pending` 으로 돌아옵니다(`stale_recovered`).
- 토큰이 없으면 `401`, 틀리면 `403`, `AIR_INGEST_TOKEN` 미설정이면 `503`(fail‑closed).

워커 구현·실행법: `heewon-yu/milemap-collector` 의 `scripts/live_dom_collector/queue_worker.py`,
`docs/DAILY_INCREMENTAL_0905.md` 「웹 재조회 큐 워커」 절.

## 워커 상태 보고 (`air_worker_status`)

집 아이맥의 큐 워커가 **멈출 때**(403·429·캡차·UI 검증 실패, 큐 인증 실패 등) 마지막 사유와
시각을 남긴다. 밖에서는 토큰 없이 조회하고, 쓰기는 워커만(같은 `AIR_INGEST_TOKEN`) 한다.

```
GET  /api/air/worker-status                        # 공개 — 밖에서 멈춤 사유 확인
POST /api/air/worker-status                        # Bearer $AIR_INGEST_TOKEN
```

```sh
# 밖에서 한 줄 확인 (토큰 불필요)
curl -s https://dailyfoodfighter.com/api/air/worker-status | python3 -m json.tool
```

응답(공개) 예:

```json
{ "ok": true, "worker": "queue_worker", "state": "stopped",
  "reason": "WORKER_STOP:VERIFICATION_FAILED",
  "detail": "stop_at=2026-11-30T16:54:33+09:00",
  "stopped_at": "2026-11-30T16:54:33.000Z", "resumed_at": null,
  "pending": 23, "processing": 0, "reported_at": "2026-11-30T07:54:40.000Z",
  "stale_seconds": 120,
  "message": "웹큐 워커 정지: WORKER_STOP:VERIFICATION_FAILED — 2026-11-30 16:54:33 KST (대기 23건)" }
```

- `stopped_at`·`reported_at` 은 UTC ISO(Z)로 저장하고, 사람이 읽는 `message` 는 KST(`YYYY-MM-DD HH:MM:SS KST`)로 보여 준다.

- `state` 는 `running`(가동·15분 heartbeat) / `stopped`(멈춤) / `unknown`(보고 없음)이다.
  `running` 이어도 `stale_seconds` 가 30분을 넘고 `pending` 이 남아 있으면 워커가 조용히 죽은 것으로 본다.
- `reason`·`detail` 은 각 120·300자로 자르고, 제어문자를 지우며, `Bearer`·`token=`·32자 이상
  토큰 모양 문자열은 `[redacted]` 로 가린다. 개인정보·호스트명·토큰은 저장하지 않는다.
- 보고 본문: `{ state:"stopped"|"running", reason?, detail?, stopped_at?, pending?, processing?, protocol? }`
- `running` 보고는 이전 사유를 지우고 `resumed_at` 을 남긴다 — 워커를 재시작하면 화면도 정상으로 돌아온다.
- 테이블이 없으면(Pages 시크릿에 D1 만 있고 schema.sql 을 아직 적용하지 않은 경우) 함수가
  `CREATE TABLE IF NOT EXISTS` 로 한 번 만든다. 미리 적용하려면:
  `npx wrangler d1 execute air-db --remote --file=functions/api/air/schema.sql`
- 테스트: `node tests/air-d1/test-worker-status.mjs`

---

## D1 읽기 예산 (2026-11-28 — 무료 일일 500만 행 한도 대응)

### 문제

기존 `/air/` 는 접속할 때마다 ① 매니페스트(전체 GROUP BY ≈ 4만 행) ② 행 데이터(월별 전량)를
D1 에서 읽었다. `GET /api/air/routes?month=…` 는 `month` 단독 인덱스가 없어 **한 달을 읽을 때마다
테이블 전체를 두 번(SELECT + COUNT) 훑었기 때문에**, 페이지 한 번에 수십만 행이 나가
무료 한도(500만 행/일)가 하루 몇 번의 방문으로 소진됐다.

### 지금 구조 (정적 우선 + D1 변경분 오버레이)

```
/air/ 접속
  ├─ air/data/preview/index.json + snapshots/**   ← 정적 CDN, D1 0행 (기본 데이터)
  └─ GET /api/air/changes?since=<스냅숏 generated_at>
        └─ 스냅숏 이후 D1 에 새로 올라온 노선-월만 (보통 0~수십 건)
             └─ GET /api/air/routes?scopes=ICN-ORD-2026-12,…  ← 그 노선-월 행만(수십 행)
```

- 스냅숏은 수집 배치가 커밋될 때마다 갱신되므로, 평소 오버레이는 0건이다.
- 웹 재조회 큐가 D1 에만 다시 올린 노선-월만 오버레이로 덮인다(그 노선-월 행만 교체).
- 스냅숏이 `STATIC_MAX_AGE_HOURS`(48시간)보다 오래되면 지금처럼 D1 우선으로 되돌아간다.
- D1 이 죽어도(한도 초과 포함) 화면은 스냅숏으로 그대로 뜬다.
- 점검용: `?data=static`(정적만) / `?data=d1`(D1 만).

### 엣지 캐시 (`functions/_lib/air-cache.js`)

- `GET /api/air/manifest`, `/api/air/routes`(전체·scopes 모두), `/api/air/changes` 응답을
  `caches.default` 에 캐시한다(매니페스트 1시간 · 노선 조회 5분 · 변경분 2분).
- 캐시 키에는 **데이터 세대**가 들어간다. 세대 = `air_ingest_runs` 의 `MAX(id)` 로,
  업로드가 한 건이라도 성공하면 값이 바뀌어 모든 캐시가 자동 무효화된다(별도 purge 불필요).
  세대 확인은 1행 읽기다.
- 세대를 읽지 못하면(D1 장애) 캐시를 쓰지 않고 원래 조회를 그대로 수행한다 — 낡은 데이터를
  최신인 척 돌려주지 않는다.
- `?fresh=1` 또는 `_=난수`(수집기 `upload_d1.py --verify` 가 붙이는 캐시버스터)면 캐시를 건너뛴다.
  따라서 verify 는 항상 D1 실데이터를 본다.
- 응답 헤더 `X-Air-Cache: HIT|MISS|BYPASS|NOGEN|OFF` 로 캐시 동작을 확인할 수 있다.

### 계약(수집기) 호환

- `POST /api/air/routes` 요청·응답 형식, `GET /api/air/manifest` 의 `files[].month/total`,
  `GET /api/air/routes?origin&destination&month&limit=20000` 의 `total`·`items` 는 그대로다.
  집 PC 의 `upload_d1.py`·`queue_worker.py` 는 수정할 필요가 없다.

### 테스트

```
node tests/air-d1/test-api.mjs        # 엔드포인트·계약·캐시 무효화 (실제 SQLite)
node tests/air-d1/test-frontend.mjs   # app.js 데이터 계층(정적 우선·오버레이·폴백)
```


## 오늘의 좌석 (`GET /api/air/today`)

한국시간 오늘의 전 범위 검증 기록을 방향·탑승월별로 모은다. 업로드 시점이 웹큐 처리 구간과 일치하고 웹큐 완료가 확인된 경우만 웹큐로 분류한다. 나머지는 증분 등 수집으로 표시하고, 처리 중·실패·부분 수집은 공개 목록에서 제외한다. 좌석 표식은 해당 노선·월의 D1 최신 데이터 기준이며 실제 잔여 좌석 수나 발권 가능 여부가 아니다. 수집·큐·저장·배포 정책은 바꾸지 않는다. 읽기 상한은 최근 수집 로그 800행이며, 한국시간 날짜별 고정 캐시로 최대 5분간 재사용한다. 요청자·큐 ID·메모는 응답에 포함하지 않는다.

## 노선-월 카드 (2026-12-27, D1 읽기 절감)

D1 은 읽은 **행 수**로 센다. 좌석 표의 노선-월(약 60행)을 `air_scope_cards` 1행(JSON)으로 묶어 두고 화면은 카드를 읽는다.

| 조회 | 이전 | 카드 |
|---|---|---|
| 한 달 전체 | 6,051행 | 111행 |
| 노선 25개 묶음 | 2,926행 | 26행 |
| 바뀐 노선 목록 | 2,336행 | 처음 735행, 다음부터 3행 |
| 오늘 확인한 노선 | 18,526행 | 1,070행 |

(로컬 D1 엔진 `rows_read`, 저장소 스냅숏 기준)

- 원본은 `air_award_dates` 다. 카드는 `POST /api/air/routes` 가 같은 batch 에서 다시 만든다. **좌석 표를 다른 경로로 고치면 카드는 따라가지 않는다** — 아래 되돌리기 후 `scope-cards.sql` 의 ③ 을 다시 실행한다.
- 카드가 없거나 채우기가 끝나지 않았으면(`air_shared_results` 의 `cards-ready` 없음) 원본 표를 읽는다.
- 표 만들기·채우기: `scope-cards.sql`. 되돌리기: `DELETE FROM air_scope_cards; DELETE FROM air_shared_results;` (원본 표로 답한다)
- 확인: `node tests/air-d1/test-scope-cards.mjs`
