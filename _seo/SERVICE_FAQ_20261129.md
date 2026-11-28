# 서비스 메뉴 SEO — FAQ·메타·내부링크 보강 (2026-11-29)

9개 메인 서비스 메뉴를 실제 검색어(대한항공 마일리지 좌석·마일리지 계산기·연봉 실수령액·미슐랭 맛집·공포탐욕/VIX·힐튼 포인트·이달의 카드 캐시백)로 노출시키기 위한 전수 점검·보강 기록.

## 점검 결과(작업 전)

- 12개 서비스 페이지 모두 `FAQPage` 구조화 데이터 **0건**. `/cal/*` 계산기 가이드만 FAQ 2문항(FAQPage 포함) 보유.
- `/cal/salary`·`/cal/interest`·`/cal/estate`·`/cal/miles` 제목이 "~ 사용법" 형태로 검색어와 무관.
- `/air/mileage` `<title>`이 "공제표 | …", `<h1>`이 "공제표"로 키워드 없음. `/air/first` `<h1>`도 "일등석 전용".
- `/macro/`·`/benefits/`·`/map/`은 서비스 간 내부 링크가 사실상 없음(푸터·홈 링크만).

## 반영 내용

| 페이지 | 본문 FAQ | FAQPage JSON-LD | 제목·H1 |
|---|---|---|---|
| `/` | 6문항 | 6 | 메타 설명 키워드·길이 정리 |
| `/blog/` | 5문항 | 5 | 메타 설명 보강 |
| `/cal/` | 5문항 | 5 | — |
| `/cal/salary/` | 4문항(기존 2 + 신규 2) | 4 | "연봉 실수령액 계산기 \| 4대보험·소득세·퇴직금·실업급여" |
| `/cal/interest/` | 4문항 | 4 | "예금·적금 이자 계산기 \| 대출 원리금 상환·금리 비교" |
| `/cal/estate/` | 4문항 | 4 | "부동산 세금 계산기 \| 취득세·양도세·보유세·중개보수" |
| `/cal/miles/` | 4문항 | 4 | "대한항공 마일리지 계산기 \| 마일 가치·보너스 항공권 비교" |
| `/air/` | 6문항 | 6 | H1 안에 부제 "대한항공 보너스 좌석 조회" 추가 |
| `/air/mileage/` | 6문항 | 6 | title·H1 → "대한항공 마일리지 공제표" |
| `/air/first/` | 5문항 | 5 | H1 → "대한항공 일등석 보너스 좌석" |
| `/map/` | 5문항 | 5 | — |
| `/macro/` | 6문항 | 6 | — |
| `/hotel/` | 5문항 | 5 | — |
| `/card/` | 6문항 | 6 | 플랫폼 4→5(뱅크샐러드) 표기 정정 |
| `/games/` | 5문항 | 5 | — |
| `/benefits/` | **미적용** | 미적용 | 아래 참고 |

- 계산기 가이드 FAQ 8문항 추가(`_data/calculator_guides.yml`) — 연봉 실수령액·퇴직금/실업급여, 예금 이자·이자소득세, 취득세·양도/보유세, 마일 1마일 가치·왕복 마일.
- 관련 서비스 링크: air ↔ mileage ↔ first ↔ cal/miles, macro ↔ card ↔ benefits, hotel ↔ air/card/map, cal ↔ air/card/macro/benefits, map ↔ map 하위 4종.
- `sitemap.xml` `static_lastmod` → `2026-11-29T08:30:00+09:00`.

## `/benefits/` 미적용 사유 — 소스에서 처리해야 함

`/benefits/`는 `apps/benefits`(SvelteKit)가 만든 프리렌더 HTML이고, `<body>`가 곧 하이드레이션 루트다(`document.currentScript.parentElement`). body에 정적 FAQ를 넣으면 하이드레이션 직후 문서 맨 위로 재배치되어 히어로 위에 붙는다(실서버 확인 후 원복, `f82c95d`).

→ 후속: `apps/benefits/src/routes/` 페이지 컴포넌트에 FAQ 섹션 + `FAQPage` JSON-LD를 추가하고 `npm run build:blog`로 재빌드한다(이 작업 환경에 node/npm 없음).

## 재현 방법

    python3 _seo/boost_service_seo_20261129.py   # 이미 적용된 파일은 SKIP

`boost_service_seo_20261129.py`가 페이지별 FAQ 문구를 갖고 있고, 같은 문구를 본문(`.svc-faq`)과 `FAQPage` JSON-LD 양쪽에 넣는다. 문구를 고칠 때는 스크립트의 `PAGES`를 고친 뒤 다시 실행하거나, 이미 적용된 페이지는 직접 고칠 때 본문과 JSON-LD를 함께 고쳐야 한다(둘의 문구가 달라지면 리치 결과 대상에서 빠질 수 있음).
