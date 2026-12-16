# 영양 블로그 정리 기록 (2026-12-16)

`/blog/`를 기존 한·영 식재료·영양 블로그에서 **항공·호텔 여행 가이드**로 바꾸기 위한 1단계 작업입니다.
이 브랜치(`cleanup/blog-travel`)는 **삭제와 정리만** 담당합니다. 새 `/blog/` 목록·글 상세 화면과 가이드 6편은 별도 브랜치(GPT 담당)에서 채웁니다.

## 1. 삭제한 것

| 구분 | 내용 | 수량 |
| --- | --- | --- |
| 글 원본 | `_posts/*.md` (국문 110 + 영문 110) | 220 |
| 목록·분류 페이지 | `/blog/`(구 내용), `/category/{과일,채소,육류,수산물,ingredients}.html`, `tags.html` | 6 |
| 영문 블로그 | `en/index.html`, `en/tags.html`, `en/about/`, `en/contact/`, `en/privacy/`, `en/nutrition-calculator/`, `en/category/*.html` | 11 |
| 글 이미지 | `assets/images/*.jpg` (글에서만 쓰던 것 110종) | 110 |
| 반응형 이미지 | `assets/images/responsive/*.webp` (위 이미지의 축소본) | 206 |
| 자동 발행·템플릿 | `scripts/generate_new_posts.py`, `publish_20261109/11/12.py`, `update_and_publish.py`, `retitle_compact_20261127.py`, `_templates/post-template-{ko,en}.md`, 루트 `ingredients.md` | 9 |
| 전용 include | `_includes/ingredient-search.html`(블로그 검색), `_includes/seo-category-path.html`(식재료 카테고리 경로) | 2 |
| 식재료 계산기 | `nutrition-calculator/index.html`, `_includes/nutrition-calculator.html`, `_includes/nutrition-calculator-guide.html` | 3 |
| 검사 스크립트 | `scripts/check_internal_links.py` 추가(내부 링크 전수 점검) | +1 |

- 이미지 316개는 삭제 전 `_posts` 밖 참조를 전수 확인했습니다. 남아 있던 참조는 함께 삭제한 발행 스크립트뿐이었고, 로고·OG 이미지·서비스 아이콘·`assets/images/editorial-home/`은 그대로 둡니다.
- 구 URL은 **리다이렉트하지 않고 404**로 둡니다(대체 콘텐츠 없음). `/blog/` 자체는 같은 주소에서 200으로 열립니다.
- 전체 구 URL 목록: [`removed-urls.txt`](./removed-urls.txt)

## 2. 정리한 잔존물

- `sitemap.xml`(220개 글 URL 제거, 157개 URL로 정리) · `feed.xml` · `feed-ko.xml`(글 항목 제거, 서비스 허브 18개만 유지) · `_data/service_hubs.yml`
- `_redirects`: 옛 카테고리 301 20줄(과일·채소·육류·수산물 → 식재료 백과, 영문 카테고리, 퍼센트 인코딩·슬래시 없는 형태) 삭제
- `_data/sitemap_exclude.yml`의 `/tags/`·`/en/tags/`·`/en/contact/`, `_data/sitemap_lastmod.yml`의 삭제 URL 키
- `_data/responsive_images.yml`(글 이미지 목록) 비움, `_layouts/post.html`을 영양 전용 블록(영양표·식재료 카테고리·태그·USDA 인용) 없는 기본 글 골격으로 교체
- 사이트 문구: `_config.yml`(제목·설명), 홈(`index.html`), `/about/`, `/editorial-policy/`, `/privacy/`, `/contact/`, `404.html`, `llms.txt`, `manifest.webmanifest`(수정 없음 — 영양 언급 없음), `_layouts/default.html`(헤더 메뉴·푸터·구조화 데이터), `README.md`, `.github/copilot-instructions.md`
- 헤더 메뉴: `쓸모집 · 여행 가이드 · 소개` (구 `전체글 · 식재료 백과 · 태그 · English`)
- 워크플로: `.github/workflows/search-indexing.yml` — 글 고정 검사(양파/토마토 글, 태그 페이지)를 제거하고 공개 페이지 canonical·JSON-LD·사이트맵 실체 검사로 교체. `_posts/**`·`tags.html` 트리거 삭제, `blog/**` 추가
- 검사 스크립트: `scripts/check_seo_assets.py` — 옛 영양 글 잔존 검사(`/posts/`·`/en/`·`/tags/`·`/category/` 금지 목록, 글 편수 기대값)를 걷어내고 공개 페이지 CSS 지문 + RSS 2종 검사만 남깁니다. `_seo/verify_calculator_seo_20261130.py`에서는 없어진 계산기 2종 서버 검사를 뺐습니다.

## 3. 이 브랜치에 넣지 못한 것 — 워크플로 수정

`.github/workflows/search-indexing.yml`은 이 PR에 들어가지 않았습니다. 이 저장소에 연결된 GitHub App에 `workflows` 권한이 없어, 워크플로 파일이 바뀐 커밋은 푸시가 거부됩니다(remote rejected: refusing to allow a GitHub App to create or update workflow).

- 바뀐 워크플로 전문: [`search-indexing.yml.new`](./search-indexing.yml.new)
- 적용 방법: GitHub 웹 편집기에서 이 내용을 `.github/workflows/search-indexing.yml`에 붙여넣거나, `workflow` 스코프가 있는 토큰/사용자 계정으로 반영합니다.
- 그전까지 구 워크플로는 `토마토 글 canonical`·`태그 페이지`·`글 76편 이상`을 검사하므로 **머지 후 CI가 실패**합니다(배포는 Cloudflare Pages가 별도로 수행하므로 사이트에는 영향 없음).

## 4. 남겨 둔 것

- `/nutrition-calculator/`(55종 식재료 칼로리·단백질 계산기): 1단계에서는 글과 독립된 도구라 남겼으나, 2026-12-16 사용자 지시(`도구도 삭제 그리고 필수검사이런거삭제`)로 페이지·전용 include 2개를 삭제했습니다.
- `docs/`, `_seo/`의 과거 감사·기획 문서: 공개되지 않는 내부 기록이라 손대지 않음(과거 날짜의 보고서)
- 티스토리 백패커스·마일지도·힐튼포숙지도 수집기와 그 워크플로: 손대지 않음

## 5. 검증 방법

```bash
jekyll build
python3 scripts/check_seo_assets.py _site        # RSS·사이트맵에 옛 글 주소 잔존 0 확인
python3 scripts/check_sitemap_coverage.py _site  # 공개 페이지 = 사이트맵
python3 scripts/check_internal_links.py _site    # 깨진 내부 링크 0건 확인
```

CI(`.github/workflows/search-indexing.yml`)가 위 세 검사를 모두 돌리고, 모든 공개 페이지의 canonical 1개·JSON-LD 문법·사이트맵 URL 실체도 함께 확인합니다.

> 이 브랜치에는 워크플로 수정이 빠져 있습니다(위 3절). CI가 위 검사를 돌게 하려면 `search-indexing.yml.new`를 적용해야 합니다.
