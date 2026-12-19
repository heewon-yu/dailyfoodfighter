# 마일지도 웹 재조회 큐 — 운영 규칙 (인출 순서 · 신선도 · 스킵)

- 최종 갱신: **2026-12-15** (레이트 리밋 4대 리뷰 반영 — 리뷰 대상 커밋 [`e1cfde401`](https://github.com/heewon-yu/dailyfoodfighter/commit/e1cfde401353b2fde5e5eebd67f7857a77153ab3), 앞선 인출 순서 규칙 [`83c237e`](https://github.com/heewon-yu/dailyfoodfighter/commit/83c237e))
- 대상: `dailyfoodfighter` `main` — 마일지도 `/air/`
- 코드
  - `functions/api/air/refresh-queue.js` — 워커용 인출(claim)·미리보기(peek)·결과 보고(POST)
  - `functions/api/air/refresh-request.js` — 웹 요청 등록(공개)·상태 조회
  - `functions/_lib/air-refresh-freshness.js` — 신선도 판정(`FRESH_POLICY='rolling_12h'`, `FRESH_HOURS=12`)
  - `functions/api/air/schema.sql` — `air_refresh_queue` 테이블·인덱스
- 이 문서가 **운영 규칙의 정본**이다. 엔드포인트 계약 요약은 `functions/api/air/README.md` 의 「재조회 요청 큐 (`air_refresh_queue`)」 절에 있다.

---

## 1. 큐가 하는 일

`/air/` 는 로그인 없이 대한항공 직항 보너스 좌석 달력을 보여 준다. 달력은 집 아이맥의 수집기가 미리 채운 스냅숏·D1을 읽는다. 방문자가 **최근 12시간 안에 확인하지 않은 노선-월**을 조회하면, 웹은 그 노선-월만 다시 조회해 달라고 요청을 쌓는다. 이것이 `air_refresh_queue` 다.

```
방문자 /air/ 조회 (노선-월)
   └─ POST /api/air/refresh-request          ← 공개. 12시간 내 확인된 노선-월이면 큐에 넣지 않는다
        └─ air_refresh_queue  status='pending'
             └─ GET /api/air/refresh-queue   ← 집 아이맥 queue_worker.py (Bearer $AIR_INGEST_TOKEN)
                  · pending 1건을 원자적으로 가져간다(status→processing, attempts+1)
                  · 실제 브라우저로 그 노선-월을 조회 → D1 upsert
                  └─ POST /api/air/refresh-queue { id, status:'done'|'failed' }
```

- **순서는 전적으로 서버가 정한다.** 워커는 "다음 1건을 달라"고 물을 뿐, 어떤 노선을 먼저 할지는 모른다. 그래서 순서 규칙을 바꿔도 **워커(집 아이맥 `queue_worker.py`) 코드는 바꿀 필요가 없다.** 응답 키(`item`, `fresh`, `counts`, `stale_recovered`, peek의 `pending`)도 그대로다.
- 워커는 한 대뿐이고, 30분 넘게 `processing` 인 행은 다음 `GET` 에서 자동으로 `pending` 으로 돌아온다(`stale_recovered`).
- 큐 조회·보고 엔드포인트는 `AIR_INGEST_TOKEN` 없이는 열리지 않는다(미토큰 401, 오토큰 403, 시크릿 미설정 503 fail-closed). 공개 상태 확인은 `/api/air/worker-status` 로 한다.

## 2. 인출 순서 — 최종 규칙 (2026-12-09)

`claim`(GET 인출)과 `peek`(점검용 미리보기)이 **같은 `ORDER BY`** 를 쓴다. 3단계다.

1. **30분 이상 기다린 요청이 먼저** — `requested_at <= (지금 − 30분)` 이면 0, 아니면 1. 기아(starvation) 방지.
2. **그다음 일등석을 실제로 운영하는 노선** — `destination` 또는 `origin` 이 `LAX·ORD·LHR·CDG·BOS` 중 하나면 0, 아니면 1(양방향).
3. **같은 그룹 안에서는 오래된 요청 순(FIFO)** — `requested_at ASC, id ASC`.

```sql
ORDER BY CASE WHEN requested_at <= ? THEN 0 ELSE 1 END ASC,                              -- ① 30분 이상 대기
         CASE WHEN destination IN ('LAX','ORD','LHR','CDG','BOS')
                OR origin      IN ('LAX','ORD','LHR','CDG','BOS') THEN 0 ELSE 1 END ASC,  -- ② 일등석 운영 노선
         requested_at ASC, id ASC                                                        -- ③ FIFO
```

- 바인딩은 **기준 시각 1개**(`now − 30분`의 UTC ISO 문자열)뿐이다. `requested_at` 은 등록·자동 재큐 모두 `toISOString()`(UTC `…Z`)으로 저장되므로 같은 폭의 문자열 비교가 곧 시간 비교다. KST 오프셋 문자열이 섞이지 않는다.
- 일등석 코드는 코드 안의 상수(`FIRST_CLASS_DESTINATIONS`)이며 사용자 입력이 아니므로 SQL 리터럴로 넣는다(바인딩 순서가 어긋날 여지 없음).

### 뉘앙스 — "30분 넘으면 무조건 오래된 순"이 아니다

**30분 대기 그룹 안에서도 ② 일등석이 먼저**다. 우선순위가 ①→②→③ 이므로:

- 31분 기다린 비일등석(예: ICN-SIN)이 29분 기다린 일등석(ICN-ORD)보다 **앞선다**(①이 ②를 이긴다).
- 그 29분 일등석이 30분을 넘는 순간, 둘 다 ①그룹이 되어 **일등석이 앞으로 올라온다**(그룹 안 ②→③). 아래 시나리오 A/A′.

완전한 "30분을 넘으면 무조건 오래된 순"을 원하면 ②와 ③의 자리를 맞바꾸면 된다(`ORDER BY (대기) ASC, requested_at ASC, (일등석) ASC, id ASC`). 한 줄 변경이다.

### 인출 1회의 실제 처리 순서 (`refresh-queue.js`)

1. `recoverStale()` — 30분 넘은 `processing` 을 `pending` 으로 회수.
2. `prunePendingQueue()` — 과거 월 · 제외 공항(CNX·MEL) · 12시간 내 이미 조회된 `pending` 을 개수 제한 없이 `done` 으로 일괄 정리(`note='pruned_invalid_scope'` / `'skipped_fresh_server'`).
3. 정렬된 후보를 하나씩 집어 `UPDATE … WHERE id=? AND status='pending'` 로 원자적 인출. 다른 워커가 먼저 가져가 0건이면 다음 후보(최대 3회).
4. 인출 직후에도 신선도를 한 번 더 본다. 과거 월·제외 공항이면 `pruned_invalid_scope`, 12시간 내 확인됐으면 `skipped_fresh_server collected_at=…` 로 `done` 처리하고 다음 후보로 넘어간다.
5. 유효한 1건이면 `{ item, fresh, counts, stale_recovered }` 를 돌려준다.

## 3. 일등석 운영 노선 5곳과 산출 근거

| 목적지 | 근거 있는 방향(9개) | 규칙 적용 |
| --- | --- | --- |
| ORD | ICN→ORD, ORD→ICN | 양방향 |
| LHR | ICN→LHR, LHR→ICN | 양방향 |
| BOS | ICN→BOS, BOS→ICN | 양방향 |
| CDG | ICN→CDG, CDG→ICN | 양방향 |
| LAX | ICN→LAX 만 | 양방향(목적지 기준) |

- 산출: 2026-12-09 최신 스냅숏 `air/data/preview/snapshots/a18592173ef9c99e` 의 **78개 파일**에서 `cabin='first' && status='available'` 행이 존재하는 방향이 정확히 위 **9개 방향**(ORD·LHR·BOS·CDG 양방향 + ICN→LAX)이었다. 나머지 노선은 일등석 행이 전부 `unknown` 이다.
- 9개 방향이 근거지만 규칙은 **목적지 코드 기준 양방향**으로 건다. 데이터가 바뀌면 상수만 갱신하면 되고, 인출 SQL·워커 계약은 그대로다.
- **갱신 시점**: 새 스냅숏으로 일등석 취항이 늘거나 줄면 `FIRST_CLASS_DESTINATIONS` 를 재산출한다. 방법은 최신 스냅숏 `calendars/**` 에서 `program, origin, destination` 별로 `cabin==='first' && status==='available'` 행이 1개 이상인 조합을 뽑는 것.
- 노선별 일등석 보유 여부는 `/air/first/` 화면과 별개다. 여기서는 "이 노선-월을 다시 조회할 가치가 큰가"의 우선순위일 뿐, 일등석 좌석 유무를 보장하지 않는다.

## 4. 신선도 12시간과 스킵 3중

신선도 정책은 **rolling 12시간** 하나다(`FRESH_POLICY='rolling_12h'`, `FRESH_HOURS=12`). 그 노선-월의 좌석 수집 `collected_at` 또는 **실제 성공 조회** `finished_at` 이 지금부터 12시간 이내면 fresh — 웹은 재조회를 요청하지 않고 최근 결과를 그대로 보여 준다. `note` 가 `skipped_fresh…` 인 행(조회 없이 신선도만 보고 건너뛴 기록)은 신선도를 연장하지 않는다.

| 단계 | 어디서 | 동작 | 남는 표시 |
| --- | --- | --- | --- |
| ① 등록 시 | `refresh-request.js` | 12시간 내 확인됨 → **큐에 넣지 않음** | 응답 `status:'fresh_enough'` |
| ② 인출 전·인출 시 | `refresh-queue.js` | `pending` 일괄 정리 / 인출 직후 다음 후보로 | `note='skipped_fresh_server …'`, `note='skipped_fresh…'` |
| ③ 실패 보고 시 | `refresh-queue.js` POST | 실패로 보고했지만 이미 신선하면 `done` 으로 흡수 | `note='already_fresh_today'` |

- **중복(dedupe)**: 부분 유니크 인덱스 `idx_air_refresh_queue_active (origin, destination, month) WHERE status IN ('pending','processing')` 가 같은 노선-월의 활성 행을 1건만 허용한다. 두 번째 요청은 `UNIQUE constraint failed` 를 잡아 `status:'deduped'` 로 응답한다(동시 요청도 이 인덱스가 막는다).
- **실패 쿨타임**: 최근 30분 안에 실패한 요청이 있으면 등록을 거절하고 `failed_cooldown` + `retry_after_seconds` 를 준다(같은 403·캡차 반복 방지).
- **실패 재시도**: 워커가 `failed` 로 보고하면 3회 미만·같은 노선-월의 활성 행이 없을 때 `pending` 으로 되돌린다. `requested_at`(최초 접수 시각)은 그대로 두고, 인출 순서가 `COALESCE(started_at, requested_at)` 이므로 마지막 시도 시각 기준으로 같은 그룹의 맨 뒤로 간다 → 같은 노선을 연속으로 치지 않는다. `note='auto_requeue #n'`.
- **일일 전체 상한 없음**: 옛 일일 40건 상한은 없다. 먼저 조회한 결과가 반영되면 다른 사람의 같은 노선-월은 ①에서 `fresh_enough` 로 끝나므로 도배가 쌓이지 않는다.
- **방문자별 상한(2026-12-15 추가)**: 새 행을 만드는 요청에 한해 같은 `requester`(IP 해시) 기준 **10분 2건·24시간 10건**을 세고, 넘으면 **HTTP 429** `status:'rate_limited'`·`limit_window`·`retry_after_seconds` 로 거절한다. `fresh_enough`·`deduped`·`failed_cooldown` 은 세지 않는다.
  - **한도 판정과 적재는 한 문장(원자적 `INSERT … SELECT`)** 이다. SELECT 로 세고 따로 INSERT 하면 같은 방문자의 동시 요청이 그 틈에 끼어들어 상한을 넘었다(2026-12-15 리뷰). 적재된 행이 0건이면 429 다.
  - 관리자 우회는 **`AIR_ADMIN_TOKEN` 전용**이다 — 적재용 `AIR_INGEST_TOKEN` 과 분리했고, 미설정이면 fail-closed. **브라우저(`/air/`)에는 토큰을 두지 않는다**(`app.js` 는 `localStorage` 도 헤더도 쓰지 않는다).
  - 인덱스 `idx_air_refresh_queue_requester (requester, requested_at)` 는 `schema.sql`·`tools/d1-indexes.sql` 에만 있고 **요청 처리 중 `CREATE INDEX` 를 실행하지 않는다**. 적용: `npx wrangler d1 execute air-db --remote --file=tools/d1-indexes.sql`.

## 5. 요청 횟수 카운터를 만들지 않은 이유

"많이 요청한 사람/노선"을 세는 카운터를 두지 않았다. (2026-12-15 부터는 예외 하나 — 방문자별 레이트 리밋이
`air_refresh_queue` 의 `requester`·`requested_at` 만으로 10분·24시간 건수를 세어 도배를 막는다. 별도 카운터 테이블은 여전히 없다.)

- 같은 노선-월의 재요청은 **등록 단계에서 dedupe·fresh_enough로 버려진다.** 그래서 "요청 횟수"라는 값 자체가 실제 수요를 반영하지 못한다.
- 횟수를 세려면 `air_refresh_queue` 에 카운터 컬럼이나 별도 집계 테이블이 필요하고, D1 쓰기가 늘어난다. 지금은 **D1 스키마 변경 없음(주석만 수정)** 이며, 인출 순서는 위 SQL만으로 결정된다.
- 순서 우선순위는 "얼마나 많이 요청됐나"가 아니라 **"얼마나 오래 기다렸나(①) + 그 노선이 일등석을 운영하나(②)"** 로 정했다.

## 6. 검증

### 6.1 sqlite 시나리오 4종 (같은 스키마·소스에서 추출한 SQL)

실행: `python3 work/airq-order/verify_order.py` — `refresh-queue.js` 에서 `claimOrderSql()` SQL과 상수를 그대로 읽어, `schema.sql` 의 `air_refresh_queue` 를 만든 in-memory sqlite에 같은 순서로 질의한다. **전 항목 assert 통과(ALL ASSERTIONS PASSED).**

| 시나리오 | 넣은 것 | 결과 순서 | 확인한 것 |
| --- | --- | --- | --- |
| A | ① 31분 비일등석(ICN-SIN) ② 방금 ICN-LAX ③ 5분 ICN-BKK ④ 29분 ICN-ORD | SIN → ORD → LAX → BKK | ①이 1번. ④(29분)가 ②(방금)보다 앞 — 일등석이라 같은 그룹 FIFO에서 앞선 것 |
| A′ | A에서 90초 뒤 | ORD → SIN → LAX → BKK | ④가 30분을 넘기자 ①그룹으로 올라와 ②(일등석)로 SIN을 앞선다 — "그룹 안에서도 일등석 먼저" |
| B | t0: LHR(2분, 일등석)·SIN(25분, 비일등석) / t0+6분: SIN이 31분 | t0 LHR → SIN, t0+6분 SIN → LHR | 30분 경계에서 밀려 있던 비일등석이 자동으로 앞으로 온다 |
| C | BKK(20분) · SIN(12분) · HND(12분) · GMP(3분), 전부 비일등석 | requested_at 순 | id 순서가 아니라 FIFO |
| D | ICN-LAX · ORD-ICN · LAX-ICN · ICN-BKK | ICN-LAX → ORD-ICN → LAX-ICN → ICN-BKK | `origin` 쪽 일등석 코드도 ②로 인정(양방향) |
| — | 빈 큐 | `[]` | 빈 큐에서 오류 없음 |
| 중복 | 같은 노선-월 2번 INSERT / done 후 재등록 | `UNIQUE constraint failed` → `deduped` / 재등록 OK | 부분 유니크 인덱스 동작 |

### 6.2 실서버·배포 확인 (2026-12-09)

- 푸시: `0aea7f9..83c237e main`. GitHub Actions `pages build and deployment` **#48206929814 success**.
- `GET /api/air/refresh-queue` → **401** `{"ok":false,"error":"unauthorized"}` (토큰 없음), `?peek=1&limit=5` → **401** — fail-closed 유지.
- `GET /api/air/worker-status` → **200**, `state:"running"`(pending 52·processing 1 → 이후 51·0).
- `GET /api/air/refresh-request?...` → **200**, `fresh_policy:"rolling_12h"` — 12시간 기준 살아 있음.
- `/air/` → **200**.

### 6.3 한계 (검증하지 못한 것)

- **실제 인출 호출로 새 순서가 도는 것은 확인하지 못했다.** `AIR_INGEST_TOKEN` 이 없어 `GET` claim(200)을 호출할 수 없다. 근거는 ① Pages 빌드 성공 ② 같은 SQL의 sqlite 실행 결과 ③ claim·peek이 같은 `claimOrderSql()` 을 쓴다는 코드 경로다. 큐에 pending이 남아 있었으므로 다음 워커 인출부터 새 순서가 적용된다.
- 이 환경에 `node` 가 없어 `tests/air-d1/*.mjs` 는 실행하지 못했다. `refresh-queue.js`·`refresh-request.js` 는 esprima 문법 파싱 OK.

## 7. 변경·되돌리기

| 항목 | 값 |
| --- | --- |
| 변경 커밋 | `83c237e` — feat(air): 웹 재조회 큐 인출 순서 — 30분 이상 대기 우선 + 일등석 운영 노선 다음(FIFO 유지) |
| 바뀐 파일 | `functions/api/air/refresh-queue.js`(정렬·상수·주석), `functions/api/air/README.md`, `functions/api/air/schema.sql`, `functions/api/air/refresh-request.js`, `air/assets/view-search.js` (낡은 '24시간' → 12시간 표기 정정 포함) |
| 스키마·워커 | **변경 없음** — D1 컬럼·인덱스 추가 없음, `queue_worker.py` 수정 불필요 |

```bash
# 전체 되돌리기(정렬 + 문서 정정)
git revert 83c237e && git push origin main

# 정렬만 즉시 원복(12시간 표기 정정은 유지)
git checkout 0aea7f9 -- functions/api/air/refresh-queue.js
git commit -am "revert(air): 큐 인출 순서 원복" && git push origin main
```

`83c237e` 이전의 정렬은 `requested_at ASC, id ASC`(FIFO) 하나였다.

## 8. 지시 원문 취지 (2026-12-09, 유희원 님)

- "일등석 운영 중인 노선부터 우선 시행 → 나머지 노선"
- "30분 이상 대기 중인 노선은 최우선"
- "12시간 내 요청 수행된 건 있으면 중복 요청 스킵"
- "신선도는 12시간 유지"

지시에 함께 거론된 옛 인기 노선 목록(LAX·JFK·NRT 등)은 폐기된 것으로 보고 구현하지 않았다. 우선순위 근거는 실제 스냅숏의 일등석 좌석 보유 여부(§3)다.

---

관련 문서

- `functions/api/air/README.md` — 엔드포인트 계약·응답 표
- `heewon-yu/milemap-collector` `docs/DAILY_INCREMENTAL_0905.md` 「웹 재조회 큐 워커」 — 워커 구현·실행법
- `air/data/preview/` — 신선도·일등석 근거가 되는 스냅숏

## 7. 마일지도 게시물 검증과 장애 분리

- 운영 범위는 **54개 노선 / 양방향 108개**다. CNX(치앙마이)와 MEL(멜버른)은 운영에서 영구 제외한다. 수집, 누락 판정, 자동 복구, 공개 노선 목록 모두 이 범위를 사용한다.
- 수집기 완료 시각, 스냅숏 생성 시각, Git push, Cloudflare 운영 배포 시각은 다르다. 공개 포인터 `air/data/preview/index.json`의 `snapshot`와 파일 참조를 기준으로 노선 HTML을 대조한다. 스냅숏·화면 일치는 대한항공의 현재 예약 가능 여부를 뜻하지 않는다.
- 기존 수집 주기, 항공 웹큐 속도와 403 쿨타임은 바꾸지 않는다. 기존 공개본을 보존한 채 임시 worktree에서 후보 스냅숏과 노선 목록·상세를 묶어 생성·검증한다. 포인터, 데이터 파일, 노선 페이지 중 하나라도 불일치하면 기존 정상 배포를 유지한다.
- 같은 데이터로 커밋을 반복하지 않는다. 배포 실패에는 동결한 후보의 배포만 복구하고 수집을 다시 시키지 않는다. 발행과 다른 원격 변경이 충돌하면 최신 포인터 및 생성 파일을 다시 읽고, 오래된 파일로 강제 푸시하지 않는다.
- 아이맥 기존 스냅숏 보존 로직은 최신 정상본 세 개와 현재/후보 포인터가 참조하는 파일을 보호한다. 추가 롤백·진행 중 참조가 있으면 보존 대상으로 고정한 뒤 정리한다. 실제 정리 전후에 파일 수·용량과 참조 누락을 기록한다. [Cloudflare Pages 한도](https://developers.cloudflare.com/pages/platform/limits/)의 무료 기준 20,000개 아래로 여유를 둔다. 파일 참조를 확인할 수 없으면 자동 삭제하지 않는다.
- 배포 직후 일반 요청으로 검증하고 불일치한 URL만 재검증 요청과 비교한다. 둘 모두 오래된 경우 게시 대상 SHA/노선 생성 누락부터 확인한다. 일반 응답만 오래된 경우에만 Cloudflare의 해당 URL 캐시 갱신을 검토한다. 전역 캐시 갱신, 다른 서비스 캐시 갱신, 인증정보 로깅은 하지 않는다.
- 마일지도 전용 점검은 정오 운영 점검에 합류한다. 변경 없음은 재생성·배포하지 않고, 배포 직후와 3시간 주기의 정합성 검증은 토큰이 필요 없는 로컬 작업으로 운용한다. 이 문서는 로컬 배포나 새 LaunchAgent 설치의 완료를 증명하지 않는다.

### 검증·복구 순서

1. DFF 임시 worktree의 후보 커밋에서 `python3 scripts/generate_air_route_pages.py`, `python3 scripts/verify_air_route_pages.py`를 실행한다. 후보 포인터와 108개 상세(출발편 54·귀국편 54)·목록을 같은 변경에 넣는다. 생성/검증에 실패하면 해당 worktree에서만 복구한다.
2. Cloudflare Pages 운영 배포 기록에서 해당 SHA가 성공인지 확인한다. 공개 JSON과 노선 HTML은 동일한 스냅숏인지 검증한다. HKG·LAX를 먼저 보고 이상이 없더라도 변경 배포의 전체 노선에서 같은 기준을 적용한다.
3. 실패 유형을 데이터 검증, Git 원격 충돌, Pages 배포, 공개 포인터/HTML, 캐시로 구분한다. 배포용 후보는 새로 수집하지 않고 기존 로컬 outbox를 사용한다. 최신 정상 배포로 롤백할 필요가 있으면 Pages의 Production 배포 ID와 스냅숏을 먼저 대조한다. 원격 main을 강제 되돌리거나 현재 참조 파일을 지우지 않는다.
4. 로컬 관측: `launchctl print gui/$(id -u)/com.milemap.daily-incremental`, `launchctl print gui/$(id -u)/com.milemap.queue-worker`. 로그는 `~/milemap-automation/scripts/live_dom_collector/.runtime/{daily,queue}/`의 `stdout.log`, `stderr.log`, 작업별 상태 JSON을 본다. 사이트 수정 없이 확인하는 운영 집계는 `~/service-health-monitor/latest.json`에 남는다.

게시 후보는 임시 worktree에서 목록·상세를 재생성한 후 `python3 scripts/check_milemap_publication.py --local-routes`로 검사한다. 자동 Jekyll 훅은 Pages 첫 빌드가 실패하여 기본 게시 경로에서 제거했다. Cloudflare 빌드 런타임과 iMac 게시 단계에 통합하기 전까지 자동 생성이 활성화되었다고 간주하지 않는다. 배포 후 `python3 scripts/check_milemap_publication.py --public --all-routes --all-files`로 포인터·해시·노선 HTML 표시를 검사한다. 명령이 반환하는 1은 불일치, 2는 통신·파일 읽기 등 검증 불가다. 이 체크는 브라우저 렌더링/예약 가능 여부를 대신하지 않는다.

일등석 모아보기의 카드 배지는 개별 행 마지막 수집 시각부터 12시간 이상 지난 경우에만 표시한다. 마지막 수집 시각이 없는 경우 원본 갱신 시각을 쓰고, 두 값 모두 없으면 배지를 붙이지 않는다. 웹큐 조회 접수, 403 쿨타임과 다른 화면의 기준은 변경하지 않는다.

## 9. 2026-12-15 코드 리뷰 4건 반영 (레이트 리밋)

리뷰 대상: `e1cfde401` (방문자 레이트 리밋 10분 2건·24시간 10건 최초 적용). 아래 4건을 모두 반영했다.

| # | 지적 | 반영 |
| --- | --- | --- |
| ① | 적재 키(`AIR_INGEST_TOKEN`)가 레이트 리밋 우회 키로도 쓰임 + 브라우저 `localStorage` 토큰 | 우회는 **`AIR_ADMIN_TOKEN` 전용**(미설정 시 fail-closed). `refresh-request.js` 에서 `AIR_INGEST_TOKEN` fallback 삭제. `air/assets/app.js` 는 `localStorage` 를 읽지 않고 `x-air-admin-token` 헤더도 붙이지 않는다(테스트로 고정). |
| ② | `SELECT` 로 건수 확인 후 별도 `INSERT` — 동시 요청이 상한을 넘을 수 있음 | 한도 판정과 적재를 **한 문장 원자적 `INSERT … SELECT`** 로 통합. 적재 0건이면 429. `tests/air-d1/test-refresh-policy.mjs` 가 같은 방문자의 동시 4건을 `Promise.all` 로 보내 **정확히 2건 queued / 2건 429** 를 고정한다(문장별 1ms 지연을 넣어 D1 왕복을 흉내 내는 `SlowD1` 사용 — 예전 구현은 같은 조건에서 4건 모두 들어간다). |
| ③ | 재시도·stale 복구가 `requested_at` 을 지금으로 덮어씀 | `refresh-queue.js` 의 자동 재큐가 `requested_at`(최초 접수 시각)을 **덮어쓰지 않는다**. 인출 순서는 `COALESCE(started_at, requested_at)` — 재시도한 행은 마지막 인출 시각으로 정렬돼 맨 앞으로 돌아오지 않는다. 스키마 변경 없음. 테스트: 재시도 후 `requested_at` 불변 + 10분 창이 **최초 접수 시각** 기준으로 풀린다. |
| ④ | 요청 처리 중 `CREATE INDEX IF NOT EXISTS` 실행 | 요청 경로에서 제거. 인덱스는 `functions/api/air/schema.sql` 과 `tools/d1-indexes.sql` 에만 둔다. 적용: `npx wrangler d1 execute air-db --remote --file=tools/d1-indexes.sql`. |

- 워커 계약은 그대로다(`item`·`fresh`·`counts`·`stale_recovered`·`peek.pending`). `queue_worker.py` 수정 불필요.
- 되돌리기: 이 커밋 하나를 `git revert` 하면 레이트 리밋 자체(`e1cfde401`)는 남고 위 4건만 원복된다.
