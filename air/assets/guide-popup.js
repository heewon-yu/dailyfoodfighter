/* ==========================================================================
   마일지도 AIR — 이용·레이트 리밋 안내 팝업 (2026-12-15)
   - /air/ 진입 시 1회 표시. '오늘 하루 보지 않기' 를 누르면 그날(KST)은 다시 뜨지 않는다.
     저장은 localStorage 키 하나(air-guide-popup-dismissed = 'YYYY-MM-DD')뿐이고 서버로 보내지 않는다.
   - 안내 문구 안의 수치는 실제 코드와 맞춰 둔다:
       · 재조회 신선도 12시간  → functions/_lib/air-refresh-freshness.js (FRESH_HOURS = 12, rolling_12h)
       · 방문자 한도 10분 2건·24시간 10건 → functions/api/air/refresh-request.js (RATE_LIMIT)
       · 수집 기준 01:30(KST) → 스냅숏 item.source_updated_at (…T01:30:00+09:00)
   - 마크업은 air/index.html 끝(#air-pop)에 있고, 이 파일은 그 팝업의 표시·닫기만 맡는다.
     테스트: tests/air-d1/test-guide-popup.mjs
   ========================================================================== */
(() => {
  "use strict";

  const STORAGE_KEY = "air-guide-popup-dismissed";
  const SHOW_DELAY_MS = 350;
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const root = document.getElementById("air-pop");
  if (!root) return;

  /* 화면 낭독기·키보드 사용자를 위해 닫을 때 원래 초점 자리로 되돌린다. */
  let lastFocus = null;
  let scrollLockY = 0;
  let locked = false;

  /** 한국 시간 기준 오늘 날짜(YYYY-MM-DD). 기기 시간대가 달라도 '오늘 하루'가 흔들리지 않게 한다. */
  function kstToday() {
    return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }

  function dismissedToday() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === kstToday();
    } catch (error) {
      return false;   /* 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)는 그냥 보여 준다. */
    }
  }

  function rememberToday() {
    try {
      window.localStorage.setItem(STORAGE_KEY, kstToday());
    } catch (error) {
      /* 저장이 막혀도 닫기는 그대로 동작해야 한다. */
    }
  }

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

  /* 닫기·배경 클릭·ESC 는 '오늘 하루 보지 않기' 를 저장하지 않는다. */
  root.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-air-pop-today]")) {
      rememberToday();
      close();
      return;
    }
    if (target.closest("[data-air-pop-close]")) close();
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

  /* 안내 다시 보기 — '오늘 하루 보지 않기' 를 눌렀던 날에도 열 수 있는 작은 버튼(.air-notice). */
  document.addEventListener("click", (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest("[data-air-pop-open]")) {
      event.preventDefault();
      open();
    }
  });

  function start() {
    if (dismissedToday()) return;
    window.setTimeout(open, SHOW_DELAY_MS);
  }

  if (document.readyState === "complete" || document.readyState === "interactive") start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
