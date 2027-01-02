# 이달의 카드지도(/card/) 아키텍처

`https://dailyfoodfighter.com/card/` — 카드 발급 캐시백과 용도별 추천 카드를 정리한 참고용 비교 페이지.
카드 발급·결제를 대행하지 않으며, 발급 실적 수수료를 받지 않는다.

- 파일: `card/index.html` (Jekyll 미가공 정적 HTML, `_config.yml`의 include 없이 그대로 복사됨), `card/og-card.jpg`
- 공용 스타일: `/air/assets/air-app.css`를 불러오고, `card/index.html`의 인라인 `<style>`에서 **딥 앰버/골드 팔레트**(`--gold:#b45309`, `--gold-600:#d97706`, `--gold-700:#92400e`)로 CSS 변수만 덮어쓴다. `/air/`(블루)·`/hotel/`(퍼플)·`/macro/`(에메랄드)·`/cal/`(코랄/인디고)와 겹치지 않게 하기 위한 규칙이다.
- 인덱싱: `<meta name="robots" content="index, follow">`, canonical `https://dailyfoodfighter.com/card/`, `sitemap.xml` 등록, IndexNow 제출(`scripts/ping-indexnow.sh`).

## 화면 구조

| 요소 | 내용 |
| --- | --- |
| 히어로 | 제목 `이달의 카드지도`, `비공식 참고용 비교 도구`·`최종 확인 2026년 11월 27일` 표기 |
| 탭 1 `🎁 이달의 발급 혜택` | 5개 플랫폼(네이버페이·카카오페이·아정당·카드고릴라·뱅크샐러드) 요약 카드 → 카드사×플랫폼 실수령 매트릭스(5열) → 대표 카드 8장 조건표 → 주의사항 5가지 → 공식 링크 5개 |
| 탭 2 `🏆 유형별 추천 TOP 5` | 9개 유형 3×3 카드 그리드 → 선택한 유형의 TOP 5 카드(연회비·전월실적·**실적 포함/실적 제외/할인·적립 결제건** 3줄 표기·혜택·배지·링크) |
| 푸터 | 참고 자료 고지, 관련 서비스(/air/·/hotel/·/cal/·/macro/), 신뢰 페이지 링크 |

탭과 유형은 `?tab=issue|top`, `?type=<slug>` 쿼리로 딥링크되며, JS는 탭 전환·유형 전환만 담당한다(데이터는 모두 HTML에 정적으로 존재 → 크롤러가 읽을 수 있음).

## 데이터 구조

카드 1건은 다음 필드를 가진다(HTML `article.card-item`).

| 필드 | 설명 |
| --- | --- |
| `name` / `issuer` | 카드명·발급사 |
| `annualFee` | 국내전용/해외겸용 연회비 (예: `국내 47,000원 / 해외 49,000원`) |
| `preMonth` | 전월실적 (`없음` 또는 `50만원 이상`) |
| `perfIn` | **실적 포함** — 전월실적에 합산되는 결제(예: 일시불·할부 전체, 공과금·통신요금 납부 포함, 관리비 포함) |
| `perfOut` | **실적 제외** — 합산되지 않는 결제. 카드사 상품설명서 원문 기준으로 카드별 기재(예: 삼성 대중교통·택시, 롯데 택시·고속버스·통행료, IBK 후불교통) |
| `perfDiscount` | **할인·적립 결제건** — 혜택을 받은 결제가 실적에 `포함`인지 `제외`인지와 근거를 한 줄로 표기. 실적 조건이 없는 카드는 `실적 조건 없음` 한 줄로 대체 |
| `benefits[]` | 핵심 혜택 2~3개 |
| `badges[]` | 라운지·등급·수수료 면제 등 서브 정보(예: `더라운지 연 2회`) |
| `detailUrl` | 카드고릴라 카드 상세(카드사 공시·이용조건 기반) `https://www.card-gorilla.com/card/detail/{idx}` |

발급 캐시백(탭 1)은 `카드사 × 플랫폼` 매트릭스(실수령 만원)와 대표 카드 조건표로 나뉜다.
`실수령 = 주요(기본) 캐시백 − 연회비`로 계산하고, `최대 혜택`은 별도로 설명만 한다.

## 9개 유형 분류 기준

| # | 유형(slug) | 분류 기준 | 연결 |
| --- | --- | --- | --- |
| 1 | 마일리지 적립 `mileage` | 대한항공(스카이패스) 적립 카드 중심. 아시아나는 통합 절차로 제외 | `/air/`, `/cal/miles/` |
| 2 | 브랜드 호텔·호캉스 `hotel` | 아코르(ALL)·메리어트·힐튼 제휴, 숙박권·엘리트 등급 | `/hotel/` |
| 3 | 여행 · 해외결제 · 해외직구 `travel` | 해외 결제 적립·할인률 2% 이상 신용카드 중심(삼성 iD GLOBAL·IBK포인트3.8·알파벳카드T). 트래블카드는 환전·수수료 면제용으로 1~2장만 유지 | `/air/`, `/hotel/` |
| 4 | 주유·자동차 `fuel` | 리터당 할인, 정비·세차·주차, 차량유지비 적립 | — |
| 5 | 쇼핑·백화점·마트 `shopping` | 온라인몰·백화점·대형마트·쿠팡 특화 | — |
| 6 | 무조건·간편결제 `simple` | 전월실적 조건 없는 적립/할인 + 네이버페이·카카오페이 특화 | — |
| 7 | 대중교통·카페·편의점·구독료 `transit` | K-패스, 스타벅스, 편의점, OTT·정기구독 | — |
| 8 | 프리미엄 `premium` | 연회비 50만원 이상이면서 **공개 신청 가능**한 카드만. 초대·별도 자격 심사(the black, KB HERITAGE Exclusive)와 다른 유형 중복 카드 제외 | — |
| 9 | 통신비·아파트관리비·공과금 `utility` | 자동납부 할인 + **할인 대상과 전월실적 인정은 별개**임을 카드별 3줄 표기로 명시(Mr.Life·LOCA 365 포함 / YOU Prime·알파벳R·올바른 FLEX 제외) | — |

각 유형은 TOP 5만 노출하며, 신규 발급이 종료된 카드는 넣지 않는다(카드고릴라 `is_discon` 확인).

## 카드 선정 원칙 (2026-11-27 확정)

1. **카테고리 중복 금지** — 45장(9유형×5장)의 카드 상품이 서로 겹치지 않는다. 같은 브랜드의 다른 상품(알파벳카드S·R·T, K-패스 IBK·삼성)은 별개 상품이므로 허용하되, 동일 상품이 두 유형에 들어가면 안 된다. 배포 전 `card/detail/{idx}` 링크 ID의 중복 0건을 확인한다.
2. **특수 발급·초대제 제외** — 현대 the black(초청), KB HERITAGE Exclusive(별도 자격 심사)처럼 일반 신청이 막힌 카드는 프리미엄에서도 넣지 않는다.
3. **다양성** — 한 유형 안에서 특정 브랜드·트래블카드에 쏠리지 않게 한다(3번 여행 유형은 트래블카드를 1~2장으로 제한).
4. **다중 출처 검증** — 카드고릴라 한 곳에 의존하지 않고 카드사 공식 상품 페이지·뱅크샐러드·네이버 카드검색·카카오페이 카드연구소를 교차 확인한다. 값이 갈리면 카드사 공식 페이지를 우선한다.
5. **전월실적은 카드별 약관 기준** — 카드사 공통 요약으로 뭉개지 않고, 상품설명서의 `전월 이용금액 제외 대상`과 `할인 적용 매출` 조항을 카드별로 확인해 3줄(포함·제외·할인건)로 표기한다.

## 발급 혜택 출처 5곳

| 플랫폼 | 용도 | 링크 |
| --- | --- | --- |
| 네이버페이 카드 | 카드사별 11월 이벤트·최대 혜택, 신청 경로 | `https://card.pay.naver.com/home/promotion/event` |
| 카카오페이 카드연구소 | 카드사별 이벤트·상세 조건(응모·이용기간·지급일) | `https://card-hub.kakaopay.com/events` |
| 아정당 카드 | 카드사별 이벤트 목록, 기본 혜택·추가 혜택 구분 | `https://www.ajd.co.kr/card/event/list` |
| 카드고릴라 | 이달의 캐시백 비교 글, 카드 상세(연회비·전월실적·공시 혜택) | `https://www.card-gorilla.com/contents/detail/4351`, `https://www.card-gorilla.com/card/detail/{idx}` |
| 뱅크샐러드 | 발급 캐시백 실수령(주요 캐시백 − 연회비), 카드사별 최고 채널 | `https://www.banksalad.com/card` |

보조 대조: 카드사 공식 공지, 카드 비교 집계(플랫폼별 실수령 표), 네이버 카드검색·카카오페이 카드연구소의 상품 조건. 한 곳에서만 확인된 값은 본문에서 그 사실을 밝힌다.

## 갱신 규칙

- 기준일을 화면 상단(`최종 확인 …`)과 `sitemap.xml`의 `static_lastmod`에 함께 반영한다.
- 정기 갱신은 매월 2일·16일 10:00 KST다(아래 국제브랜드·피킹률 절과 같은 주기). 5개 플랫폼 실사 → TOP 5 순위·단종 여부·카테고리 중복 0건 점검 → 배포한다. 이전 문서의 ‘매월 5일’ 표기는 2026-12-14 감사에서 실제 갱신일(12-02 기준 데이터)과 맞지 않아 바로잡았다.
- `card/index.html`을 고친 커밋에서는 반드시 `python scripts/build_card_pages.py`를 다시 돌리고 `--check`가 OK인지 확인한다. 2026-12 호텔 TOP 5 교체(de5ae65a9) 뒤 재생성을 빠뜨려 13개 주제 페이지·`card-data.json`이 허브와 다른 카드를 보여 준 사례가 있다.
- 최대 혜택은 광고성 숫자이므로 기본 혜택(실수령)을 먼저 쓰고, 추가 조건은 별도 문장으로 적는다.
- 확인할 수 없는 수치는 추측해 채우지 않고 "카드사 공식 페이지 확인"으로 남긴다.

## 국제브랜드 등급 혜택 (`/card/network-benefits/`, 2027-01-02)

- 2027-01-02 혜택 갱신: Visa Infinite 공식 등급·컨시어지 상시 안내, [아고다](https://www.visakorea.com/ko_kr/visa-offers-and-perks/agoda/173296?locale=ko_kr)·[GHA](https://www.visakorea.com/ko_kr/visa-offers-and-perks/gha-%EB%94%94%EC%8A%A4%EC%BB%84%EB%B2%84%EB%A6%AC/173472?search=313) 2027.12.31, [미쓰이](https://www.visakorea.com/ko_kr/visa-commercial-offers/mitsui-outlet-park-mitsui-shopping-park/172904) 2027.11.30. Visa 2026 전체 안내장 만료 항목 비노출. [아멕스 여행](https://www.americanexpress.com/ko-kr/network/benefits/travel/)의 국내 호텔 할인 기간 2027.01.01~12.31 확인; [다이닝](https://www.americanexpress.com/ko-kr/network/benefits/dining/)·[SELECTS](https://www.americanexpress.com/ko-kr/network/benefits/selects/)·[쇼핑](https://www.americanexpress.com/ko-kr/network/benefits/shopping/)·[Hertz](https://www.americanexpress.com/ko-kr/network/benefits/offers/offer01.html) 현재 안내로 교체(별도 종료일 미표기). 아멕스 호텔스닷컴·Expedia 신규 예약은 2026.12.31 종료; 기존 적격 예약 투숙 2027.06.30. Mastercard 통합 안내는 2026판 유지, [Hotels.com](https://specials.priceless.com/ko-kr/offers/Hotels.com_%28%ED%95%9C%EA%B5%AD%29?Oid=202602010002&issuerId=201808088888&productId=202004080004) World 10% 및 [Expedia](https://www.expedia.co.kr/lp/b/mastercard) 8% 예약 2027.01.31/숙박 2027.06.30, [HoteLux](https://specials.priceless.com/en-ap/offers/HoteLux_%28Benefits%29?Oid=202411201397&issuerId=201812040072&productId=201812040571) Elite 12개월+신규 1,000P 등록 2027.09.30, [World APAC 골프](https://specials.priceless.com/en-ap/offers/Mastercard_APAC_Golf_-_World?Oid=202108300011&issuerId=201812040003&productId=202207280001) 한국 발급 본인 카드 50% 4회 2027.01.15까지. 2026 종료 혜택 중 연장 불명인 국내호텔·Trip.com·면세점은 비노출.
- 2027-01-02 상품 변동 점검(공식 공개 자료의 검색·열람 범위): 현대 the Purple 및 AMEX Platinum Edition2 신규 이벤트, 하나 JADE 신청 경로, 삼성 TITANIUM 공식 카드상세, 신한 THE BOON 신규 신청 및 구형 중단 기록, KB 공식 premium catalog, 롯데 Hilton 상품·발급 행사, 우리 공식 PREMIUM·ALL 카드 목록, NH 카드 카탈로그와 위 레아 스카이패스/포인트 상세, BC 공식 카드 상품 및 REXⅡ World 등급 확인. 9사 모두 대표 공식 자료를 대조했으나 전체 개별 신청 화면/모든 브랜드 약관의 2027년판까지 확인한 것은 아니므로 신규·단종 확정 변경은 없고 12/22 목록(13/13/27) 유지. 미확인은 0개 신규 발급이라는 뜻이 아니다. Visa 개별 행사는 공식 인덱스 내 약관, Amex 여행·다이닝·쇼핑·SELECTS는 직접 HTTP 200, Mastercard 개별 행사는 공식 Priceless Specials에 노출된 약관 및 Expedia 공식 예약 페이지 교차 대조. 직접 HTTP 요청에서 Mastercard는 403, Visa 일부 개별 행사는 JS 전용으로 응답 본문 재검증 불가. 별도 우회하지 않았다. AMEX 공식 발급사 7개사 목록에서 우리·NH는 제시되지 않으며 나머지 7사 카탈로그는 기존 중단 상품도 수록될 수 있으므로 신청 가능 판단에는 별도 발급사 근거 필요.

- 2026-12-16 혜택 안내 갱신: [Mastercard 공식 안내장](https://www.mastercard.com/content/dam/mccom/ap/shared-regional-assets/Premium-Mastercard-Services-9-Nov-2026.pdf) 기준 Trip.com 호텔 15%·미화 100달러 한도, 전용 경로·USD 결제, 항공 3%·액티비티 5%, 12월 31일 또는 예산 소진 시 종료. 카드 목록의 기존 확인일과 종수는 유지한다.

Visa Infinite · AMEX Platinum · Mastercard World의 브랜드 공통 혜택과 해당 등급 신용카드 목록을 분리한다. 페이지는 `card/network-benefits/index.html`, 진입 링크는 `card/index.html`의 14개 주제에 있다. 기존 카드지도 CSS와 `CollectionPage`, `BreadcrumbList`, `ItemList`, `FAQPage`를 유지한다.

- **브랜드 공통표:** 카드사 전용 프로모션, 카드별 전월실적·발렛 횟수·바우처 금액은 수록하지 않는다. 아멕스 발급사 선택 서비스는 표·각주·FAQ에 “카드사가 제공하기로 한 경우에만”을 표시한다. 선택 서비스를 일반 플래티넘의 공통 혜택으로 표시하지 않는다.
- **공식 근거:** Visa Korea Infinite·Visa Concierge, American Express Korea 다이닝·여행·쇼핑/라이프스타일·SELECTS 및 발급사별 안내, Mastercard Korea World·최신 Premium Mastercard Services·카드사 상품 안내장의 브랜드 운영 기간을 대조한다. 공식 상시 안내 또는 확정 해지·종료일을 적고, 개별 프로그램·예약일·투숙일은 분리한다. 확인되지 않은 값은 추정하지 않는다.
- **카드 목록(2026-12-09 9개사 전수조사):** 현재 신규 발급·등급·연회비가 확인된 신용카드만 카드사·상품·(아멕스 등급)·해당 브랜드 연회비·핵심 유형 형식으로 싣는다. 카드명은 공식 상품 안내에 연결한다. 전수조사 대상은 **현대·하나·삼성·신한·KB국민·롯데·우리·NH농협·BC 9개사**이고, 확인 결과는 **Visa Infinite 12종 / AMEX Platinum 13종 / Mastercard World 25종(총 50종)**. 동일 상품군의 포인트·마일리지 선택형이나 AVENUEL 세부 회원등급을 한 행으로 합칠 수 있으며, JADE Classic·Flex처럼 서로 다른 브랜드에 해당하면 각 브랜드에서 센다.이다.
  - **카드사별 확인 경로:** 비자=비자코리아 `find-a-card/visa-infinite` 발급사·상품 목록 + 카드사 상품 안내, 아멕스=아멕스코리아 `network/credit-cards/{현대,롯데,하나,삼성,신한,kb,bc}` 발급사 페이지 + 카드사 상품설명서의 `PLATINUM`/`PLATINUM ELITE`/`THE PLATINUM` 표기, 마스터=카드사별 「Mastercard World 공통·선택서비스 안내(PDF)」의 대상 카드 목록 + 카드사 상품 페이지의 `국제브랜드 서비스` 문구.
  - **브랜드 선택형:** 하나 JADE Classic(비자 시그니처·마스터 월드·아멕스 플래티넘·UPI 다이아몬드), 롯데백화점 Flex(마스터 월드·아멕스 플래티넘 엘리트), KB HERITAGE Classic(스카이패스형만 월드, 할인형은 마스터 플래티넘)처럼 브랜드에 따라 등급이 달라지는 상품은 두 표에 모두 싣고 각주로 “선택 시에만 적용”을 밝힌다.
  - **제외:** 초대 전용 현대 the Black, 신규 발급 중단 삼성 American Express Platinum·Gold·Green, 신한 The ACE, 하나 CLUB1 100, 현대 구형 월드 카드 4종. 롯데 플래티넘 위버스카이·L.CLASS L20/L60은 신규 발급 확인 자료가 없으면 표에 넣지 않는다. KB HERITAGE Classic 할인형은 Mastercard Platinum, 신한 The ACE BLUE LABEL은 Visa Infinite(선택 시)이며 World는 아니다. 체크·선불은 제외.
  - **신규 발급 판정:** 해당 등급의 기존 회원용 혜택 PDF만으로 발급 가능이라고 적지 않는다. 공식 공시·상품 신청 경로에서 현재 발급을 별도로 확인한다. 표 아래의 미확인은 해당 회사가 등급 카드를 제조하지 않는다는 의미가 아니다.
- **2026년 기간(과거 기록 · 현재 판매 기간은 위 2027년 갱신 참조):** 아멕스·마스터카드의 호텔스닷컴·Expedia 8%, 비자의 호텔스닷컴 최대 8%·Expedia 8%는 각 브랜드 전용 경로에서 예약 2026.12.31, 숙박 2027.06.30까지. 마스터카드 상반기 골프는 2026.06.30 종료, 후속 APAC 골프는 지역별 공식 표기가 달라 공통 기한을 단정하지 않는다.
- **llms.txt 유지:** 루트 `llms.txt`의 `/card/` 목록에 `https://dailyfoodfighter.com/card/network-benefits/` 한 줄(브랜드 공통 혜택 + 9개 카드사 대표 신용카드)을 항상 둔다. 새 서브페이지를 추가하면 이 목록도 같은 커밋에서 갱신한다.
- **카드 접기 UI:** 카드가 많은 섹션은 브랜드별 `<details class="card-topics">`로 접는다(기본 접힘). `<summary>` 안에 `<h3>브랜드명 <small>N종 · 포함 카드사</small></h3>`를 넣어 접힌 상태에서도 종수·카드사가 보이게 하고, 본문은 `<div class="card-topics__body">`로 감싼다. 스타일은 `card/assets/card-topics.css`의 `.card-topics`(딥 앰버·골드, `--gold-line` 테두리, `▾` 회전)만 쓰고 새 임의 스타일을 만들지 않는다. 접힌 HTML에도 표가 그대로 있어 크롤러는 읽을 수 있다.
- **갱신·검증:** 매월 2일·16일 10:00 KST 카드지도 정기 갱신에 함께 수행한다. 원격 `main`을 fetch한 임시 worktree에서 변경 카드를 확인·수정한다. `dateModified`와 최종 확인일, 화면 FAQ와 JSON-LD를 일치시킨다. Jekyll·sitemap·390/1280px·운영 배포 확인 후 `scripts/ping-indexnow.sh`로 `/card/network-benefits/`와 `/card/`를 제출한다. 변경이 없다면 확인일만 바꿔서 재배포하지 않는다.

AVENUEL은 SAPPHIRE·PURPLE·ORANGE 개별 신청만 확인했다. BLACK·EMERALD 및 우리 ROYAL BLUE M은 신규 발급 근거 미확인으로 구분한다. 기존 안내장과 현재 발급은 서로 다른 증거다.

### 카드사별 수록 목록 (2026-12-09 기준 · 2026-12-22 변경분)

| 카드사 | Visa Infinite | AMEX Platinum 계열 | Mastercard World |
| --- | --- | --- | --- |
| 현대카드 | 5종: the Purple; 대한항공카드 the First Edition2; 제네시스 현대카드 the Honors; the Red Stripe Edition2; SC제일은행-the Red Stripe Edition2 | 1종: American Express The Platinum Card® Edition2 | 신규 발급 확인 없음 |
| 하나카드 | 2종: JADE First Centum; JADE First | 3종: 하나 스카이패스아멕스 플래티늄; CLUB H 아메리칸익스프레스 리저브; JADE Classic | 6종: JADE Classic; CLUB Leaders 10; CLUB Leaders 5; CLUB Leaders 8; CLUB Leaders 15; CLUB1 200 (스카이패스형) |
| 삼성카드 | 2종: THE iD. TITANIUM (포인트); 메리어트 본보이 더 프레스티지 삼성카드 | 2종: American Express® Reserve; & MILEAGE PLATINUM (스카이패스) | 3종: THE iD. 1st; THE iD. PLATINUM (포인트); 신세계 THE S PRESTIGE |
| 신한카드 | 1종: THE BOON SVIP | 2종: Air One; The CLASSIC Air | 4종: 싱가포르항공 크리스플라이어 더 베스트; The BEST+ (스카이패스형); The BEST-XO (포인트형·스카이패스형); Remember BLACK 신한카드 The BEST-XO |
| KB국민카드 | 1종: HERITAGE Exclusive | 1종: HERITAGE Reserve (포인트형·스카이패스형) | 4종: HERITAGE Smart; HERITAGE Classic (스카이패스형); BeV Ⅴ (스카이패스형); BeV Ⅴ (포인트형) |
| 롯데카드 | 신규 발급 확인 없음 | 3종: 힐튼 아너스 아멕스 프리미엄; 힐튼 아너스 아멕스; 롯데백화점 Flex 카드 | 2종: 롯데백화점 AVENUEL; 롯데백화점 Flex 카드 |
| 우리카드 | 2종: TWO CHAIRS W; ALL 우리카드 Infinite | 신규 발급 확인 없음 | 2종: the OPUS blue; the OPUS silver |
| NH농협카드 | 신규 발급 확인 없음 | 신규 발급 확인 없음 | 3종: 위카드; 위 레아카드 (포인트); 위 레아카드 (스카이패스) |
| BC카드 및 제휴은행 | 신규 발급 확인 없음 | 1종: REXⅡ (TOP형) | 3종: 더 아우름 카드; REXⅡ 카드; 광주전남愛사랑 HONORS V2 CARD |

수록 행 합계: 13 / 13 / 27 (53행). 12/22 확인 변경분: 에블라 단종 및 메리어트 삼성·THE BOON SVIP·THE S PRESTIGE·HONORS V2 추가. World Elite 등급인 신한 ACE Elite는 정확한 World 목록에서 제외. 카드명 링크는 페이지 본문에 둔다.


## 피킹률 계산기(`/card/picking/`) — 확정·조건부 2층 구조 (2026-12-10)

- 화면은 `card/picking/index.html`(정적 계산 결과 포함)과 `card/picking/picking-data.json`(브라우저 재계산용), 계산 JS `card/assets/picking.js`로 이뤄진다.
- 입력은 16개 월 소비 항목만 쓰고 **전월실적 충족을 가정**한다. 혜택은 **확정(조건 없는 기본)**과 **조건부 최대(상세 조건 충족 시)**로 나눠 표시하며, `conditionSummary` 1줄로 걸림돌을 보여 준다.
- 기본 정렬은 **확정 혜택순**(확정 월 혜택을 월 총사용액으로 나눈 피킹률), 버튼으로 조건을 모두 충족한 **최대 혜택순**으로 전환한다. 연회비·바우처는 두 정렬의 계산에서 제외하고, 전환은 예시와 사용자 입력 결과 모두 적용된다.
- 카드 규칙 원천: `scripts/picking_benefit_layers.py`(조건부 규칙), `scripts/picking_corrections_2026_12_10.py`(상품명·연회비·전월실적 정정), `scripts/picking_issuer_components.py`·`scripts/picking_transaction_rules.py`(기본 적립·거래별 규칙).
- 생성·검증: `python3 scripts/build_picking.py` → `test_picking.py` → `picking_union_qa.py` → `test_picking_parity.js`(node). 상세 정책·정정 내역·갱신 절차는 `docs/CARD_PICKING_STAGE2_REPORT.md`.
- 상태값: `verified_base`(기본 확인)·`verified_conditional`(조건부 확인)·`verified_no_base`(공통 기본 없음, 조건부만). 118장 모두 순위에 포함한다.

## 관련 문서

- `docs/CARD_ARCHITECTURE.md` (이 문서)
- `docs/CARD_PICKING_STAGE2_REPORT.md` (피킹률 계산기 2차 상세 혜택 보고서)
- `docs/WRITING_MANUAL.md`, `docs/GPT_CODEX_MASTER_SPEC.md`
- 콘텐츠 원칙: `/editorial-policy/`

- 2027-01-02: 기존 45장 + 카드고릴라 2026년 12월 확정 TOP100 정확한 ID 중복 제거 118장, 후보 7종 교체. 이전 차트 산식 독립 회귀 유지, 신규 7건만 공식 조건 검증. `picking_monthly_2027_01_02.py`와 `picking_chart_2026_12.json`에서 월간 차트·신규 규칙 관리. `maxBaseCats`는 전월 최대 조건 가정의 기본율만 바꾼 사본이며 확정 기본율과 분리; 지정 추가 적립 대체에서 기본 중복 방지. 건당 고정 할인은 확인된 `rewardStepSpend/Gain` 산식 적용. 기존 IBK K-패스(신용) 공식명 IBK 모두의카드(신용).
