# 마일지도(/air/) 메인 초기 HTML·빅키워드 SEO 규격

2026-12-12 적용. 대상: `air/index.html`(마일지도 메인)과 `scripts/generate_air_home_summary.py`.

## 왜 바꿨나

- 구글 검색에서 `대한항공 보너스좌석 조회` 류 빅키워드로 경쟁 사이트(Flot.ee — `대한항공 마일리지 보너스 좌석 조회 | Flot.ee`)가 상위에 있고, 우리 `/air/` 는 제목이 `마일지도 — …` 로 브랜드가 앞에 있었다.
- 메인의 초기 HTML(자바스크립트 실행 전)은 `데이터 확인 일자 불러오는 중…` / `검색 결과: 데이터 불러오는 중` 뿐이어서, 검색 로봇과 비JS 방문자에게는 좌석 정보가 전혀 보이지 않았다.

## 제목·헤딩·메타 (2026-12-17 수정)

| 위치 | 값 |
| --- | --- |
| `<title>` | `마일지도 \| 대한항공 마일리지 좌석 조회` |
| `<h1>` | `마일지도 · 대한항공 마일리지 좌석 조회` + 부제 `국제선 프레스티지·일등석` |
| `meta description` / `og:description` / `twitter:description` | `마일지도에서 대한항공 보너스 좌석을 로그인 없이 조회하세요. …` |
| `og:title` / `twitter:title` | `<title>` 과 동일 |
| JSON-LD `WebApplication.name` / `alternateName` | `name` = `마일지도`, `alternateName` = `대한항공 마일리지 좌석 조회`·`대한항공 보너스 좌석 조회` |

- 2026-12-17: 구글에서 `마일지도` 단독 검색이 `/air/calendar/`(h1 `마일지도 달력/지도`)로 가던 것을 `/air/` 메인이 대표로 잡히게 브랜드 `마일지도`를 제목·h1 맨 앞에 둔다. 빅키워드 `대한항공 마일리지 좌석 조회` 는 띄어쓰기 그대로 h1과 제목에 유지한다.
- 본문 첫 문장·요약 표 제목에는 빅키워드를 먼저 쓴다.
- 검색어는 붙여쓰기(`보너스좌석`)와 띄어쓰기(`보너스 좌석`)를 본문에서 함께 노출한다.

## 초기 HTML 인기 노선 요약 (`AIR-BONUS-SUMMARY`)

`air/index.html` 의 아래 두 마커 사이는 **손으로 고치지 않는다.**

```
<!-- AIR-BONUS-SUMMARY-START -->
… 생성 블록 …
<!-- AIR-BONUS-SUMMARY-END -->
```

검색 결과 위의 데이터 기준 문구(`#air-updated`)도 같은 스크립트가 갱신한다.

```
<!-- AIR-DATA-NOTE-START -->데이터 기준 … 수집 스냅숏 …<!-- AIR-DATA-NOTE-END -->
```

- 생성: `python3 scripts/generate_air_home_summary.py`
- 검사: `python3 scripts/generate_air_home_summary.py --check` (스냅숏과 다르면 exit 1)
- 스냅숏이 갱신되면(`air/data/preview/index.json` 의 `snapshot` 변경) 노선 페이지(`scripts/generate_air_route_pages.py`)와 **함께** 다시 돌린다. 두 스크립트는 같은 판독 규칙(`collect_availability`)을 쓰므로 기준 시각이 일치한다.
- **2026-12-23부터 자동**: 스냅숏 발행기(`milemap-collector` `scripts/live_dom_collector/publication.py`)가 스냅숏 커밋을 만들 때 `generate_air_route_pages.py` 와 함께 `generate_air_home_summary.py`(및 `--check`)를 실행하고 `air/index.html` 도 같은 커밋에 넣는다. 수동으로 돌렸을 때와 결과가 같으며, `--check` 가 실패하면 발행을 멈추고 기존 배포를 유지한다(새 크론·D1 읽기 없음).
- D1 을 읽지 않는다. 커밋된 스냅숏 JSON 만 읽으므로 `rows_read` 부하가 0 이다.
- JS 로딩 뒤의 검색·필터·달력 기능은 이 블록과 무관하다(블록은 `#air-bonus-summary` 섹션 하나만 추가).

### 표에 쓰는 값

- 대표 노선 30개(일본 5·중국/동북아 4·동남아/괌 8·북미 5·유럽/중동 6·대양주 2), 가는 편 기준.
- 칸 값은 **보너스 좌석 표식이 확인된 날짜 수**만 쓴다: `11일 · 조회 31일` / `표식 없음 · 조회 28일` / `미조회 28일 달력 미열림` / `자료 없음`.
- 좌석 수(잔여 N석)·예약 가능 인원은 **만들지 않는다.** 항공사가 공개하지 않는 값이다(노선 상세 페이지와 같은 원칙).
- 공제 마일은 `air/data/award-chart.json` 의 프레스티지 평수기/성수기 편도 값.

## 내부 링크 앵커

`/air/` 로 들어오는 진입 링크의 앵커 텍스트에 `대한항공 보너스좌석 조회` 를 반영했다: 사이트 메인 카드·FAQ(`/`), `/cal/`, `/card/`, `/hotel/`, `/games/`, `/air/status/`, 그리고 `/air/mileage/`·`/air/first/`·`/air/calendar/`·`/air/guide/` 푸터.

## 확인 명령

```
python3 scripts/check_milemap_publication.py            # 스냅숏 정합성
python3 scripts/generate_air_home_summary.py --check    # 메인 요약 최신 여부
python3 scripts/test_generate_air_home_summary.py       # 생성기 계약 테스트 8건
```
