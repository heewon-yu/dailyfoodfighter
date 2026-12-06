# DailyFoodFighter 콘텐츠 작성 매뉴얼 (GPT Codex & 피클 공용)

이 문서는 **피클(AI 비서)**과 **GPT 코덱스(OpenAI Codex / GitHub Copilot)**가 동일한 품질, 양식, 톤앤매너로 데일리푸드파이터 블로그 글을 작성하고 배포할 수 있도록 정리한 표준 지침서입니다.

---

## 📌 한눈에 보는 핵심 작업 흐름

1. **식재료 선정:** `ingredients.md`에서 현재 카테고리(과일 ➔ 채소 ➔ 육류 ➔ 수산물 순환)의 미발행 `[ ]` 식재료 1종 선택
2. **대표 사진 준비:** `/assets/images/{영문소문자}.jpg` 경로에 고화질 사진 배치
3. **국문 글 작성:** `_templates/post-template-ko.md` 서식으로 `_posts/YYYY-MM-DD-{영문명}-nutrition-benefits.md` 생성
4. **영문 글 작성:** `_templates/post-template-en.md` 서식으로 `_posts/YYYY-MM-DD-en-{영문명}-nutrition-benefits.md` 생성
5. **체크리스트 업데이트:** `ingredients.md`에서 해당 식재료를 `[x]`로 완료 표시
6. **Git 커밋 및 푸시 (Cloudflare Pages 자동 배포):**
   ```bash
   git add .
   git commit -m "feat(post): add {식재료} bilingual post set"
   git push origin main
   ```
   *(푸시 즉시 Cloudflare Pages에서 자동 빌드되어 무제한 대역폭으로 글로벌 배포)*
7. **검색엔진 즉시 색인(IndexNow) 호출:**
   ```bash
   bash scripts/ping-indexnow.sh "https://dailyfoodfighter.com/posts/{식재료}/" "https://dailyfoodfighter.com/en/posts/{식재료}/"
   ```
   ➔ 네이버 서치어드바이저, 마이크로소프트 빙, 얀덱스에 즉시 핑을 쏴 수분 내 크롤링 강제 트리거

---

## 🔗 참조용 실제 발행 완료 글 주소 (Benchmark URLs)

- **토마토 (과일):**
  - 한국어: `https://dailyfoodfighter.com/posts/tomato-nutrition-benefits/`
  - 영문: `https://dailyfoodfighter.com/en/posts/tomato-nutrition-benefits/`
- **블루베리 (과일):**
  - 한국어: `https://dailyfoodfighter.com/posts/blueberry-nutrition-benefits/`
  - 영문: `https://dailyfoodfighter.com/en/posts/blueberry-nutrition-benefits/`

---

## 🤖 GPT / 코덱스 실행용 마스터 프롬프트

ChatGPT, Claude, 또는 VS Code Copilot/Codex에 아래 한 줄만 입력하면 저장소 규칙을 읽고 글을 완벽히 작성하고 색인 핑까지 수행합니다:

> **"저장소의 `docs/GPT_CODEX_MASTER_SPEC.md`와 `ingredients.md`를 읽고, `_templates/` 템플릿 규격에 맞춰 오늘 순환 카테고리의 다음 식재료 포스팅 1세트(한국어 1편 + 영문 1편)를 작성해줘. 작성 후 `ingredients.md`도 업데이트하고, `bash scripts/ping-indexnow.sh` 명령어를 안내해줘."**

---

## 📐 본문 5단 황금 구조 (구글 애드센스 최적화)

| 순서 | 구성 요소 | 설명 및 애드센스 전략 |
| :---: | :--- | :--- |
| **0** | **헤더 & 메타** | H1 제목, 카테고리 뱃지, 발행일, 작성자 정보 |
| **1** | **대표 사진** | H1 바로 아래 고화질 16:9 사진 + 이탤릭 캡션 (체류 시간 극대화) |
| **2** | **인트로 훅** | 2개 단락으로 구성된 흥미 유발 및 과학적 개요 |
| ⭐ | **상단 광고 자리** | 인트로 직후 `---` 구분선 (전 세계 블로그 CTR 1위 골든 스팟) |
| **3** | **1. 영양 성분표** | USDA/농진청 기반 100g 표준 영양 데이터 표 |
| **4** | **2. 4대 건강 효능** | ①~④ 생화학 기전 중심의 임상 효능 서술 |
| ⭐ | **중간 광고 자리** | 효능 섹션 직후 `---` 구분선 |
| **5** | **3. 섭취 가이드** | 가열 vs 생식, 시너지 식품 궁합, 생체이용률(Bioavailability) 극대화법 |
| **6** | **4. 주의사항/부작용** | 과다 섭취 주의, 기저 질환(신장/위산 등) 및 약물 상호작용 |
| **7** | **5. 최종 요약** | 1줄 총평, 일일 권장 섭취량, 보관 요령 |

---

## 🚀 SEO 최적화 규격 (2026-12-06 개편 기준)

한·영 모든 신규 글은 아래 규격을 그대로 따른다. `_templates/post-template-ko.md` · `post-template-en.md`가 이 규격을 반영하고 있다.

| 항목 | 국문 | 영문 |
| :--- | :--- | :--- |
| **제목 길이** | **제한 없음**(2026-12-06 규칙) | **제한 없음**(2026-12-06 규칙) |
| **제목 구성** | **검색어 선배치**: `{식재료} 칼로리와 효능, {핵심 포인트}`처럼 실제 검색어(`{식재료} 칼로리`, `{식재료} 효능`)를 앞에 두고 핵심 팁을 뒤에 붙인다. 끝은 서술·행동형 어미(~먹는 법·~고르는 법·~삶는 법·~이유·~주의·~차이)로 마무리. 명사만 이어 붙인 제목(`서리태 단백질`, `다시마 요오드`, `쇠간 비타민A`)은 **금지**. 숫자/화살표 나열·AI 요약 티 금지. 예: `블루베리 칼로리와 효능, 냉동해도 영양이 남는 먹는 법` | 실제 검색어(`{Ingredient} Benefits, Calories, Nutrition`)를 제목 앞에 두고 핵심 팁을 뒤에 짧게 붙인다(`Onion Benefits, Calories & Raw vs Cooked`). 목록형 가이드는 주제 검색어 자체를 쓴다(`10 Low-GI Foods That Lower Blood Sugar`) |
| **메타 설명** | 110~150자 내외(100자 이상). 제목 복붙 금지, **100g 칼로리·핵심 수치·비교·주의사항** 요약 | 140~160자, 같은 원칙(`{Ingredient} benefits and calories:`로 시작) |
| **태그(`tags`)** | **핵심 주제 태그 2개**(1~2개 허용). 아래 13개 목록에서만 고른다. 식재료명·영양소·검색어 나열 태그 금지 | Same 13-topic list in English (see below) |
| **도입부 (Answer-First)** | 대표 사진 캡션 바로 아래 `<div class="answer-first">`로 `한 줄 결론` + **100g 기준 수치** + 가장 많이 검색되는 질문의 직답 1~2문장 | 같은 위치에 `Quick answer` 라벨로 영문 작성 |
| **H2 소제목** | 검색 질문형(`~은 얼마나 될까?`, `~는 어떻게 먹어야 할까?`, `~ 부작용은?`, `~와 함께 먹으면 좋은 음식은?`)으로 작성하고 핵심 키워드를 유지 | 질문형(`How Many Calories Are in …?`, `What Are the Benefits of …?`, `Who Should Avoid …?`) |
| **본문 내부 링크** | **2~4개 필수**. 실제 존재하는 같은 언어 포스트의 `/posts/{슬러그}/`만 링크(404 절대 금지), 궁합·비교·섭취 팁 문맥에 자연스럽게 삽입 | 동일 원칙, `/en/posts/{슬러그}/` |
| **수정 신호** | 파일 수정 시 `last_modified_at: YYYY-MM-DD HH:MM:SS +0900` 갱신 (JSON-LD `dateModified`, 본문 `최종 검토일` 배지에 자동 반영) | 동일 |
| **카테고리 값(고정)** | `과일` · `채소` · `육류` · `수산물` (그 외 표기 금지 — 카테고리 페이지 누락 원인) | `Fruits` · `Vegetables` · `Meat` · `Seafood` |
| **URL/permalink** | **절대 변경 금지** — 파일명·`permalink`·슬러그는 색인 자산이다 | 동일 |
| **보존 대상** | 3열 영양표, 임상 인용, 대표 이미지, `FAQPage` JSON-LD는 개편 시에도 훼손 금지 | 동일 |

### 태그 규칙: 핵심 주제 태그 2개 (2026-12-06 유희원 님 지시)

태그는 검색 순위를 직접 올리지 않고, 같은 주제 글을 묶는 내부 링크 역할만 한다. 앞서 영문 편마다 `{Ingredient} Benefits/Calories/Nutrition` 태그를 붙였더니 `/en/tags/`가 **348개 섹션**으로 불어나 읽기도 색인에도 도움이 안 됐다. 그래서 아래 **13개 주제 중 2개**만 쓴다(최소 1개). 새 주제가 정말 필요하면 목록에 추가하고 이 문서를 갱신한다.

| 국문 | 영문 |
| :--- | :--- |
| 혈관건강 | Heart Health |
| 혈당관리 | Blood Sugar |
| 장건강 | Gut Health |
| 고단백 | High Protein |
| 항산화 | Antioxidants |
| 비타민·미네랄 | Vitamins & Minerals |
| 체중관리 | Weight Management |
| 면역·피로 | Immunity & Energy |
| 뇌·수면 | Brain & Sleep |
| 간건강 | Liver Health |
| 조리·보관 | Cooking & Storage |
| 한식 | Korean Food |
| 식품안전 | Food Safety |

- 금지: `{식재료}`, `{식재료} 칼로리`, `{식재료} 효능`, `{영양소}` 같은 글별 키워드 태그. 제목·설명·본문이 이미 그 검색어를 담고 있다.
- 태그를 지워도 각 글의 `permalink`·사이트맵·태그 페이지 링크는 깨지지 않는다(`/tags/`·`/en/tags/`는 front matter에서 자동 집계하고, SEO 검증은 두 페이지에 `.tag-block`이 하나 이상 있는지만 확인한다). 다만 **모든 글의 태그를 비우면 검증이 깨지므로 글마다 최소 1개는 남긴다.**

### 제목 규칙: 명사 나열 금지 (2026-11-27 지시, 2026-12-06 검색어 선배치로 보완)

제목은 **사람이 말하듯 끝맺는 한 줄**이어야 한다. 식재료명 뒤에 영양소·성분 명사만 붙이면 문장이 끊긴 느낌을 주므로, 동작·판단이 드러나는 어미로 바꾼다. 2026-12-06부터는 여기에 실제 검색어(`{식재료} 칼로리`, `{식재료} 효능`)를 앞에 두는 규칙을 더한다(예: `연어 칼로리와 오메가3, 훈제와 생연어 영양 차이`).

| 금지(명사 나열) | 교체(서술·행동형) |
| :--- | :--- |
| 서리태 단백질 | 서리태 불리기 팁 |
| 다시마 요오드 | 다시마 육수 팁 |
| 쇠간 비타민A | 쇠간 과다 주의 |
| 삼치 오메가3 | 삼치 굽기 팁 |
| 오징어 타우린 | 오징어 데치는 팁 |
| 새우 콜레스테롤 | 새우 먹어도 되나 |
| 병아리콩 혈당 | 병아리콩 불리는 법 |
| 간장게장 나트륨 | 게장 덜 짜게 먹기 |
| 닭다리살 껍질 | 닭다리 껍질 팁 |
| 파프리카 색깔별 | 파프리카 고르기 |
| 포도 한 송이 혈당 | 포도 적당량 팁 |
| 문어숙회 칼로리 | 문어 삶는 법 |

- 허용되는 끝맺음: `팁`, `법`(삶는 법·먹는 법·고르는 법·굽는 법·씻는 법), `효과`, `효능`, `이유`, `주의`, `차이`, `비교`, `시간`, `정리`, `~기`(불리기·데치기·벗기기·줄이기·우리기·내기), 질문형(`~얼마`, `~몇 개`, `~몇 장`, `~되나`).
- `~낮추는 음식`, `~풀리는 음식`, `~높은 음식`처럼 관형형 수식을 받은 명사는 허용한다.
- 영문은 2026-12-06 확정 규칙으로 `Onion Benefits, Calories & Raw vs Cooked`처럼 **실제 검색어(`{Ingredient} Benefits, Calories, Nutrition`)를 제목 앞에** 두고 핵심 팁을 뒤에 짧게 붙인다(글자 수 제한 없음). 목록형 가이드는 주제 검색어 자체를 쓴다(`10 Low-GI Foods That Lower Blood Sugar`).
- 검증: 국문은 `python3 scripts/retitle_compact_20261127.py`의 `KO_ENDINGS` 기준을 쓰되, 영문은 2026-12-06 규칙(검색어 선배치)이 우선이라 같은 스크립트의 28자·`EN_MARKERS` 검사는 적용하지 않는다(스크립트는 11-27 이력용).

### 신뢰(E-E-A-T) 표기
`_layouts/post.html`이 모든 글 제목 아래에 `검증 기준: USDA FoodData Central · PubMed 문헌` / `최종 검토일` 배지를 자동 출력한다(영문 `Reviewed against USDA FoodData Central & PubMed literature`). 별도 마크업을 추가하지 않는다.

### 추천 글 위젯
`_layouts/post.html` 하단 추천은 **같은 카테고리 글 최대 3개 우선 → 부족할 때만 타 카테고리 보충**으로 자동 구성된다. 따라서 카테고리 값을 위 고정값으로 반드시 맞춘다.
