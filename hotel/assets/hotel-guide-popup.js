/* ==========================================================================
   힐튼포숙지도 — 이용·요청 한도 안내 팝업 (2026-12-15, 2026-12-23 동작 변경)
   - 2026-12-23: 첫 방문 시 자동으로 열지 않고 스크롤을 잠그지 않는다.
     화면의 '이용 안내' 버튼([data-hotel-pop-open])을 눌렀을 때만 열리고,
     닫기 버튼·배경·ESC 로 닫힌다. 팝업이 열려 있는 동안에만 배경 스크롤을 잠근다.
   - 안내 문구 안의 수치는 실제 코드와 맞춰 둔다:
       · 재조회 신선도 12시간 → functions/_lib/hotel-calendar.js (FRESH_HOURS = 12, rolling_12h)
       · 방문자 한도 10분 2건·24시간 10건 → functions/api/hotel/refresh-request.js (RATE_LIMIT)
       · 30일 최저 포인트·현금가 → hotel/data/hotels.json meta.observedAt (매일 06:00 KST 관측)
   - 마크업은 hotel/index.html 끝(#hotel-pop)에 있고, 이 파일은 그 팝업의 표시·닫기만 맡는다.
   ========================================================================== */
(() => {
  "use strict";

  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const root = document.getElementById("hotel-pop");
  if (!root) return;

  let lastFocus = null;
  let scrollLockY = 0;
  let locked = false;

  function lockScroll() {
    if (locked) return;
    locked = true;
    scrollLockY = window.scrollY || window.pageYOffset || 0;
    const gap = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (gap > 0) document.body.style.paddingRight = gap + "px";
  }

  function unlockScroll() {
    if (!locked) return;
    locked = false;
    document.body.style.overflow = "";
    document.body.style.paddingRight = "";
    window.scrollTo(0, scrollLockY);
  }

  function isOpen() {
    return !root.hasAttribute("hidden");
  }

  function open() {
    if (isOpen()) return;
    lastFocus = document.activeElement;
    root.removeAttribute("hidden");
    lockScroll();
    const first = root.querySelector(FOCUSABLE);
    if (first) first.focus();
  }

  function close() {
    if (!isOpen()) return;
    root.setAttribute("hidden", "");
    unlockScroll();
    if (lastFocus && typeof lastFocus.focus === "function" && document.contains(lastFocus)) lastFocus.focus();
    lastFocus = null;
  }

  /* 팝업 안의 닫기 버튼·배경을 누르면 닫는다. */
  root.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-hotel-pop-close]")) close();
  });

  /* '이용 안내' 버튼([data-hotel-pop-open])을 눌렀을 때만 연다 — 자동으로 열지 않는다. */
  document.addEventListener("click", (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest("[data-hotel-pop-open]")) {
      event.preventDefault();
      open();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (!isOpen()) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    /* 초점이 팝업 밖으로 나가지 않게 가둔다. */
    const items = Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
})();
