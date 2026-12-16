# Everyday Travel SEO·GEO 및 애드센스 사전 점검 (2026-12-16 KST)

## 반영

- 12월 13일 정적 감사에 사용한 claude-seo, marketingskills, geo-seo-claude, Ryze 점검 기준을 다시 사용했다. 각각 색인/구조화 데이터, 검색 의도/고유 메타, 단독으로 읽어도 정확한 답변 단락, 실제 색인/유입과 정적 준비 상태의 구분에 적용했다.
- 여행 허브의 설명과 공유·RSS용 카피를 현재 3개 분류와 맞췄다. 비어 있는 분류는 만들지 않고, 각 실제 글로 연결되는 정적 HTML을 유지한다. 9편의 핵심 요약과 상황별 다음 행동을 보강했으며, 필요한 글만 서로 연결한다. 개인 경험, 새 숫자, 광고성 문구는 지어내지 않았다.
- 글 9편의 BlogPosting, 보이는 작성 주체/게시일, BreadcrumbList, canonical, 실제 수정일 기반 사이트맵 lastmod를 일치시켰다. 기존 RSS 주소 두 곳에 글 9편을 추가하고, 기존 도구 항목은 유지했다. 출처·라이선스·사진 18장은 유지했다.
- 사이트맵 대표 주소 165개를 검토했다. 기존 301로 대체된 항공 journey/status/map의 이동 전용 HTML만 제거했다. 슬래시 유무를 포함한 301 여섯 규칙·도착 페이지·서비스·법적 문서·앱 스토어 문서·인증 파일은 보존했다. 기존 noindex와 검색·광고 봇 허용은 건드리지 않았다.
- 사이트 안내의 예전 블로그 주제와 카드 추천 공식 설명을 현재 화면과 맞췄다. 마일지도 신규·일등석·검색 도움말의 표식을 실제 잔여 수량이나 예약 보장으로 표현하지 않는다. llms.txt는 사이트 자체 안내일 뿐 검색·AI 인용 성과를 보장하는 장치가 아니다.

## 검증과 남은 확인

- 로컬 Jekyll production 빌드, 기존 SEO·사이트맵·내부 링크 검사, `python3 scripts/check_travel_discovery.py _site`.
- 320/390/1280px: 홈·허브·9편 이동과 2줄 이내 핵심 요약, 출처 12px, 사진 18장 디코딩, JS 없이 허브 글 링크 노출 확인.
- [Google 유용한 콘텐츠 안내](https://developers.google.com/search/docs/fundamentals/creating-helpful-content), [Google AI 기능 안내](https://developers.google.com/search/docs/appearance/ai-features), [Google 애드센스 준비 기준](https://support.google.com/adsense/answer/7299563?hl=ko)을 참고했다. 별도 AI 색인용 스키마·태그 대량 발행·키워드 반복은 하지 않았다.
- 배포 후 재크롤링, 실제 색인·AI 인용·크롤러 응답 및 광고 심사 상태는 로컬 산출물에서 확인할 수 없다. AdSense 재신청과 검색 콘솔/네이버 제출은 변경 범위 밖이다. 광고 코드·ads.txt, D1, 수집기, 운영 채널은 변경하지 않았다.
