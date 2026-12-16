# Everyday.zip (dailyfoodfighter.com)

> 생활 도구와 항공·호텔 여행 가이드를 한곳에 모은 한국어 사이트입니다.

- **서비스 URL:** [https://dailyfoodfighter.com](https://dailyfoodfighter.com)
- **운영자:** Everyday.zip (https://dailyfoodfighter.com/contact/)
- **빌드:** Jekyll 4.3 → Cloudflare Pages (`main` 푸시 = 배포)
- **서비스:** 마일지도(`/air/`) · 힐튼포숙지도(`/hotel/`) · 한입·한밤·해외지도(`/map/`) · 이달의 카드지도(`/card/`) · 경제지표지도(`/macro/`) · 한번에 계산기(`/cal/`) · 혜택찾기(`/benefits/`) · 웹게임(`/games/`) · 여행 가이드(`/blog/`)

## 2026-12-16 정리 내역

- 식재료 영양학 블로그(한·영 220편)와 `/en/`, `/category/`, `/tags/`, 영양 글 이미지·자동 발행 스크립트를 삭제했습니다.
- 식재료 칼로리 계산기(`/nutrition-calculator/`와 전용 include 2개)도 삭제했습니다. 글과 도구를 함께 걷어내 영양 관련 화면은 사이트에 없습니다.
- `/blog/`는 항공·호텔 **여행 가이드** 자리로 남겨 두었고, 목록·글 상세 화면과 6편의 가이드는 별도 작업에서 채웁니다.
- 옛 영양 글·계산기 URL은 리다이렉트 없이 **410 Gone**입니다(2026-12-17부터 — 아래 '옛 주소 410 고정' 참고).

## 검증

```bash
jekyll build
python3 scripts/check_seo_assets.py _site
python3 scripts/check_sitemap_coverage.py _site
```

## 사이트 공통

- `sitemap.xml`·`feed.xml`·`feed-ko.xml`은 페이지 파일을 자동 순회합니다. 서비스 허브 RSS 항목은 `_data/service_hubs.yml`에 있습니다.
- `robots.txt`·`llms.txt`·`_redirects`·`_headers`는 Cloudflare Pages가 빌드 결과 루트에서 읽습니다.
- 애드센스: `_config.yml`의 `adsense_ready`가 `true`일 때 글 상단·본문중단·하단 광고 영역이 게재됩니다.
