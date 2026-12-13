# DailyFoodFighter SEO 감사 (2026-12-13 KST)

## 1. PR과 브랜치

`audit/seo-static-2026-12-13` → `main` 검토용 초안. 기준 커밋은 `493230d290b60b8f163b5ffffadaa1702949f83f`.
Cloudflare Git 통합의 공식 건너뛰기 접두사 `[CF-Pages-Skip]`를 사용한다. 운영·프리뷰 배포, main 머지, IndexNow 신청, 검색도구 설정 변경은 수행하지 않는다. 이 문서는 Jekyll에서 제외된 `docs/`에 둔다. 비공개 분석 도구 수치는 공개 PR에 기록하지 않는다.

## 2. 발견한 문제

| 심각도 | 위치 | 재현 근거 / 적용 기준 |
|---|---|---|
| 중간 | 블로그 글 공통 head, `_plugins/responsive_post_images.rb` | 210편 중 206편은 본문이 WebP 후보를 제공하지만 head가 원본 JPEG를 먼저 받도록 지시했다. 토마토 글을 375px·1440px Chrome에서 각각 검증하자 두 포맷이 모두 요청됐다. **claude-seo 기술·이미지 / marketingskills 기술 SEO**: LCP 후보를 미리 로드할 때 실제 선택 리소스와 맞춘다. |
| 중간 | `_layouts/default.html` → `/assets/css/style.css` | 빌드 시각이 쿼리 키라 CSS가 그대로여도 배포마다 캐시 키가 바뀌었다. 산출물 약 40.9 kB(압축 전). **claude-seo 기술 SEO / marketingskills 기술 SEO**: 차단 스타일시트의 재사용, 중복 전송 감소. |
| 중간 | `/hotel/` 상단 본문 | 기존 소개는 포인트/현금가 비교는 설명하지만, 그 문단만 인용하면 요금 및 숙박권 표시가 실시간 예약 보장처럼 읽힐 여지가 있었다. 관측 시각은 아래 표에 이미 있었으므로 상단 문단에서 비교 범위와 확인 경로를 함께 제시했다. **geo-seo-claude citability**: 독립된 문단, 구체적 서비스명, 단정 피하기; **claude-seo GEO**: 출처·시점이 있는 읽을거리. |
| 낮음 | `/feed.xml`, `/feed-ko.xml`, 두 공통 레이아웃 | 혼합 한·영 피드가 HTML의 RSS 자동 찾기에서 English RSS로 표기됐다. 한국어 피드는 채널 제목에서 현재 사이트명과 생활 도구 성격이 드러나지 않았다. **네이버 RSS 가이드 / marketingskills 온페이지**: 사이트·채널 제목 일관성, 제출 호스트와 URL 일치. |
| 중간, 추가 확인 | `/air/`, `/air/route/`, `/air/calendar/`, `/air/first/` | 공통 검색어는 반복되지만 대표 조회·노선 목록·달력·일등석으로 검색 의도가 다르다. 목록/달력 메타의 ‘잔여 좌석/잔여석’은 실제 수량이 아닌 관측 표식이라는 본문과 표현이 어긋난다. **marketingskills seo-audit / programmatic-seo**: 페이지별 기대 정합성과 질의×URL 중복을 분리. 중복 순위 경쟁은 계정 데이터 없이 확정하지 않는다. |
| 낮음, 보류 | 공통 `WebSite` JSON-LD, `/about/`·`/privacy/` 한·영 URL | 동일 WebSite ID의 언어가 홈에서는 한·영, 하위의 반복 정의에서는 한국어 하나다. 파싱 오류는 아니며 이미 돌아가는 구조화 데이터 개편은 재수행하지 않았다. 소개·개인정보 페이지는 한·영 범위/문구가 완전히 대응하지 않아 경로 이름만으로 hreflang을 붙이지 않았다. **claude-seo schema/hreflang, marketingskills schema/international SEO**: 페이지 유형·보이는 내용·상호 번역 확인. |

그 밖의 정적 점검:
- HTML 문서 413개, 사이트맵 373개. 사이트맵 중복·noindex·리디렉션 대상·산출물 없는 URL·canonical 불일치 각 0. 모두 홈에서 HTML 링크 3단계 이내(숨은 메뉴의 HTML 링크 포함). 사이트맵 대상의 title·description 누락/정확한 중복·H1 개수 이상 0. HTML에 있는 img의 alt 속성 및 크기 속성 누락 0. 장식용 빈 alt는 결함이 아니다.
- hreflang 선언 218쪽(글 210쪽 모두 포함): 좌우 대응, 자가 참조, canonical, 대상 문서 점검 통과. 영어 영양학 허브 `/en/`의 한국어 대응은 전체 서비스 홈 `/`가 아니라 `/blog/`다.
- JSON-LD 1,753블록 문법 통과. 글 BlogPosting·탐색경로, 홈 WebSite, 대표 도구 WebApplication 및 노선 WebPage·FAQ 매칭을 확인했다. 모든 유형의 검색 결과 기능 자격을 인증했다는 뜻은 아니다.
- 리디렉션 규칙의 대상 파일 존재 및 404 문서의 noindex 확인. 운영 CDN의 실응답 301/308/404, WAF 봇 챌린지는 이 로컬 검사에서 미확인. robots의 Yeti·Googlebot·검색용 AI 크롤러 허용과 광고용/학습용 구분을 검토했고 기존 접근 정책은 건드리지 않았다.
- 페이지별 템플릿 품질: 노선 54개에 각자 공제표·표식·월별 표와 설명이 있다(뉴욕·나리타·베이징 표본 포함). 17개 복지 지역 noindex 유지. 블로그 210편 모두 답변 먼저 제시하는 블록이 있으며, 토마토 등 표본은 100g 기준과 출처를 제공한다. 이 구조가 실제 AI 인용을 보장하지 않으며 작성자의 경험 여부는 판정하지 않았다.
- 성능: 홈 사용 폰트 두 개가 로컬 WOFF2·`font-display:swap` 사용. AdSense는 304개 정적 페이지에서 async 태그 확인. 실제 모바일/PC LCP·INP·CLS 개선율은 주장하지 않는다.
- 네이버: 홈 소유확인 메타 존재, Yeti 허용, 한국어 RSS 122항목·약 3.04 MB, 단일 호스트·유효 XML. 별도 도구에 제출됐는지는 이 정적 검사만으로 판정하지 않는다.

### 참고 저장소별 실제 적용

1. [AgriciDaniel/claude-seo @ b209a09](https://github.com/AgriciDaniel/claude-seo/tree/b209a09/skills): `seo-technical`의 robots·색인·크롤 깊이·LCP 리소스, `seo-hreflang`의 왕복·자가·canonical, `seo-schema`의 JSON-LD 문법과 유형, `seo-content`/`seo-geo`의 출처·한계·인용 가능한 문단.
2. [coreyhaines31/marketingskills @ 64d38bd](https://github.com/coreyhaines31/marketingskills/tree/64d38bd/skills): `seo-audit`의 기술·온페이지·다국어 체크, `programmatic-seo`의 템플릿별 실제 고유 데이터·의도, `schema`(현 저장소의 schema-markup 스킬)의 보이는 내용과 유형 확인.
3. [zubair-trabzada/geo-seo-claude @ 989cae0](https://github.com/zubair-trabzada/geo-seo-claude/tree/989cae0/skills): `geo-citability`의 문단 독립성·대상·범위, `geo-crawlers`/`geo-technical`의 robots·페이지 robots·헤더 설정 구분. 영문 단어 수와 가중 점수를 한국어에 강제하지 않았다.
4. [Ryze-AI-Adgent/open-seo-mcp-claude-skills @ 8a41725](https://github.com/Ryze-AI-Adgent/open-seo-mcp-claude-skills/tree/8a41725/skills): `seo-audit`의 색인 사유·노출/CTR/순위 분리와 `ai-visibility`의 GA4 실유입 분리. 기존 로그인으로 확인한 1차 수치만 별도 비공개 보고; 새 연결·키·Ryze는 사용하지 않았다. 집계 기간이 서로 다르며 AI 유입은 인용 수나 검색 노출 수와 동치가 아니다.

공식 참조: [Google hreflang](https://developers.google.com/search/docs/specialty/international/localized-versions), [Google 구조화 데이터 정책](https://developers.google.com/search/docs/appearance/structured-data/sd-policies), [Google AI 검색](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), [반응형 이미지 preload](https://web.dev/articles/preload-responsive-images), [네이버 RSS·사이트맵](https://searchadvisor.naver.com/guide/request-feed), [Cloudflare 배포 생략](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/).

## 3. 고친 내용

- `_includes/seo-post-image-preload.html`, `_plugins/responsive_post_images.rb`, 두 레이아웃: 한 함수에서 picture와 preload의 WebP 목록/크기를 계산한다. 후보가 없는 글은 종전 이미지 preload를 사용하고, WebP 미지원 브라우저를 위해 원래 img는 유지한다.
- `_plugins/shared_css_fingerprint.rb`, `_layouts/default.html`: 배포 시각 대신 CSS 내용 기반의 SHA-256 접두사로 버전 지정. 스타일 내용은 불변.
- `_includes/seo-rss-links.html`, 두 레이아웃, `feed-ko.xml`: 한·영 혼합 및 한국어 채널 표시를 실제 구성에 맞춤. URL·GUID·글 본문 유지.
- `hotel/index.html`: 기존 소개에 비교 범위, 관측 한계, 실제 예약 확인처 반영. 기능·레이아웃 불변.
- `scripts/check_seo_assets.py`: 빌드 산출물 회귀 검사. 기존 항공 Python 테스트 두 개는 이미 반영된 문구를 검증하도록 단언만 갱신했다.

## 4. 고치지 않은 것과 이유

- 요청에서 제외한 PR #30–34, 홈 변경, 혜택 지역 noindex, 사이트맵 자동 갱신은 재작업하지 않았다.
- `_posts/` 변경 없음. 210편 빌드 결과에서 body 바이트가 모두 같았다. 사이트맵·robots·redirects·headers 파일도 빌드 전후 동일.
- canonical·hreflang·기존 JSON-LD는 명백한 색인 차단을 확인하지 않아 유지했다. 약관의 한·영 번역 동등성, 실제 검색어 경쟁, 색인 성과, AI 인용률은 추정하지 않았다. 새로운 AI 전용 파일, 봇 정책, 광고·태그 설정 변경은 없다.
- 기존 main의 항공·호텔·지도·게임 테스트 문제는 운영 기능이나 테스트 기준을 임의로 낮춰 해결하지 않았다. 전체 테스트가 녹색으로 확인되지 않으므로 PR은 초안이다.

## 5. 검증

- 기존 ruby:3.3/Jekyll 환경에서 `JEKYLL_ENV=production jekyll build --disable-disk-cache`: 기준·수정 빌드 통과. 기존 SEO Actions의 로컬 SEO 검증 블록과 `bash -n scripts/ping-indexnow.sh` 통과. IndexNow는 실행하지 않음.
- `python3 scripts/check_seo_assets.py <build>`: 게시물 210편, 일치하는 WebP preload 206편, RSS 2개 통과. `python3 scripts/check_sitemap_coverage.py <build>` 373 / 373, `python3 scripts/verify_air_route_pages.py` 54 / 54 통과.
- 로컬 Chrome 375·1440px 토마토 글: 기존 JPEG와 WebP 두 요청 → 수정 후 해당 WebP 한 요청, 표시 성공. 원본 JPEG 파일 242,155바이트의 불필요한 재요청을 이 표본에서 제거. 네트워크 바이트·CWV 개선율은 미추정.
- `python3 -m unittest discover -s scripts -p 'test_*.py'` 22개, `python3 -m unittest discover -s hotel/scripts -p 'test_*.py'` 112개, 복지 collector 폴더에서 `python3.11 -m unittest discover -s tests -p 'test_*.py'` 84개, 복지 Node 테스트, 카드 union/all-layers 및 JS 계산 동등성 검사 통과.
- 기존 main에서 재현한 항공 manifest 캐시 버전/시각, 공식 링크 및 월 전체 보기 브라우저 테스트, 호텔 초기 UI/시각, 지도 모듈 로딩 테스트가 전체 테스트 통과를 막는다. 게임 브라우저·PGlite 검사도 현 환경에서 통과하지 않았다. Android 빌드 및 실서버 호출 검증은 이 정적 PR에서 수행하지 않았다.

## 6. D1 영향

API 함수, SQL·마이그레이션, Worker/바인딩, 수집기, 스냅숏, CDN 규칙에 변경 없음. 새 런타임 fetch 없음. 변경은 정적 HTML·Liquid·빌드 플러그인·문서·테스트에 한정된다. D1 비용 회귀는 모의 D1 fixture의 항공 refresh reads/write minimization과 호텔 API cost/refresh reads로 검사해 통과했다. 실제 D1 및 실서버 API 요청·플랜 변경은 하지 않았으며 전후 운영 트래픽량이 동일하다는 뜻은 아니다.

## 7. 운영자가 직접 할 일

- 초안의 기존 실패를 분리 해결하고, 합칠 시점은 운영자가 결정. Google의 사이트맵 접수와 색인 수는 별개다. 새 배포를 승인한 뒤 Search Console에서 발견됨/미색인 대표 URL 몇 개의 Google 선택 canonical, 마지막 크롤링, 실시간 HTTP 결과를 확인한다.
- 네이버 서치어드바이저의 `/sitemap.xml`, `/feed-ko.xml` 제출 및 수집 상태를 확인한다. 이미 성공이면 중복 제출하지 않는다.
- Search Console 질의×페이지 데이터를 기간이 충분히 쌓인 뒤 비교. GA4에서 AI Assistant의 소스/방문 페이지를 같은 기간으로 분해하고, Search Console의 Google 생성형 AI 노출과 별도로 해석한다.
