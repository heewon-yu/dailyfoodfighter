/* ==========================================================================
   마일지도 AIR — 이용·레이트 리밋 안내 팝업 (2026-12-15, 2026-12-23 동작 변경)
   - 2026-12-23: 첫 방문 시 자동으로 열지 않고 스크롤을 잠그지 않는다.
     화면의 '이용 안내' 버튼([data-air-pop-open])을 눌렀을 때만 열리고,
     닫기 버튼·배경·ESC 로 닫힌다. 팝업이 열려 있는 동안에만 배경 스크롤을 잠근다.
   - 안내 문구 안의 수치는 실제 코드와 맞춰 둔다:
       · 재조회 신선도 12시간  → functions/_lib/air-refresh-freshness.js (FRESH_HOURS = 12, rolling_12h)
       · 방문자 한도 10분 2건·24시간 10건 → functions/api/air/refresh-request.js (RATE_LIMIT)
       · 수집 기준 01:30(KST) → 스냅숏 item.source_updated_at (…T01:30:00+09:00)
   - 마크업은 air/index.html 끝(#air-pop)에 있고, 이 파일은 그 팝업의 표시·닫기만 맡는다.
     테스트: tests/air-d1/test-guide-popup.mjs
   ========================================================================== */
(() => {
  "use strict";

  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const root = document.getElementById("air-pop");
  if (!root) return;

  /* 화면 낭독기·키보드 사용자를 위해 닫을 때 원래 초점 자리로 되돌린다. */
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
    if (target.closest("[data-air-pop-close]")) close();
  });

  /* '이용 안내' 버튼([data-air-pop-open])을 눌렀을 때만 연다 — 자동으로 열지 않는다. */
  document.addEventListener("click", (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest("[data-air-pop-open]")) {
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
