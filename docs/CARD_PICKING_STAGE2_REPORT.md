# 피킹률 계산기(/card/picking/) 2차 상세 혜택 적용 보고서

- 기준 저장소: `heewon-yu/dailyfoodfighter` `main`
- 자료 확인일: **2026-12-10**
- 데이터 원천: `/workspace/stage2-99/ALL_118_CARDS_REPORT.json` (10개 카드사 118장 전수, 카드사 공식 상품설명서·약관)
- 화면: `https://dailyfoodfighter.com/card/picking/`

## 1. 무엇을 바꿨나

1. **118장 전체를 2층 혜택 구조로 분리**
   - `확정 월 혜택(confirmedMonthly)` — 전월실적을 충족하고, 지정 가맹점·결제수단·건당 최소금액·횟수 같은 상세 조건 없이 **업종 합계만으로** 받는 기본 할인·적립.
   - `조건부 최대 월 혜택(conditionalMaxMonthly)` — 상세 조건을 **모두 충족**했을 때의 월 최대 혜택.
   - `conditionSummary` — 핵심 걸림돌 1줄 요약(예: `건당 2만↑ · 7영역 분산 · 영역별 4천`).
2. **정렬 전환**
   - 기본: **확정 혜택순**. 확정 월 혜택을 월 총사용액으로 나눈다.
   - 전환: **[최대 혜택순]** — 조건부 최대 월 혜택 기준.
   - 두 정렬 모두 **월 총사용액 대비 피킹률**(`confirmedRate`, `conditionalRate`)로 정렬한다. 연회비는 참고로 표시하고 바우처와 함께 순위에서 제외한다.
3. **입력은 기존 16개 월 소비 항목 그대로** — 거래 건별 입력 없이 업종 합계만으로 계산한다. 모든 비교는 **전월실적 충족 가정**이며 화면 상단·계산 기준·표 캡션에 명시한다.
4. **신규 발급 캐시백·첫해 전용 혜택은 반복 월간 혜택과 분리** — 1년차 피킹률에만 반영한다(기존 정책 유지).

## 2. 산식

```
확정 월 혜택      = Σ(업종 사용액 × 무조건 기본율, 업종·통합 한도 적용)
조건부 최대       = 확정 + Σ(조건 충족 시 추가분, 카드별 한도·영역 통합 한도 적용)
유지 피킹률        = (월 혜택 × 12 + 연 바우처 − 연회비) ÷ 연간 사용액 × 100
1년차 피킹률       = (월 혜택 × 12 + 연 바우처 + 신규 캐시백 − 연회비) ÷ 연간 사용액 × 100
```


## 3. 데이터 구조 (`card/picking/picking-data.json`)

각 카드에 아래 필드가 추가됐다.

| 필드 | 설명 |
| --- | --- |
| `confirmedMonthly` / `confirmedRate` | 예시 소비 기준 확정 월 혜택·비율 |
| `conditionalMaxMonthly` / `conditionalRate` | 조건부 최대 월 혜택·비율 |
| `conditionSummary` / `conditionGap` | 1줄 조건 요약 / 조건부 추가분 |
| `condCats` | 조건부 업종 규칙(브라우저가 같은 계산을 재현) |
| `conditionTags` | 조건 태그 |
| `condExcluded` | 확정층에서 빼고 조건부로 옮긴 업종 |
| `layers` | 위 값의 묶음(정적 HTML·JS 공용) |

카드 상태는 `benefitStatus`(`verified_base`·`verified_conditional`·`verified_no_base`)로 유지하고, 이제 **118장 전부가 순위 계산에 들어간다**(기존 `reviewOnly` 41장 → 0장). 조건부 혜택만 있는 카드는 확정 0으로 표시된다.

## 4. 이번에 정정한 기존 오류

| 카드사 | 정정 내용 |
| --- | --- |
| 신한 | Air One 연회비 **해외겸용 51,000원**(국내전용 49,000원) / SOL트래블 국내 추가 **1.5%(총 2%)** 조건부 분리 / Deep Store 할인 매출 전월실적 제외 명시 / Discount Plan+ **전월 40만원** 시작·150/180만은 Monthly 리워드 / The CLASSIC-Y 생활할인 **전월 30만원** / 신한 모두의카드 **30만원 미만 0원** / Simple Plan+ 업종 구분 없이 **국내 1.5%·해외 2% 단일** |
| 삼성 | `K-패스 삼성카드` → **`모두의카드 삼성카드`(AAP1830)** / iD SIMPLE 관리비·임대료·세금·공과금 **0%**(업종 제거) / THE iD. 1st 일상·쇼핑·여가 **1.5%**·해외 3% / iD PLATINUM·SELECT 계열 기본율 재확인 |
| 현대 | 에너지플러스 **GS칼텍스 전월실적 제외**·전월 40만 / NOL 4영역 10%·**월 2.5만/3.6만** / 대한항공카드 300 해외·직판 **3마일** / **마일 단가 10원 통일** / 알파벳 B·H·O, Summit·Green Edition4·M **기본 1.5% + 추가 5%** |
| 하나 | JADE Classic 특별 1.5%/1.2%·50% 영역 조건부 분리 / 스카이패스 아멕스 **해외 2마일** / 원더카드 2.0 FREE 우대 분리 / MOVING 5모드 영역·한도 반영 |
| 우리 | THE SHOPPER 1% / ALL Premium 특별 2~3P·월 2,000P / SHOPPING+ **3구간(30/70/120만)** / **마일 10원 통일** / ROUTINE 모바일 연회비 22,000원 병기 |
| KB | WE:SH Travel 연회비 **실물 25,000원**(모바일 19,000원) / K-패스카드는 공식 표기 '모두의카드' 병기 / My WE:SH·YOU Wish·YOU Prime·NEED Pay 지정 할인 2층화 |
| NH | `K-패스카드(신용)` → **`NH 모두의카드(신용)`** / zgm 할인카드 **일 1만·월 4만 한도**, 후불교통·택시 할인·실적 제외 / FLEX·play·streaming·Easy 세부 조건·한도 반영 |
| BC·IBK·롯데 | 19장 규칙·한도·K-패스 반영(모두의카드·케이뱅크 히든·LOCA 365·LIKIT Eat/Play 등) |

## 5. 미확인·보류

- 카드별 `unconfirmedFields`(예: 신규 발급 중단·변경 예정, 발급 채널 프로모션)은 `stage2-99/ALL_118_CARDS_REPORT.json`에 남아 있으며 화면 순위에는 영향을 주지 않는다.
- 연 바우처·숙박권처럼 실제 사용 가치가 사람마다 다른 항목은 자동 합산하지 않고 '내 카드 직접 계산'에서 입력받는다(기존 정책).
- 거래 단위 구간 할인은 확정층의 기본율과 최대층을 분리한다. 최대층은 같은 업종의 적격 소비를 한 건에 결제할 수 있다고 가정하되, 서로 다른 업종 합계를 한 건으로 합산하지 않는다.

## 6. 갱신 가이드 (다음 카드 업데이트 때)

1. 카드사 공식 상품설명서·약관으로 바뀐 카드만 확인하고, `scripts/picking_benefit_layers.py`의 해당 카드 `conditional`·`removeConfirmed`·`tags`·`summary`를 고친다.
2. 상품명·연회비·전월실적 정정은 `scripts/picking_corrections_2026_12_10.py`(다음 회차에는 새 접미사 파일)에 추가한다.
3. 거래별 상세 규칙이 있는 카드는 `scripts/picking_transaction_rules.py`, 기본 적립 구성은 `scripts/picking_issuer_components.py`를 고친다.
4. 아래 명령으로 재생성·검증한다(저장소 루트 기준).

```bash
python3 scripts/build_picking.py
python3 scripts/test_picking.py
PATH=/workspace/.tools/node/bin:$PATH python3 scripts/picking_union_qa.py
PATH=/workspace/.tools/node/bin:$PATH node scripts/test_picking_parity.js
```

5. `card/picking/index.html`·`picking-data.json` 변경을 커밋하고 `main`에 푸시하면 Cloudflare Pages가 자동 배포한다. 배포 후 `https://dailyfoodfighter.com/card/picking/` HTTP 200과 표 정렬을 확인하고, `scripts/ping-indexnow.sh`로 IndexNow를 제출한다.
6. 이 문서의 §4 정정 표와 §7 검증 수치를 같은 커밋에서 갱신한다.

## 7. 검증 결과

- `scripts/build_picking.py`: 118장 재생성 완료.
- `scripts/test_picking.py`: 전체 PASS(기존 계산 + 신규 2층 구조 검사 12건 포함, `[8] 확정/조건부 2층 구조`).
- `scripts/picking_union_qa.py`: 118장 · 독립 카드사 기대값 383건 · Python/브라우저 JS 비교 1,209건 PASS.
- `scripts/test_picking_parity.js`: 118장 × 5 시나리오 계산·2층 값 브라우저/파이썬 일치, TOP5·빈 입력·HTML 검사 PASS.
- 카드 상태 분포: `verified_base` 63 · `verified_conditional` 42 · `verified_no_base` 13, 순위 미포함 0장.

## 8. 2026-12-10 최종 검수 — 확정·최대 혜택순

- TOP5의 두 피킹률은 모두 `선택한 월 혜택 ÷ 월 총사용액 × 100`. 연회비는 참고 표시만 하고, 바우처와 발급 캐시백도 순위에는 합산하지 않는다. 사용자가 직접 입력하는 별도 계산기의 연간·첫해 산식은 그대로다.
- 확정 혜택순이 기본이다. 최대 혜택순에서는 조건 충족을 가정한 추정치로 카드 순위·월 금액·피킹률을 동시에 갱신한다. 월 합계만으로는 실제 결제건별 자격·횟수·승인순서를 알 수 없으므로 카드사 실제 청구액을 보장하지 않는다.
- **중복 및 한도:** 쿠팡 와우카드의 쿠팡 내 2%와 쿠팡 외 0.2%는 같은 거래에 합산하지 않고, 조건 적용 한도를 넘는 잔여액의 기본 적립을 구분한다. 신한 Air One과 IBK포인트3.8은 공식적으로 추가 적립이므로 기본과 별도 한도를 함께 적용한다. iD SIMPLE의 1%는 월 합계가 최소 건당 기준에도 못 미치면 적용하지 않는다.
- **전수 검산:** 118장 × 69개 입력 = 8,142건에서 확정·최대 금액, 비율 분모, 연회비 변경 불변성 및 Python/JS 일치를 확인했다. 별도 카드사 예상금액 383건과 1,209개 교차 검사, Jekyll 및 375px·1440px 필터 전환도 통과했다. 공식 조건을 다시 확인한 수정은 [쿠팡 와우](https://news.coupang.com/archives/64440/), [신한 Air One](https://www.shinhancard.com/pconts/html/card/apply/credit/1187901_2207.html), [IBK포인트3.8](https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0003&PDGR_CD=11&PDLN_CD=12&PDTM_CD=347) 및 [삼성 iD SIMPLE](https://www.samsungcard.com/personal/card/showroom/UHPPCA0212M0.jsp) 등에서 확인했다.

## 9. 조건부 최대 금액 및 결과 화면 후속 검수

- 화면의 ‘혜택 있음’과 구판의 기본 혜택 기준 집계를 없앴다. 최대 순위는 카드별 월 혜택 금액을 총사용액으로 나눈 값으로 결정하며, 펼침 목록은 선택한 순위의 금액 산출 근거를 표시한다. 카드 비교 결과의 바우처·숙박권 안내는 모든 카드에서 제거했다. 직접 계산기는 별도 기능으로 유지한다.
- 새로 확인해 최대 산식에 반영한 8장: [디지로카 Las Vegas](https://m.lottecard.co.kr/app/LPCDXAA_V020.lc)(건당 구간, 월 10만원), [IBK포인트(신용)](https://www.ibk.co.kr/cardbiz/detailBizNew.ibk?PDCD=0001&PDGR_CD=11&PDLN_CD=12&PDTM_CD=347)(건당 구간, 월 5만P), [zgm Easy](https://card.nonghyup.com/servlet/IpCc2021R.act?CD_WRS_SQNO=99910635)(국내 온라인 2%, 월 10만P), [I-Mileage](https://www.bccard.com/app/card/view/common/CreditCardMain.do?gdsno=103401&mbkNo=003)(월 별도 합계 반올림 및 추가 2천 마일), [삼성 & MILEAGE PLATINUM](https://www.americanexpress.com/ko-kr/network/credit-cards/samsung/and-mileage-platinum-card.html)(지정 업종 특별 적립), [현대 대한항공카드](https://www.hyundaicard.com/koreanair/pc/html/hub_kal1.html) 060·120·the First Edition2(해외 및 확인 가능한 지정 업종).
- 118장 중 추가 최대 산식 98장, 현재 추가 산식 없는 비교 카드 20장. 예시 소비에서는 79장 최대 혜택이 확정 혜택보다 높았다. 이는 전체 118장의 모든 공식 부가혜택을 재확인했다는 뜻이 아니다. 기본층과 같아진 카드를 ‘추가 혜택 없음’으로 단정하지 않는다. 16개 입력으로 별도 구분되지 않는 대한항공 원화 직판 항공권, 일부 특급호텔·골프, 미확인 실적별·가맹점별 조건은 검토 대상으로 남겨 둔다.
- 전수 회귀는 118장 × 77개 입력(9,086건)에서 계산·비율·연회비 불변과 Python/브라우저 일치성을 비교한다. 실제 브라우저에서 표시하는 세부 금액 합계도 해당 층의 월 혜택과 대조한다. 두 모드 모두 연회비·바우처·신규 발급 캐시백을 비교 피킹률에 반영하지 않는다.

## 2027-01-02 월간 후보 갱신

- 카드고릴라 2026-12-01~31 확정 TOP100(공식 [월간 차트](https://www.card-gorilla.com/chart/top100?date=2026-12-01&term=monthly)), 상품 ID 100개, 원래 45장과 중복 제거 후 118장. 후보 교체 7종(기존 7종은 차트 이탈이지 단종이 아님). 신한 The BEST-XO, DIGILOCA SKYPASS, LOCA LIKIT, LOCA Professional, BeV Ⅲ, the Orange, ALL 우리카드 Infinite 공식 상품 안내 및 조건 확인. 이전 7장 산식은 회귀 테스트에 보존. 신규 발급 중단 3종은 그대로 기존 보유자 참고. IBK K-패스는 IBK 모두의카드(신용)으로 공식명 갱신.
- 카드별 공식 근거와 신규 확인일은 생성 JSON `detailUrl`·`verifiedOn`. 16개 입력으로 구분할 수 없는 BEST-XO 간편결제·택시, ALL 호텔, Orange 웰니스 등은 안내만 남김. 상품권·신규 이벤트·연간 보너스는 월 산식에 합산하지 않음.
- ECB 2026-12-31 EUR/KRW 1406.06 적용, ALL 1P=28.1212원.
