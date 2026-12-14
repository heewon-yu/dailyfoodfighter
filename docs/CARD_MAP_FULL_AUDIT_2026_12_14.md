# 이달의 카드지도(/card/) 메뉴 전수 감사: 2026-12-14

- 기준 커밋: `origin/main` bc4ac061f, 작업 브랜치: `fix/card-map-full-audit-2026-12-14`
- 운영 대조: 2026-12-14에 17개 URL을 받아 main과 비교했다. 차이는 Cloudflare가 넣는 `</main>` 뒤 스크립트 2줄뿐이다. `card-data.json`, `picking-data.json`, `picking.js`, `card-topics.css`는 바이트 단위로 같다. 따라서 운영본은 main과 같은 버전이며, 아래 오류는 모두 운영에서도 재현된다.
- 카드별 공식 약관 대조(118장)는 `audit/card-picking-official-2026-12-16` 브랜치와 `docs/CARD_PICKING_OFFICIAL_AUDIT_2026_12.md`가 맡는다. 이 감사는 그 작업과 겹치지 않도록 피킹 산식 파일(`picking_*.py`, `picking-data.json`)을 건드리지 않았다. 해당 문서 기준 현재 상태는 미착수 45장, 나머지는 부분 또는 공식 대조다. 118장 공식 대조는 아직 완료되지 않았다.

## 1. 데이터 흐름

| 메뉴 | 원본 | 수집 방식 | 생성 명령 | 배포 산출물 | 기준일 |
|---|---|---|---|---|---|
| /card/ 허브 | `card/index.html`(사람이 직접 수정) | 수동. 5개 플랫폼·카드사 공지 실사 | 없음(원본 그 자체) | `card/index.html` | 2026-12-02 |
| 주제 13개(cashback·events·benefits·performance·no-spending·mileage·maintenance·lounge·hotel·travel·oil·premium·telecom) | 허브 + `scripts/card_topics.py`(문구) + `card/_src/card-verification.json` | 수동 | `python scripts/build_card_pages.py` | `card/<주제>/index.html`, `card/data/card-data.json`, `card/assets/card-topics.css` | 2026-12-02 |
| network-benefits | `card/network-benefits/index.html` 직접 작성 | 수동(브랜드·카드사 공식) | 없음 | 같은 파일 | 2026-12-09 |
| picking | `scripts/card_picking_*.py`, `picking_*.py` + 허브 | 수동 + 검증 스크립트 | `python scripts/build_picking.py` | `card/picking/index.html`, `picking-data.json`, JS `card/assets/picking.js` | 2026-12-10 |
| spending-exclusion-example | 직접 작성 | 수동 | 없음 | 같은 파일 | 표기 없음 |

- 자동 갱신 워크플로는 없다(`.github/workflows`에 카드 관련 항목 없음). D1·Supabase를 쓰지 않는 정적 파일이다.
- 허브를 수정했다면 같은 커밋에서 `build_card_pages.py`를 다시 실행해야 한다. 이번 감사의 E1이 그 단계를 빠뜨린 경우다.
- 건수 대조
  - 허브: 9유형×5 = 45장 → `card-data.json` 45장 → benefits·performance 각 45행.
  - 주제별: hotel·mileage·travel·oil·premium 각 5, lounge 11, no-spending 15, telecom 9, maintenance 3.
  - 피킹: 118장 → `picking-data.json` 118장 → 계산 대상 118장. 상태는 verified_base 63, verified_conditional 42, verified_no_base 13. `picking_union_qa`가 118장, 1,209건 비교를 통과했다.
  - network-benefits: 12 / 13 / 25 = 50행. 문서 표기와 같다.

## 2. 메뉴별 요약

| 메뉴 | 사용자 목표 | 구성 | 계산·선정 기준 | 검증 결과 |
|---|---|---|---|---|
| 허브 /card/ | 이번 달 발급 혜택, 유형별 TOP5 | 탭 2개, 플랫폼 5개, 매트릭스, 대표 8장, 9유형 TOP5 | 실수령 = 기본 캐시백 − 연회비. TOP5는 편집 선정(자동 금액 순위 아님) | 대표 8장 실수령을 수기 검산해 모두 일치. 조건부 금액 2건 확인 필요(§4) |
| cashback | 채널별 최고 실수령 | 플랫폼별 표, 카드사×채널 | 허브와 같음. ‘–’는 행사 없음, ‘0’은 실수령 0원 | 허브와 같은 데이터 |
| events | 응모·지급·환수 조건 | 조건표, 주의 5가지 | 편집 선정 | NH 올바른 FLEX 삼성월렛 신청은 12.15 마감. 다음 정기 갱신 12.16 전에 마감됨(§4) |
| benefits | 유형별 혜택 비교 | 45장 표, 필터 | 허브 TOP5 그대로 | 재생성으로 허브와 일치 |
| performance | 실적 포함·제외 | 45장 3줄 표기, 필터 | 카드별 약관 문구에서 파생한 플래그. 표기가 없으면 unknown | 재생성으로 허브와 일치 |
| no-spending | 기본 무실적 카드 | 표 | `preMonth`에 ‘없음’ 포함 | E3·E4 수정 |
| mileage·hotel·travel·oil·premium·telecom·maintenance·lounge | 주제별 비교 | 표, 장단점, FAQ | 허브 유형 TOP5 또는 플래그 필터 | 호텔·라운지는 E1 수정 |
| network-benefits | 브랜드 공통 혜택 | 공통표 3개, 카드 50행 | 브랜드 공통 혜택만. 발급사 선택 서비스·실적·발렛은 제외 원칙 | 원칙 준수. 12개 행사가 2026.12.31 종료 예정이라 1월 갱신 필요. E2 수정 |
| picking | 내 소비 TOP5 | 16개 입력, 확정순·최대순, 직접 계산 | 피킹률 = 월 혜택 ÷ 16개 입력 합계 × 100. 연회비·바우처·첫해 캐시백은 순위에서 제외. 동점은 금액, 그다음 이름 순 | 예시 검산 일치(§3). E5 수정 |
| spending-exclusion-example | 할인 결제 실적 예시 | 설명 1쪽 | 계산 없음 | performance에서만 연결됨. 기준일 표기 없음 |

## 3. 피킹률 독립 검산 (Node vm + 실제 브라우저, 공개 요청 없음)

| 입력 | 기대(수기) | JS | 브라우저 |
|---|---|---|---|
| 기타 123만 + 관리비 28만, 확정순 | 정석2 SUPER 1,230,000×2% = 24,600원, 24,600 ÷ 1,510,000 = 1.629% | 24,600 / 1.629% | 24,600원 · 1.63% |
| 같은 입력, 최대순 | IBK포인트(신용)는 건당 구간을 알 수 없어 확정 0.6%(7,380원), 최대 3.3%(40,590원) | 7,380 / 40,590 | 같음 |
| 0원 / 음수 / 문자 | 결과 없음, 안내 문구 | 총액 0 | 안내 문구 |
| 관리비 30만만 입력 | 관리비 적립 카드만 노출. 분모 30만 | BeV V 2,400원 | — |

- 순위 산식에 연회비가 없고, 모드를 바꾸면 금액·피킹률·순위가 함께 바뀌는 것을 `picking.js` render·renderStatic에서 확인했다.
- LOCA LIKIT 1.5/2.0의 국내 0.8/1.2%는 감사 브랜치가 공식 대조한 값이다(유지).

## 4. 오류 목록

| # | 심각도 | URL·파일 | 재현 | 실제 → 기대 | 근거 | 조치 |
|---|---|---|---|---|---|---|
| E1 | 높음 | /card/hotel/, lounge, performance, benefits, no-spending, `card-data.json` | 허브 호텔 TOP5 4위와 /card/hotel/ 4위 비교 | 일반 ‘힐튼 아너스 아멕스’(연회비 24.7만, 무실적) → 허브와 같은 ‘프리미엄’(49.7만) | 커밋 de5ae65a9가 허브만 수정 | 재생성. 생성기가 파비콘·애널리틱스를 직접 출력하도록 수정 |
| E2 | 중간 | 주제 13개 | 하단 ‘다른 비교 페이지’ | network-benefits 링크 없음(허브에서만 진입) → 모든 주제 페이지에 링크 | 링크 그래프 | `related_nav`에 추가 |
| E3 | 중간 | /card/no-spending/, /card/lounge/ | 제목의 ‘15장’, ‘10장’ | 고정 문자열이라 허브 변경 뒤 재생성하면 표와 어긋남(재생성 시 no-spending 14장, lounge 11장) → 제목과 표 개수 일치 | — | 제목·설명·FAQ의 장수를 표 개수에서 계산. 최종: no-spending 15장, lounge 11장 |
| E4 | 높음 | 허브·hotel·no-spending | 메리어트 2종 ‘실적 조건 없이 포인트·숙박권’ | 신한 더 베스트: 5P·3P는 전월 국내 30만원 이상, 숙박권은 청구주기 100만원 이상. 삼성 프레스티지: 추가 적립은 전월 100만원(월 1만P 뒤 2P), 라운지·호텔 할인은 50만원, 숙박권은 첫해 1,200만원. 힐튼 프리미엄은 포인트 무실적·라운지만 50만원인데 ‘50만원 카드’로 분류됨 | 신한카드 상품 1200288, Marriott.com 삼성 프레스티지 안내(2026-12-14 확인) | 허브 원본 수정 후 재생성. 피킹 데이터 영향 0장 |
| E5 | 낮음 | /card/picking/ | CSS 요청 | `/air/assets/milemap-app.css` 301 → air-app.css 직접 로드 | `_redirects` 7행 | 생성기와 페이지 수정 |
| E6 | 낮음 | `docs/CARD_ARCHITECTURE.md` | 갱신 규칙 | ‘매월 5일’과 ‘2일·16일’이 함께 적힘 | — | 2일·16일로 통일 |

### 수정하지 않은 항목(근거 부족 또는 다른 작업 범위)

- 대표 8장의 조건부 금액: 삼성 모니모페이카드 ‘VISA 3만원 상품권’(브랜드 선택 조건일 가능성)과 KB YOU Wish ‘카드론 동의 3만원’이 실수령에 들어가 있다. 행사 원문을 확인하기 전에는 바꾸지 않는다. 다음 12.16 갱신에서 확인한다.
- 네이버페이 요약 카드의 ‘신한 Deep Oil 16만’과 매트릭스 신한 16.3: 출처를 확인하지 못했다.
- NH 올바른 FLEX(삼성월렛 신청 12.15 마감): 12.16 갱신 전까지 하루 동안 종료된 행사가 노출될 수 있다. 화면에는 마감일이 적혀 있다.
- 무실적 표기 카드 중 삼성 & MILEAGE PLATINUM, ALL 우리 Premium, 알파벳카드T 등은 특별 적립의 실적 조건 여부를 이번에 공식 대조하지 않았다(미확인).
- `card/topic-data.js`: 어떤 페이지도 참조하지 않는 고아 파일이다(ce3e33e27 시절 잔재). 삭제 여부는 결정이 필요하다.
- /card/picking/에는 사이트 애널리틱스 블록이 없다(다른 카드 페이지에는 있음). 의도적인지 확인이 필요하다.
- 피킹 카드별 약관 대조와 산식(관리비 적립, MOVING LIFE 최대 등)은 감사 브랜치 범위다.

## 5. 테스트

- 새 테스트 `python scripts/test_card_pages.py`: 이 브랜치에서 전부 통과, `origin/main`에서는 19건 실패(E1~E5).
- 기존 테스트는 수정 전후 모두 통과했다. 대상은 `build_card_pages.py --check`(수정 전 main은 FAIL), `build_picking.py --base-release-check`, `test_picking.py`, `picking_union_qa.py`, `picking_all_layers_audit.py`, `picking_basic_qa.py`, `test_picking_parity.js`다.
- `build_picking.py --release-check`(full)는 main부터 verified_no_base 13장 때문에 NOT READY다. 이는 알려진 상태이며 새로 생긴 실패가 아니다.
- Windows 실행 주의
  - `PYTHONUTF8=1`이 필요하다. 없으면 cp949 디코드 오류가 난다.
  - `test_picking_parity.js`는 `python3`를 호출하므로 Windows에서는 `python`으로 바꿔 실행해야 한다.
- Jekyll 빌드는 로컬에 Ruby가 없어 실행하지 못했다. 카드 파일에는 front matter·Liquid가 없어 그대로 복사된다.
- 브라우저(Chromium 패널)
  - 390px: 17개 페이지 모두 문서 가로 넘침 없음.
  - PC: no-spending 표 확인.
  - 피킹: 계산·모드 전환 동작 확인.

## 6. 118장의 TOP5 진입 가능성 (2026-12-14 추가)

- 계산 후보: 118장 전부 포함된다. reviewOnly 0장이고, 어떤 입력에서도 혜택이 0원인 카드는 0장이다.
- 진입 점검: 349개 소비 패턴으로 확인했다. 패턴은 예시 1개, 16개 항목 각각 10만/30만/100만원 단독 입력 48개, 무작위 조합 300개다.
  - 확정순 TOP5에 한 번이라도 든 카드: 19장
  - 최대순 TOP5에 든 카드: 58장
  - 둘 중 하나라도 든 카드: 66장
  - 한 번도 들지 못한 카드: 52장
- 진입하지 못하는 원인
  1. 핵심 혜택을 16개 입력으로 셀 수 없다. 쿠팡·항공 직판·호텔·영화 횟수 같은 혜택은 조건 안내로만 표시된다. 예: 쿠팡 와우, 대한항공카드 060/120, 메리어트·힐튼 일반.
  2. 마일리지형은 1마일=10원 환산으로 약 1%다. 정률 2% 카드보다 낮게 나온다.
  3. **동점 컷오프를 카드명 순으로 자른다.** 해외 100만원 단독 입력에서 삼성 iD GLOBAL·알파벳카드T는 2.0%로 HERITAGE Smart·LOCA LIKIT 2.0과 같다. 그런데 이름 정렬에서 영문이 한글보다 앞서 이 두 장이 TOP5에서 빠진다. 계산 오류는 아니지만 선정 공정성 문제다.
- 3번 해결 방안
  - 방안 A: 5위와 같은 피킹률·금액인 카드를 모두 ‘공동 5위’로 함께 표시한다.
  - 방안 B: 동점 기준을 연회비 낮은 순으로 바꾼다.
  - 두 방안 모두 `card/assets/picking.js`와 생성기 정렬을 함께 고쳐야 한다. 이 파일들은 감사 브랜치가 크게 수정 중이므로 이번 PR에는 넣지 않았다.
- **3번 해결 (2026-12-14, 방안 A 채택)**
  - 5위와 월 혜택이 원 단위로 같은 카드는 공동 순위로 함께 표시한다. 순위는 1, 1, 3, 4, 4 방식이다.
  - 최대 10장까지 표시하고, 넘는 동점 카드는 장수만 안내한다.
  - 적용 위치: `picking.js`의 `pickTop`(입력 계산과 정적 재렌더 모두)과 `build_picking.py`의 `sheets`. `picking.js`는 v=17로 올렸다.
  - 해외 100만원 입력 결과: 2.0% 동점 8장 중 7장을 공동 4위로 표시하고 1장은 안내 문구로 처리한다. 삼성 iD GLOBAL과 알파벳카드T가 포함된다.
  - 회귀 테스트: `node scripts/test_picking_ties.js`(8건).
- 118장 반영 확인
  - JSON 118장(중복 0), 전체 표 118행, 카드명 118개 모두 표에 있다.
  - 예시 소비 기준으로 조건부 최대가 확정보다 큰 카드는 79장이다(상세 조건이 산식으로 반영됨).
  - 조건 태그가 있는 카드는 68장, 카드사 공식 구성요소 규칙이 있는 카드는 28장이다.
  - ‘추가 산식 없음’ 카드 20장은 단일 기본형이다.
  - 22장은 일부 조건을 산식에서 제외하고 안내만 한다. 예: 거래별 금액·시간·가맹점·횟수 한도.
  - 6장은 공식 대조는 했지만 산식에 반영하지 않았다(ISSUER_AUDITED_NOT_MODELED).

