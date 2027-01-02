# 모여 · 모두의여행

[서비스 열기](https://dailyfoodfighter.com/plan/) · [상세 개발 요청과 작업 기록](docs/PROJECT.md) · [공개 화면 조사와 출처](docs/research/references.md) · [화면 설계](docs/design.md)

도시와 여행 기간을 선택해 원화 가계부가 딸린 일정을 만든다. 계정이 필요 없으며 현재 브라우저에 보관하는 데이터는 다른 기기로 자동 전송되지 않는다.

## 개발과 검증

Node.js 22.18 이상을 사용한다. 저장소 안에서 작업할 때는 `apps/plan/`이 기준 경로다.

```sh
npm ci
npm run check
npm run test
npm run build
npm run preview -- --port 4186 --strictPort
```

별도 터미널에서 전역 Playwright와 Chromium이 준비된 환경으로 다음을 실행한다. 프로젝트 의존성에 Playwright를 추가하지 않는다.

```sh
node -e "require('playwright')"
npm run test:browser
```

로컬 주소는 `http://127.0.0.1:4186/plan/`이다. Vite 자체에는 Pages Functions가 없어 개발과 미리보기에서는 같은 엔드포인트가 날짜 표시된 식당 예비 자료를 읽는다. 운영 확인은 `node tests/browser.cjs https://dailyfoodfighter.com/plan/`과 `node tests/device.cjs https://dailyfoodfighter.com/plan/`을 사용한다. 테스트는 임시 브라우저로 실행하고 인증과 항공 좌석 갱신 요청은 사용하지 않는다.

## 디렉터리와 데이터

| 위치 | 역할 |
| --- | --- |
| src/data, src/catalog.ts | 도시와 장소의 고정 식별자, 교통·기후·관광·맛집·숙소·쇼핑 안내, 개별 확인 경로 |
| src/itinerary.ts | 체류 시간, 요일·시간대, 고정 숙소, 선호도에 따라 하루씩 후보 경로를 비교한다. 빠른 근사 탐색으로 모든 날짜를 합친 전역 최적값을 보장하지 않는다. |
| src/routing.ts, src/core.ts | 주요 역의 연결과 환승비용, OSRM 경로 행렬, 시간표, 원화 지출과 정산. 고정 경계 사이 자유 장소가 11곳 이하인 경우 부분집합 동적 계획법을 쓰고, 더 크면 방향별 비용을 반영한 2-opt로 개선한다. |
| src/rates.ts, src/Money.tsx | 외화 1단위당 원화 환율, 선택 입력 방향과 거래별 확정값, 수동 우선순위와 네트워크 실패 처리 |
| src/persist.ts, src/main.tsx | 스키마 검증, 브라우저 저장, 다른 탭의 변경 감지, 내보내기 및 복원 |
| functions/api/plan/food.js, functions/_lib/plan/food.js | 허용된 도시만 받는 읽기 전용 Wikivoyage 목록과 캐시 |
| public/food, public/images/photos, docs/research | 날짜별 식당 예비 자료, 원본 출처가 확인된 사진과 저작자·사용 조건 |
| scripts/finish.mjs, scripts/worker.js | 앱 셸 캐시와 사진·오픈소스 라이선스 페이지 생성 |

## 갱신과 운영

- 도시와 장소 ID는 기기에 저장한 일정과 연결된다. 신규 장소는 새 키를 추가하고 기존 키를 바꿀 때는 이전 데이터를 변환하는 절차를 먼저 둔다.
- 맛집은 `GET /api/plan/food?city=hong-kong`과 같은 요청을 받는다. Cloudflare 캐시가 있는 지점에서는 마지막 성공 이후 24시간이 지나면 다음 방문자가 다시 조회한다. 캐시가 비어 있으면 더 일찍 재조회될 수 있다. 일시 오류 시 이전 자료와 한 시간의 재시도 간격을 둔다. 원문 상호·주소·좌표와 날짜만 추출하며 직접 편집한 추천과 분리한다. 빌드용 예비 자료 갱신은 `npm run food:refresh`로 실행한다.
- 환율은 브라우저가 FXRatesAPI를 직접 조회하며 앱이 보이는 동안 5분 간격으로 다시 확인한다. 수동 설정과 결제 내역은 기기에만 둔다. 오프라인에서의 자동 기준값은 배포에 포함한 Frankfurter 자료의 기준일을 따른다.
- 환율과 도시 원문, 지도 타일, 이동 경로 확인에는 네트워크가 필요하다. 모여의 서비스 워커 범위는 `/plan/`이다. 최초 온라인 설치 이후 정적 앱과 이미 읽은 일부 사진·예비 자료를 캐시한다. 개인 기록은 브라우저의 `moyeo.travel.v1`에 저장한다. 브라우저 초기화, 저장소 제한, 비공개 모드에 대비해 설정에서 JSON 파일로 백업할 수 있다.
- 새 배포는 저장소의 `apps/plan`에서 빌드 검증 후 `npm run stage:site`로 루트 `plan/`과 두 개의 Functions 파일을 갱신한다. 변경 범위를 확인한 뒤 허가된 커밋만 반영한다. 배포 이력의 커밋과 운영 HTML에 포함된 자산 이름을 각각 확인한다.
