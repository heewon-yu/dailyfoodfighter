# DailyFoodFighter (dailyfoodfighter.com) — GitHub Copilot & GPT Codex Master Instructions

**2026-12-16 변경: 식재료 영양학 블로그를 종료했습니다.** 레포지토리에서 `_posts/`(한·영 영양 글 220편), `/en/` 영문 블로그, `/category/`, `/tags/`, 영양 글 이미지와 자동 발행 스크립트를 모두 삭제했습니다. 식재료 칼로리 계산기(`/nutrition-calculator/`·전용 include)도 삭제했습니다. 더 이상 `_posts/`에 영양 글을 만들지 말고, `ingredients.md` 추적기나 `/posts/{ingredient}/` 주소를 새로 만들지 마세요. 식재료 칼로리 계산기를 되살리지 않습니다.

## 지금의 `/blog/`

- `/blog/`는 **항공·호텔 여행 가이드**입니다. 목록·글 상세 화면과 가이드 콘텐츠는 별도 작업(GPT 담당)이 담당합니다.
- 새 글은 `_posts/` 대신 `/blog/` 아래 페이지로 만들고, 글 주소는 `/blog/{slug}/` 형태로 둡니다.
- 각 글에는 공식 출처(대한항공·힐튼 등)와 최종 확인일을 적고, 실제 좌석·객실 재고는 추정해 쓰지 않습니다.
- 옛 영양 글 URL은 리다이렉트하지 않고 그대로 404로 둡니다.

## 사이트 공통 규칙

- 배포: Cloudflare Pages (GitHub 연동). `main` 푸시가 곧 배포입니다. `apps/`는 Jekyll 빌드에서 제외됩니다.
- 검증: `jekyll build` → `python3 scripts/check_seo_assets.py _site` → `python3 scripts/check_sitemap_coverage.py _site`.
- 색인: `sitemap.xml`·`feed.xml`·`feed-ko.xml`은 파일을 자동 순회하므로 페이지 파일만 추가하면 반영됩니다. 서비스 허브 RSS 항목은 `_data/service_hubs.yml`에서 관리합니다.
- 수집기(마일지도·힐튼포숙지도)·티스토리 백패커스·게임 워크플로는 이 문서의 범위 밖이며 손대지 않습니다.
