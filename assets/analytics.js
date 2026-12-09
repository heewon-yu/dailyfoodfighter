/* ---------------------------------------------------------------
   사이트 공통 애널리틱스 부트스트랩 (네이버 wcslog + GA4)
   - 인라인으로 80개 HTML 에 복사돼 있던 같은 스니펫을 한 파일로 모았다.
   - 실서버 도메인(dailyfoodfighter.com / www.)에서만 스크립트를 넣고 전송한다.
   - 각 페이지는 같은 위치에서 동기 로드한다: <script src="/assets/analytics.js?v=1"></script>
     (defer/async 를 붙이면 페이지 스크립트가 window.gtag 를 먼저 부를 수 있어 인라인과 동작이 달라진다)
   --------------------------------------------------------------- */
(function () {
  var host = location.hostname;
  if (host !== 'dailyfoodfighter.com' && host !== 'www.dailyfoodfighter.com') return;

  /* 네이버 애널리틱스 (wcslog) */
  if (!window.wcs_add) window.wcs_add = {};
  window.wcs_add["wa"] = "1fdda5e32ec26f0";
  var naverScript = document.createElement('script');
  naverScript.type = 'text/javascript';
  naverScript.src = '//wcs.pstatic.net/wcslog.js';
  naverScript.onload = function () {
    if (window.wcs && typeof window.wcs_do === 'function') { window.wcs_do(); }
  };
  (document.head || document.documentElement).appendChild(naverScript);

  /* Google Analytics 4 (GA4) */
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
  var gaScript = document.createElement('script');
  gaScript.async = true;
  gaScript.src = 'https://www.googletagmanager.com/gtag/js?id=G-KBV8HQ5J6Z';
  (document.head || document.documentElement).appendChild(gaScript);
  window.gtag('js', new Date());
  window.gtag('config', 'G-KBV8HQ5J6Z');
})();
