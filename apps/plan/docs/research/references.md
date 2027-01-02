# 모여에 반영한 여행 서비스 조사

2027-01-02 · 공개 웹 화면과 공식 안내 기준

가입 전에도 쓸 수 있는 계획과 여행 중 기록을 우선했다. 기존 서비스의 예약 결제, 비공개 인터페이스, 내부 순위 알고리즘은 조사 범위에서 제외했다. 아래 첫 두 열은 공개 화면에서 확인한 내용이고 마지막 열은 모여의 설계 판단이다.

| 서비스와 확인한 화면 | 확인한 내용 | 모여에서의 적용 |
| --- | --- | --- |
| [트리플 안내](https://play.google.com/store/apps/details?hl=ko&id=com.titicacacorp.triple) · [NOL 일정 이관 안내](https://triple.guide/articles/1b62be09-5cc2-4ff2-a73f-afee9b3d2c9a) | 통합 공지와 함께 일정 이관 시 가계부와 체크리스트 등에 제한이 있다. | 여행 하나에 일정·가계부·준비물을 묶었다. 전체 백업은 복원할 수 있는 JSON이고, 공유할 때는 일정만 텍스트로 꺼낸다. |
| [마이리얼트립 홍콩](https://experiences.myrealtrip.com/cities/Hong%20Kong) · [상품 정보 예시](https://experiences.myrealtrip.com/products/3880850) | 도시의 야경·크루즈와 교통권을 찾을 수 있고 상세에서 만나는 장소, 소요 시간, 후기 등을 확인한다. | 관광지와 투어를 함께 보여주고 탑승 지점, 권장 시간, 원문을 분리했다. 개별 예약이나 판매가를 제공하지 않는다. |
| [트라비포켓 환율 안내](https://trabeepocket.com/ko/faq/#exchange-rate) | 자동 환율과 직접 지정한 환율을 구분하고 입력 시점의 환율을 반영한다. | 원화와 현지 금액을 모두 편집할 수 있다. 거래마다 적용 환율과 출처를 따로 저장한다. 일본과 베트남은 단위를 크게 표시한다. |
| [트래블로카](https://www.traveloka.com/ko-kr/) · [일정 플래너](https://www.traveloka.com/ko-kr/travel-planner) | 출발지, 목적지, 날짜와 지도 중심의 일정 화면을 제공한다. | 여행 날짜를 항공편 비교에 연결한다. 날짜가 정해지지 않아도 기간만으로 시작하고 세부 조건은 나중에 정한다. |
| [Wanderlog](https://wanderlog.com/travel-maps) | 일정과 지도, 날짜별 보기, 구간 시간과 거리, 경로 최적화를 한 흐름에서 소개한다. | 날짜별 시간표와 번호 핀, 최적화 전후의 이동 시간 비교, 고정 장소를 제공한다. |
| [Rome2Rio](https://www.rome2rio.com/about/rome2rio-app/) · [홍콩과 마카오](https://www.rome2rio.com/s/Hong-Kong/Macau) | 출발·도착 지점 사이에서 가능한 교통편을 비교하는 접근이다. | 시내 이동과 도시 간 이동을 나누고 페리·환승·출입경을 위한 여유를 표시한다. 구간별 길찾기로 실제 노선을 확인한다. |
| [Klook 홍콩 투어](https://www.klook.com/ko/destination/c2-hong-kong/1001-tours/) | 목적지별 활동을 모아 탐색할 수 있다. | 일반 명소와 투어를 필터로 구분하고, 출발지나 날씨 제약을 설명한다. |
| [낮밤](https://natbam.vercel.app/) | 작은 화면에서 핵심 상태와 선택을 먼저 보여준다. | 간결한 한국어 제목과 한 손으로 고르는 메뉴, 밝은 모드와 어두운 모드를 적용했다. |

## 데이터와 원문 연결

- [타베로그 이용 규정](https://tabelog.com/help/rules)과 [도쿄 랭킹](https://tabelog.com/kr/tokyo/rank/)을 참고해 식당별 원문으로 연결했다. 사용자 후기와 별점은 복제하지 않는다. [미쉐린 가이드](https://guide.michelin.com/) 표시는 가이드 등재 페이지의 확인 경로이며 별 개수를 뜻하지 않는다. 각 도시의 공식 관광청·교통사·호텔 링크는 해당 장소 데이터에 둔다.
- [Wikivoyage 공개 데이터](https://en.wikivoyage.org/wiki/Wikivoyage:Copyleft)는 식당 이름·주소·좌표를 뽑아 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)에 따라 기여자와 개별 원문 판본을 표시한다. 자료 확인 시각과 식당 영업 여부는 서로 다른 정보다.
- [Google 지도 URL](https://developers.google.com/maps/documentation/urls/get-started)은 모바일 웹의 경유지 수를 고려해 최장 5개 지점을 이어 열고 대중교통은 한 구간씩 연다. [OSRM](https://routing.openstreetmap.de/) 도로망 조회는 사용자가 선택한 경우에만 한다. [OpenStreetMap 지도 타일 정책](https://operations.osmfoundation.org/policies/tiles/)에 따라 외부 타일은 앱의 오프라인 사전 저장 대상에서 제외한다.
- [FXRatesAPI](https://fxratesapi.com/docs/endpoints/latest-exchange-rates)의 최신 시각을 노출하고, 실패하면 [Frankfurter](https://frankfurter.dev/) 자료로 대체한다. 브라우저에서 KRW 기준 환율을 받아 역수로 변환한다. 은행별 매도율이나 수수료를 포함한 카드 환율은 수동으로 설정한다.
- [인천–홍콩 항공편](https://www.flightsfrom.com/ICN-HKG)을 비롯한 인천 출발 직항의 예시를 정리했다. 날짜별 가격과 좌석은 외부 서비스에서 확인한다.
- 일부 장소는 운영 정보에 따라 요일 또는 시간 제약을 적용한다. [홍콩 M+](https://www.mplus.org.hk/en/plan-your-visit/), [짜뚜짝 시장](https://www.chatuchakmarket.org/contact/), [방콕 왕궁](https://www.royalgrandpalace.th/en/visit/practical-information), [마하나콘](https://kingpowermahanakhon.co.th/experience/mahanakhon-skywalk) 안내를 참고했다. 공휴일과 특별 행사는 별도 확인이 필요하다.

## /rea 확인 범위

REA의 공개 브라우저 시나리오로 목적지 화면 열기, 상세 진입, FAQ 펼치기 등을 확인했다. 접근성 트리로 확인한 내용을 요약하고 원본 대화나 페이지 전문은 배포하지 않는다. 아래 식별자는 조사 당시의 로컬 실행 결과를 구별한다.

| 화면 | 실행 근거 ID 앞 12자리 | 한계 |
| --- | --- | --- |
| 트리플 앱 안내와 일정 이관 | 5cb416da9ed5 · 3f6ba75c6d6d | 직접 진입의 리디렉션과 오류가 있어 안내 문서를 확인했다. |
| 마이리얼트립 도시와 상품 | 9343f03d5a93 · 13f07b3c5263 | 교통권·야경 항목의 일부 클릭은 시간 초과였다. 공개 상품은 직접 열었다. |
| 트라비포켓 FAQ | 65cf13ba9e6c | 환율 항목을 열어 확인했다. |
| 트래블로카 홈과 플래너 | 724d09d39f92 · 486705f82240 | 목적지 선택 이후의 예약 과정은 확인하지 않았다. |
| Wanderlog 공개 지도 소개 | ca9e15785190 | 공개된 설명과 화면만 확인했다. |
| Klook · Rome2Rio · 미쉐린 | 9b34e914c0df · 4bada177f072 · c0320f0027b3 | iframe, 접근 확인, 응답 제한으로 시나리오에서 확인되지 않은 부분은 공개 검색 자료와 공식 문서만 참고했다. |
| 낮밤 | ef75c4b77538 | 화면의 정보 순서와 조작 방식만 참고했다. |
