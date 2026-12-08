# ✈️ 마일지도 보너스 핫픽 월간 갱신 규격 (`air/data/bonus-hotpick.json`)

> **갱신 주기:** 매월 1일 오전 09:30 KST (또는 대한항공 보너스 핫픽 / 스페셜 이벤트 변경 시)  
> **대상 파일:** `air/data/bonus-hotpick.json`  
> **실서버 확인:** `https://dailyfoodfighter.com/air/mileage/`

---

## 1. 공식 확인 대상 URL (2곳 + 이벤트 목록)

1. **대한항공 일반 보너스 핫픽**
   - `https://www.koreanair.com/contents/skypass/use-miles/award-ticket/hotpick`
   - 7개 지역 탭(**일본 · 중국/동북아 · 동/서남아 · 북미 · 유럽/중동 · 대양주 · 국내선**) 전수 확인
   - 확인 항목: 구매 기간(`purchase_period`), 공통/노선별 출발 기간(`departure_window`, `period`), 성수기 제외 기간(`excluded`), 지역별 할인 마일리지(편도/왕복), 대상 노선 및 대상 편명(`flights` / `all_flights`)

2. **대한항공 프로모션/이벤트 목록 및 핫픽 스페셜**
   - 목록: `https://www.koreanair.com/contents/promotion/list`
   - 현재 스페셜 예시: `https://www.koreanair.com/contents/promotion/list/2026/26hotpickspecial?pageNum=1`
   - 진행 중인 보너스 핫픽 스페셜 이벤트가 있으면 일반석/프레스티지/일등석 구분과 노선·할인·기간·제외 기간을 확인해 `special_events[]`에 반영

---

## 2. 마일지도 범위 원칙 (Scope)

- **포함:** **ICN(인천) · GMP(김포) 출발 국제선**, **프레스티지석(`business`, `P` / `O`)** 및 **일등석(`first`, `F`)**
- **제외:** 부산(PUS)·제주(CJU) 출발 및 국내선(`excluded_pus` 등에 참고 기록만 남기고 계산/인덱스 제외), 일반석(`E`·`X`)은 계산 제외 (`special_events`에 일반석 전용 스페셜이 있을 경우 `in_scope: false` 및 `scope_note`로 구분 기록)

---

## 3. JSON 구조 (`air/data/bonus-hotpick.json`)

- `source`: `verified_at`(ISO-8601 `+09:00`), `pages[]`(확인한 URL별 `verified_at` 갱신)
- `purchase_period`, `departure_window`, `period_defaults`: 공통 구매·출발·성수기 제외 기간
- `regions[]`: 지역별 할인 마일리지(`discount.oneway`, `discount.round`) 및 `cabins[].routes[]`
- `index[]`: UI 빠른 조회용 평탄화 배열(`o`, `d`, `cabin`, `event`, `region`, `discount_oneway`, `discount_round`, `flights`, `all_flights`, `period_start`, `period_end`, `purchase_start`, `purchase_end`, `excluded`)
- `counts`, `excluded_pus`, `notes`, `no_chart`
- `special_events[]`: 스페셜 프로모션 배열(`id`, `title`, `url`, `cabin`, `booking_class`, `in_scope`, `scope_note`, `purchase_period`, `event_period`, `excluded`, `regions`, `index`)

---

## 4. 배포 및 검증 체크리스트

1. `air/data/bonus-hotpick.json` 수정 후 JSON 문법 검증 (`python3 -m json.tool air/data/bonus-hotpick.json > /dev/null`)
2. `counts` 및 `index[]` 개수와 `regions[]` 노선 수 일치 확인
3. `source.verified_at` 및 `source.pages[].verified_at` 현재 KST 시각 갱신
4. `git pull --rebase origin main` 후 `air/data/bonus-hotpick.json` 커밋·푸시
5. CI 통과 후 `https://dailyfoodfighter.com/air/mileage/` 실서버 접속 → 보너스 핫픽 할인 표시·기준일 정상 반영 확인
