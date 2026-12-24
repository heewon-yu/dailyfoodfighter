/* ==========================================================================
   힐튼포숙지도 (/hotel/) — 화면 로직
   탭1 포인트 숙박 조회 · 탭2 주말숙박권 조회 · 탭3 호텔 디렉터리 · 탭4 가이드
   데이터: /hotel/data/hotels.json (매일 디렉터리 관측 스냅샷)
   ========================================================================== */
(function () {
  "use strict";

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };

  var WEEKEND_LABEL = "금·토·일";
  var WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

  var state = {
    data: null,
    hotels: [],
    cities: [],
    meta: null,
    fx: { KRW: 1 },
    tab: "points",
    points: { region: "한국", city: "Seoul", checkIn: "", checkOut: "", adults: "2" },
    weekend: { region: "한국", city: "Seoul", date: "", adults: "2", monthIndex: 0 },
    dir: { brand: "", region: "", q: "", standardOnly: false, sort: "points-asc", limit: 24,
           checkIn: "", checkOut: "", adults: "2" },
    obs: { start: "", end: "" },
    /* 상단 전체 데이터 기준 시각 — hotels.json 스냅샷과 D1(웹큐 적재) 중 더 최근 값.
       asOfLive = 지금 보이는 시각이 D1 적재 시각(from 웹큐)일 때 true. */
    asOf: "",
    asOfLive: false,
    latestAt: 0,
    /* 카드 한 장의 현재 값 — 날짜 검색 D1 반영·제외 때마다 갱신해 요약 뱃지와 맞춘다. */
    cards: { points: {}, weekend: {} }
  };

  /* ---------------------------------------------------------------- utils */

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function num(n) {
    if (n == null || !isFinite(n)) return "—";
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function won(n) {
    if (n == null || !isFinite(n)) return "—";
    return "₩" + num(n);
  }

  function parseNum(v) {
    var n = parseFloat(String(v == null ? "" : v).replace(/[^0-9.\-]/g, ""));
    return isFinite(n) ? n : null;
  }

  function kstToday() {
    return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }

  function parts(iso) {
    var p = String(iso || "").split("-").map(Number);
    return { y: p[0] || 1970, m: p[1] || 1, d: p[2] || 1 };
  }

  function isoOf(t) {
    var d = new Date(t);
    return d.getUTCFullYear() + "-" + HotelApi.pad(d.getUTCMonth() + 1) + "-" + HotelApi.pad(d.getUTCDate());
  }

  function addDays(iso, days) {
    var p = parts(iso);
    return isoOf(Date.UTC(p.y, p.m - 1, p.d) + days * 86400000);
  }

  function weekday(iso) {
    var p = parts(iso);
    return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); // 5=금 6=토 0=일
  }

  function dateLabel(iso) {
    if (!iso) return "";
    var p = parts(iso);
    return p.m + "월 " + p.d + "일(" + WEEKDAY_KO[weekday(iso)] + ")";
  }

  /* 카드·힌트용 짧은 날짜: 올해면 12/27, 다른 해면 2027.2.13 */
  function shortDate(iso) {
    if (!iso) return "";
    var p = parts(iso);
    var thisYear = Number(kstToday().slice(0, 4));
    return p.y === thisYear ? p.m + "/" + p.d : p.y + "." + p.m + "." + p.d;
  }

  /* 관측일 기준 30일 창 — 디렉터리 카드가 보장하는 범위.
     예) 2026-11-28 관측 → 2026-11-28~2026-12-28 */
  function obsWindow(meta) {
    var start = String((meta && meta.observedAt) || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return { start: "", end: "" };
    return { start: start, end: addDays(start, 30) };
  }

  function isWeekend(iso) {
    var w = weekday(iso);
    return w === 5 || w === 6 || w === 0;
  }

  function nextWeekend(iso) {
    var d = iso || kstToday();
    for (var i = 0; i < 8; i++) {
      if (isWeekend(d)) return d;
      d = addDays(d, 1);
    }
    return d;
  }

  function currencySymbol(cur) {
    var map = {
      KRW: "₩", USD: "$", JPY: "¥", EUR: "€", CNY: "¥", THB: "฿", SGD: "S$", HKD: "HK$",
      AED: "AED ", QAR: "QAR ", GBP: "£", AUD: "A$", KWD: "KWD ", OMR: "OMR ", MYR: "RM ",
      PHP: "₱", IDR: "Rp ", INR: "₹", MOP: "MOP ", MVR: "MVR ", SAR: "SAR ", TWD: "NT$"
    };
    return map[cur] || (cur + " ");
  }

  function cashText(amount, cur) {
    if (amount == null || !cur) return "";
    return currencySymbol(cur) + num(amount);
  }

  /* ISO 시각 → KST 'YYYY-MM-DD HH:MM'. 이미 'KST'가 붙은 문자열은 그대로 둔다. */
  function kstStamp(iso, timeOnly) {
    var s = String(iso == null ? "" : iso).trim();
    if (!s) return "";
    if (/KST\s*$/.test(s)) return timeOnly ? (s.match(/ (\d{2}:\d{2})/) || ["", ""])[1] : s;
    var t = Date.parse(s);
    if (!isFinite(t)) return "";
    var d = new Date(t + 9 * 3600 * 1000);
    var stamp = d.getUTCFullYear() + "-" + HotelApi.pad(d.getUTCMonth() + 1) + "-" + HotelApi.pad(d.getUTCDate()) +
      " " + HotelApi.pad(d.getUTCHours()) + ":" + HotelApi.pad(d.getUTCMinutes());
    return timeOnly ? stamp.slice(11) : stamp;
  }

  /* 데이터 기준 시각 — '2026-12-02 06:00 KST'. meta.observedAt 에 시:분이 없으면
     generatedAt(동기화 시각)으로 시:분을 채운다. */
  function obsStamp(meta) {
    var raw = String((meta && meta.observedAt) || "").trim();
    if (/\d{1,2}:\d{2}/.test(raw)) return raw;
    var gen = kstStamp((meta && meta.generatedAt) || raw);
    if (gen) return gen + " KST";
    return raw.slice(0, 10);
  }

  /* 'YYYY-MM-DD HH:MM KST'·ISO 를 epoch(ms)로 — 두 시각 중 더 최근을 고르는 데만 쓴다. */
  function stampMs(stamp) {
    var s = String(stamp || "").trim();
    if (!s) return null;
    if (/KST\s*$/.test(s)) s = s.replace(/\s*KST\s*$/, "");
    var t = Date.parse(s.indexOf("T") > 0 ? s : s.replace(" ", "T") + "+09:00");
    return isFinite(t) ? t : null;
  }

  /* ISO·'YYYY-MM-DD HH:MM'·'… KST' → 상단 표기 'YYYY-MM-DD HH:MM KST'. */
  function asOfStamp(value) {
    var s = String(value || "").trim();
    if (!s) return "";
    if (/KST\s*$/.test(s)) return s;
    if (!/\d{1,2}:\d{2}/.test(s)) return s;   // 날짜만 있으면 시각을 지어내지 않는다
    var clock = kstStamp(s);
    return clock ? clock + " KST" : "";
  }

  /* 상단 기준 시각을 화면 전체(요약 뱃지·주의 문구·가이드 데이터 칸)에 한 번에 반영한다.
     더 이른 시각으로는 내리지 않는다 — 스냅샷과 D1 중 늘 최근 값을 보여 준다. */
  function setAsOf(stamp, live) {
    if (!stamp) return;
    var prev = state.asOf;
    var a = stampMs(prev), b = stampMs(stamp);
    if (a !== null && b !== null && b <= a) return;   // 같거나 더 이른 시각이면 그대로 둔다
    if (live === true) state.asOfLive = true;
    state.asOf = stamp;
    $$("[data-asof]").forEach(function (el) { el.textContent = stamp; });
    $$("[data-observed-at]").forEach(function (el) { el.textContent = stamp; });
    var status = $("#data-status");
    if (status) {
      status.textContent = stamp + " 기준" + (state.asOfLive ? " · 오늘 조회 결과 반영" : "");
    }
  }

  /* D1 최신 적재 시각을 읽어 상단 기준 시각을 올린다 — /api/hotel/latest (1행 읽기).
     실패하면 스냅샷 시각을 그대로 둔다(사용자에게 에러를 띄우지 않는다). */
  function refreshLiveAsOf() {
    if (!HotelApi.loadLatest) return Promise.resolve();
    state.latestAt = Date.now();
    return HotelApi.loadLatest().then(function (latest) {
      if (!latest || !latest.observedAt) return;
      var live = asOfStamp(latest.observedAtKst || latest.observedAt);
      if (live) setAsOf(live, true);
    });
  }

  /* 월별 달력·날짜 조회 응답의 freshness.collected_at — 방금 읽은 D1 값이 더 최근이면
     상단 기준 시각도 같이 올린다(카드 하단 'D1 · HH:MM KST'와 같은 원천). */
  function noteD1Stamp(iso) {
    var live = asOfStamp(iso);
    if (live) setAsOf(live, true);
  }

  function badgeOf(h) {
    if (h.excluded) return { cls: "badge--excluded", text: "숙박권 제외 유형" };
    if (h.rewardType === "STANDARD") return { cls: "badge--standard", text: "숙박권 가능" };
    if (h.rewardType === "PREMIUM") return { cls: "badge--premium", text: "Premium만" };
    if (h.soldOut) return { cls: "badge--soldout", text: "매진" };
    if (h.rewardType === "NO_POINTS") return { cls: "badge--unknown", text: "포인트 없음" };
    return { cls: "badge--unknown", text: "포인트 정보 없음" };
  }

  /* --------------------------------------------------------------- data */

  function fillRegions(select, keepValue) {
    var regions = state.meta.regions || [];
    var counts = {};
    state.hotels.forEach(function (h) { counts[h.region] = (counts[h.region] || 0) + 1; });
    var html = '<option value="">전체 권역</option>';
    regions.forEach(function (r) {
      if (!counts[r]) return;
      html += '<option value="' + esc(r) + '">' + esc(r) + " (" + counts[r] + ")</option>";
    });
    select.innerHTML = html;
    if (keepValue != null) select.value = keepValue;
  }

  function fillCities(select, region, keepValue, standardOnly) {
    var list = state.cities.filter(function (c) {
      if (region && c.region !== region) return false;
      if (standardOnly && !c.standard) return false;
      return true;
    });
    var html = '<option value="">도시 선택</option>';
    list.forEach(function (c) {
      html += '<option value="' + esc(c.city) + '">' + esc(c.cityKo) +
        (c.cityKo !== c.city ? " " + esc(c.city) : "") +
        " · " + (standardOnly ? "숙박권 " + c.standard : c.count) + "곳</option>";
    });
    select.innerHTML = html;
    if (keepValue && list.some(function (c) { return c.city === keepValue; })) select.value = keepValue;
  }

  function hotelsInCity(city) {
    return state.hotels.filter(function (h) { return h.city === city; });
  }

  /* ---------------------------------------------------------- card render */

  function calcBlock(h, ctx) {
    var cur = h.cashCurrency || "KRW";
    var rate = cur === "KRW" ? 1 : (state.fx[cur] || "");
    var curOptions = ["KRW", "USD", "JPY", "EUR", "CNY", "THB", "SGD", "HKD", "AED", "QAR", "GBP", "AUD"];
    if (curOptions.indexOf(cur) === -1) curOptions.unshift(cur);
    var opts = curOptions.map(function (c) {
      return '<option value="' + c + '"' + (c === cur ? " selected" : "") + ">" + c + "</option>";
    }).join("");

    return '' +
      '<div class="calc" id="calc-' + esc(h.code) + '" hidden>' +
        '<div class="calc__head">' +
          '<span class="calc__title">1포인트 가치 계산</span>' +
          '<button type="button" class="btn--link" data-close="' + esc(h.code) + '">닫기</button>' +
        "</div>" +
        '<div class="calc__grid">' +
          '<div class="field"><label for="cash-' + esc(h.code) + '">세금 포함 현금가</label>' +
            '<input class="input" id="cash-' + esc(h.code) + '" inputmode="decimal" data-f="cash" value="' +
              (h.cashAmount != null && !h.cashCarriedForward ? esc(h.cashAmount) : "") + '" placeholder="예: 512706"></div>' +
          '<div class="field"><label for="cur-' + esc(h.code) + '">통화</label>' +
            '<select class="select" id="cur-' + esc(h.code) + '" data-f="cur">' + opts + "</select></div>" +
          '<div class="field" data-fxwrap' + (cur === "KRW" ? " hidden" : "") + '>' +
            '<label for="rate-' + esc(h.code) + '">환율 (1 ' + esc(cur) + ' = 원)</label>' +
            '<input class="input" id="rate-' + esc(h.code) + '" inputmode="decimal" data-f="rate" value="' +
              (rate || "") + '" placeholder="환율 입력"></div>' +
          '<div class="field"><label for="pts-' + esc(h.code) + '">필요 포인트</label>' +
            '<input class="input" id="pts-' + esc(h.code) + '" inputmode="numeric" data-f="points" value="' +
              (h.points != null ? esc(h.points) : "") + '" placeholder="예: 80000"></div>' +
          '<div class="field"><label for="extra-' + esc(h.code) + '">포인트 결제 추가비용 (원)</label>' +
            '<input class="input" id="extra-' + esc(h.code) + '" inputmode="decimal" data-f="extra" value="0"></div>' +
        "</div>" +
        '<div class="calc__out" data-out aria-live="polite"></div>' +
        '<p class="calc__note">값은 직접 입력·수정할 수 있습니다. 공식 예약 화면의 세금 포함 총액을 넣으면 실제 가치가 나옵니다.</p>' +
      "</div>";
  }

  function selectedRange(ctx) {
    var form = state[ctx] || {};
    return [ctx === "weekend" ? form.date : form.checkIn, form.checkOut];
  }

  // Use UTC date arithmetic: checkout is excluded and local DST cannot skip a date.
  function stayDates(checkIn, checkOut) {
    var count = Math.min(nightCount(checkIn, checkOut), 31);
    var dates = [];
    for (var i = 0; i < count; i++) dates.push(addDays(checkIn, i));
    return dates;
  }

  function usesNightlyRows(ctx) {
    if (ctx !== "points" && ctx !== "weekend") return false;
    var range = selectedRange(ctx);
    return !!(range[0] && range[1] && (ctx === "weekend" || nightCount(range[0], range[1]) > 1));
  }

  function card(h, ctx) {
    var multi = usesNightlyRows(ctx);
    var badge = multi ? { cls: "badge--unknown", text: ctx === "weekend" ? "숙박권 사용 여부" : "날짜별 요금" } : ctx === "weekend"
      ? { cls: "badge--unknown", text: "날짜 확인 중" }
      : badgeOf(h);
    var loc = (h.cityKo || h.city) + " · " + (h.countryKo || h.country);
    var pointsLine = ctx === "weekend"
      ? '<p class="hcard__points hcard__points--none">조회 중</p>'
      : (h.points != null
        ? '<p class="hcard__points">' + num(h.points) + "<small>P</small></p>"
        : '<p class="hcard__points hcard__points--none">포인트 정보 없음</p>');
    var cashLine = ctx === "weekend"
      ? '<p class="hcard__cash">' + esc(state.weekend.date || "") + " 실제 요금 확인 중</p>"
      : (h.cashAmount != null
        ? '<p class="hcard__cash">' +
          (h.cashCarriedForward ? "이전 현금가 (" + esc(String(h.cashObservedAt || "").slice(0, 10)) + ") " : "최저 현금가 ") +
          esc(cashText(h.cashAmount, h.cashCurrency)) +
          (h.cashKrw && h.cashCurrency !== "KRW" ? " ≈ " + won(h.cashKrw) : "") + "</p>"
        : '<p class="hcard__cash">현금가 미표시</p>');
    var vppLine = (ctx !== "weekend" && h.valuePerPoint != null)
      ? '<p class="hcard__vpp">≈ ' + h.valuePerPoint.toFixed(2) + "원/P</p>"
      : "";

    var officialHref = h.url;
    var officialText = "호텔 페이지 ↗";
    if (ctx === "points" && state.points.checkIn) {
      officialHref = HotelApi.officialUrl(h.code, state.points.checkIn, state.points.checkOut, state.points.adults);
      officialText = "공식 날짜 조회 ↗";
    }
    if (ctx === "weekend") {
      officialHref = HotelApi.officialUrl(h.code, state.weekend.date,
        state.weekend.checkOut || addDays(state.weekend.date, 1), state.weekend.adults);
      officialText = "공식 날짜 조회 ↗";
    }
    if (ctx === "dir" && state.dir.checkIn && state.dir.checkOut) {
      officialHref = HotelApi.officialUrl(h.code, state.dir.checkIn, state.dir.checkOut, state.dir.adults);
      officialText = "공식 날짜 조회 ↗";
    }
    var cityHref = (ctx === "dir" && state.dir.checkIn && state.dir.checkOut && h.city)
      ? HotelApi.searchUrl(h.brand, h.city, h.country, state.dir.checkIn, state.dir.checkOut, state.dir.adults)
      : "";

    var saveLine = "";
    if (ctx === "weekend") {
      saveLine = '<div class="hcard__save">선택한 날짜(' + esc(state.weekend.date || "") + ')의 Standard Room Rewards 가능 여부를 확인하고 있어요.</div>';
    }

    var obs = ctx === "weekend"
      ? (state.weekend.date ? state.weekend.date + " 요금 확인 중" : "날짜별 요금 확인 중")
      : (h.observedAtLabel
        ? "향후 30일 최저" + (state.obs.end ? "(" + shortDate(state.obs.end) + "까지)" : "")
        : "포인트 정보가 아직 없어요");

    var noteBits = [obs];
    if (h.note) noteBits.push(h.note);
    if (h.exclusionNote) noteBits.push(h.exclusionNote);

    return '' +
      '<article class="hcard" data-code="' + esc(h.code) + '">' +
        '<div class="hcard__top">' +
          '<span class="hcard__brand" data-brand="' + esc(h.brand) + '">' + esc(h.brandLabel) + "</span>" +
          '<span class="badge ' + badge.cls + '">' + esc(badge.text) + "</span>" +
        "</div>" +
        '<h3 class="hcard__name">' + esc(h.name) + "</h3>" +
        '<p class="hcard__loc">' + esc(loc) + "</p>" +
        (multi ? '<div class="hcard__stay" data-stay aria-label="' + (ctx === "weekend" ? "날짜별 숙박권 사용 여부" : "날짜별 1박 요금") + '">' +
            initialStayRows(ctx) + '</div>'
          : '<div class="hcard__main"><div>' + pointsLine + '</div><div class="hcard__side">' + cashLine + vppLine + '</div></div>' +
            saveLine + '<p class="hcard__note">' + esc(noteBits.join(" · ")) + '</p>') +
        '<div class="hcard__actions">' +
          '<a class="btn btn--sm" href="' + esc(officialHref) + '" target="_blank" rel="noopener noreferrer">' + officialText + "</a>" +
          (cityHref ? '<a class="btn btn--ghost btn--sm" href="' + esc(cityHref) + '" target="_blank" rel="noopener noreferrer">같은 도시 날짜 목록 ↗</a>' : "") +
          (multi ? "" : '<button type="button" class="btn btn--ghost btn--sm" data-calc="' + esc(h.code) + '">가치 계산</button>') +
          '<button type="button" class="btn btn--ghost btn--sm" data-cal="' + esc(h.code) + '" data-cal-context="' + esc(ctx) + '">월별 달력</button>' +
        "</div>" +
        (multi ? "" : calcBlock(h, ctx)) +
      "</article>";
  }

  /* -------------------------------------------------------- points query */

  function runPointsQuery(e) {
    if (e) e.preventDefault();
    var err = $("#points-error");
    err.hidden = true;
    var hint = $("#points-idle");
    if (hint) hint.hidden = true;
    var f = state.points;
    f.region = $("#p-region").value;
    f.city = $("#p-city").value;
    f.checkIn = $("#p-checkin").value;
    f.checkOut = $("#p-checkout").value;
    f.adults = $("#p-adults").value;

    if (!f.city) return showError(err, "도시를 선택해 주세요.");
    if (!f.checkIn || !f.checkOut) return showError(err, "체크인·체크아웃 날짜를 모두 선택해 주세요.");
    if (f.checkOut <= f.checkIn) return showError(err, "체크아웃 날짜는 체크인 다음 날 이후여야 합니다.");
    if (f.checkIn < kstToday()) return showError(err, "지난 날짜입니다. 오늘 이후 날짜를 선택해 주세요.");

    var list = hotelsInCity(f.city);

    list.sort(function (a, b) {
      if (a.standardAvailable !== b.standardAvailable) return a.standardAvailable ? -1 : 1;
      if (a.points == null && b.points == null) return a.name.localeCompare(b.name);
      if (a.points == null) return 1;
      if (b.points == null) return -1;
      return a.points - b.points;
    });

    setCardState("points", list);

    $("#points-result").hidden = false;
    $("#points-result").innerHTML = '' +
      '<div class="result__head">' +
        '<h2 class="result__title">' + esc(cityName(f.city)) + " 포인트 숙박</h2>" +
        '<p class="result__meta">' + esc(dateLabel(f.checkIn)) + " → " + esc(dateLabel(f.checkOut)) +
          " · 성인 " + esc(f.adults) + "명 · " + (f.checkOut ? nightCount(f.checkIn, f.checkOut) : 1) + "박</p>" +
      "</div>" +
      '<div class="result__summary">' + summaryChips("points") + "</div>" +
      '<div class="queue-banner" id="points-sync" role="status" aria-live="polite" hidden></div>' +
      '<div class="notice notice--amber"><span class="notice__icon" aria-hidden="true">!</span><div>' +
        (usesNightlyRows("points") ? "날짜별 1박 참고값이에요. 연박 가능 여부와 전체 요금은 힐튼에서 확인해 주세요."
          : "스탠다드룸 매진 시 프리미엄·매진으로 표시되며, 현금가 미표시는 별도 조회가 필요한 상태예요.") +
      "</div></div>" +
      '<div class="cards' + (list.length === 1 ? " cards--single" : "") + '" id="points-cards">' +
        (list.length ? list.map(function (h) { return card(h, "points"); }).join("")
          : '<div class="empty"><b>이 도시에는 등록된 하이엔드 호텔이 없습니다.</b>다른 도시를 선택해 주세요.</div>') +
      "</div>";

    hydrateCalcs($("#points-result"));
    if (e) $("#points-result").scrollIntoView({ behavior: "smooth", block: "start" });

    /* 체크인 월 달력을 D1에서 확인하고, 아직 없는 달만 웹큐에 넣는다. */
    saveSelection("points", f);
    startD1Sync("points", f.city, f.checkIn, f.checkOut, f.adults);
  }

  /* ------------------------------------------------------- weekend query */

  function runWeekendQuery(e) {
    if (e) e.preventDefault();
    var err = $("#weekend-error");
    err.hidden = true;
    var hint = $("#weekend-idle");
    if (hint) hint.hidden = true;
    var f = state.weekend;
    f.region = $("#w-region").value;
    f.city = $("#w-city").value;
    f.adults = $("#w-adults").value;

    if (!f.city) return showError(err, "도시를 선택해 주세요.");
    if (!f.date) return showError(err, "달력에서 금·토·일 날짜를 선택해 주세요.");
    if (f.date < kstToday()) return showError(err, "지난 날짜입니다. 오늘 이후 날짜를 선택해 주세요.");
    if (!isWeekend(f.date)) {
      return showError(err, "주말숙박권은 " + WEEKEND_LABEL + " 숙박에만 사용할 수 있습니다.");
    }
    if (!f.checkOut || f.checkOut <= f.date) f.checkOut = addDays(f.date, 1);

    var all = hotelsInCity(f.city);
    var usable = all.filter(function (h) { return !h.excluded; });
    var excluded = all.filter(function (h) { return h.excluded; });

    usable.sort(function (a, b) {
      return (a.name || "").localeCompare(b.name || "");
    });

    setCardState("weekend", usable, true);

    $("#weekend-result").hidden = false;
    $("#weekend-result").innerHTML = '' +
      '<div class="result__head">' +
        '<h2 class="result__title">' + esc(cityName(f.city)) + " 주말숙박권</h2>" +
        '<p class="result__meta">' + esc(dateLabel(f.date)) + " 체크인 · " + esc(dateLabel(f.checkOut)) +
          " 체크아웃 · " + nightCount(f.date, f.checkOut) + "박 · 성인 " + esc(f.adults) + "명</p>" +
      "</div>" +
      '<div class="result__summary">' + summaryChips("weekend") + "</div>" +
      '<div class="queue-banner" id="weekend-sync" role="status" aria-live="polite" hidden></div>' +
      '<div class="cards' + (usable.length === 1 ? " cards--single" : "") + '" id="weekend-cards">' +
        (usable.length ? usable.map(function (h) { return card(h, "weekend"); }).join("")
          : '<div class="empty"><b>이 도시에는 선택한 날짜에 쓸 수 있는 Standard Room Reward 호텔이 없습니다.</b>' +
            "Premium Room Rewards만 열려 있거나, 아직 포인트를 조회하지 않은 상태입니다. " +
            "다른 도시를 선택하거나 공식 힐튼에서 날짜별 Standard 재고를 확인해 주세요.</div>") +
      "</div>" +
      (excluded.length
        ? '<p class="hint">올인클루시브 등 숙박권 제외 유형 ' + excluded.length + "곳은 목록에서 제외했습니다.</p>"
        : "") +
      (usesNightlyRows("weekend") ? '<p class="hint">스탠다드 객실은 각 날짜의 1박 조회 기준입니다. 연박 가능 여부와 숙박권 사용은 힐튼에서 확인해 주세요.</p>'
        : '<p class="hint">절약액은 30일 최저 현금가 기준이에요. 리조트피·도시세는 별도입니다.</p>');

    hydrateCalcs($("#weekend-result"));
    if (e) $("#weekend-result").scrollIntoView({ behavior: "smooth", block: "start" });

    /* 체크인 달력을 D1에서 확인하고, 아직 없는 달만 웹큐에 넣는다. */
    saveSelection("weekend", f);
    startD1Sync("weekend", f.city, f.date, f.checkOut, f.adults);
  }

  function nightCount(a, b) {
    return Math.max(1, Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000));
  }

  function cityName(city) {
    var c = state.cities.filter(function (x) { return x.city === city; })[0];
    if (!c) return city;
    return c.cityKo === c.city ? c.city : (c.cityKo + " " + c.city);
  }

  function showError(el, msg) {
    el.textContent = msg;
    el.hidden = false;
  }

  /* ------------------------------------------------ 결과 요약 뱃지(카드와 같은 값) */

  /* 결과를 그릴 때 카드 한 장의 값을 state.cards 에 복사해 둔다.
     날짜 검색으로 D1 값이 입혀지거나 카드가 빠지면 같은 배열을 고쳐
     요약 뱃지도 모순 없이 다시 계산한다. */
  function setCardState(ctx, list, blankWeekend) {
    var map = {};
    list.forEach(function (h) {
      if (blankWeekend || usesNightlyRows(ctx)) {
        map[h.code] = { standard: false, points: null, cashKrw: null, hidden: false };
      } else {
        map[h.code] = {
          standard: Boolean(h.standardAvailable && !h.excluded),
          points: h.points == null ? null : h.points,
          cashKrw: h.cashKrw == null ? null : h.cashKrw,
          hidden: false
        };
      }
    });
    state.cards[ctx] = map;
  }

  function summaryChips(ctx) {
    var map = state.cards[ctx] || {};
    var list = Object.keys(map).map(function (k) { return map[k]; }).filter(function (c) { return !c.hidden; });
    var standard = list.filter(function (c) { return c.standard; });
    if (usesNightlyRows(ctx)) {
      return '<span class="sum-chip">하이엔드 <b>' + list.length + '</b>곳</span>' +
        '<span class="sum-chip">스탠다드 객실 확인 <b>' + standard.length + '</b>곳 (1박 기준)</span>';
    }
    if (ctx === "points") {
      var pts = list.map(function (c) { return c.points; }).filter(function (v) { return v != null; });
      var minP = pts.length ? Math.min.apply(null, pts) : null;
      return '<span class="sum-chip">하이엔드 <b>' + list.length + "</b>곳</span>" +
        '<span class="sum-chip">숙박권 가능(Standard) <b>' + standard.length + "</b>곳</span>" +
        (minP != null ? '<span class="sum-chip">최저 <b>' + num(minP) + "P</b></span>" : "");
    }
    var savings = standard.map(function (c) { return c.cashKrw; }).filter(function (v) { return v != null; });
    var maxSave = savings.length ? Math.max.apply(null, savings) : null;
    return '<span class="sum-chip">사용 가능 <b>' + standard.length + "</b>곳</span>" +
      (maxSave != null ? '<span class="sum-chip">최대 절약 <b>' + won(maxSave) + "</b></span>" : "") +
      '<span class="sum-chip">기준 <b>Standard Room Reward</b></span>';
  }

  function updateSummary(ctx) {
    var el = $("#" + ctx + "-result .result__summary");
    if (el) el.innerHTML = summaryChips(ctx);
  }

  /* --------------------------------- 날짜 검색 → D1 월 달력 조회 · 누락 월만 웹큐 */

  /* 상단 검색(포인트 조회 · 주말숙박권)을 하면 그 도시 호텔들의 '체크인 월' 달력을
     D1 에서 먼저 확인한다.
       · days[].date === checkIn 인 12시간 안 저장값이 있으면 그 날짜 값으로 바꾼다.
       · 그 달이 12시간 안에 수집됐는데도(신선한 달) 그 날짜 행이 없을 때만 — 힐튼 달력에
         아직 날짜가 열리지 않은 경우 — 카드를 결과에서 뺀다.
       · 달 자체가 아직 수집 전이거나 12시간이 지났으면 카드는 그대로 두고
         그 호텔-월만 웹큐에 넣어 대기열 안내를 띄운다(수집이 끝나면 자동 반영).
       · 12시간이 지난 행은 우선 보여 주되 그 호텔-월만 웹큐에서 갱신한다. */
  var D1SYNC_POLL_MS = 9000;
  var D1SYNC_POLL_MAX = 40;      // 9초 × 40 ≈ 6분
  var D1SYNC = { timer: null, tries: 0, token: 0, ctx: "", month: "", checkIn: "", checkOut: "", adults: "2", codes: [], item: {} };

  function stopD1Sync() {
    if (D1SYNC.timer) { clearTimeout(D1SYNC.timer); D1SYNC.timer = null; }
    D1SYNC.token += 1;
    D1SYNC.ctx = "";
    D1SYNC.codes = [];
    D1SYNC.item = {};
  }

  function d1Alive(ctx, run) {
    return D1SYNC.ctx === ctx && D1SYNC.token === run;
  }

  function setSyncBox(ctx, html, kind) {
    var el = $("#" + ctx + "-sync");
    if (!el) return;
    if (!html) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.className = "queue-banner" + (kind ? " is-" + kind : "");
    el.innerHTML = '<span class="queue-banner__dot" aria-hidden="true"></span><span>' + html + "</span>";
  }

  function d1Counts() {
    var out = { applied: 0, missing: 0, stale: 0, queued: 0, waiting: 0, cooldown: 0, failed: 0, total: D1SYNC.codes.length };
    D1SYNC.codes.forEach(function (code) {
      var st = D1SYNC.item[code] || {};
      if (st.applied) out.applied += 1;
      if (st.missing) out.missing += 1;
      if (st.stale && !st.applied) out.stale += 1;
      if (st.queued) { out.queued += 1; if (!st.applied) out.waiting += 1; }
      if (st.cooldown) out.cooldown += 1;
      if (st.failed) out.failed += 1;
    });
    return out;
  }

  function updateSyncBox() {
    var ctx = D1SYNC.ctx;
    if (!ctx) return;
    var c = d1Counts();
    if (D1SYNC.dates.length) { showStayStatus(ctx, c, false); return; }
    var bits = [];
    if (c.waiting) bits.push("조회 요청 <b>" + c.waiting + "</b>건 등록됨 · 완료 시 자동 반영");
    if (c.applied) bits.push(shortDate(D1SYNC.checkIn) + " 요금 <b>" + c.applied + "</b>곳 반영");
    if (c.stale) bits.push("이전 조회 결과 <b>" + c.stale + "</b>곳");
    if (c.missing) bits.push("공식 달력 미오픈 <b>" + c.missing + "</b>곳 제외");
    if (c.cooldown || c.failed) bits.push("확인 못 한 " + (c.cooldown + c.failed) + "곳");
    var kind = c.applied ? (c.waiting ? "queued" : "ok") : (c.queued || c.stale ? "queued" : "loading");
    setSyncBox(ctx, bits.length ? bits.join(" · ") : D1SYNC.checkIn + " 요금을 확인하고 있어요…", kind);
  }

  /* 체크인 날짜의 D1 값으로 카드 한 장을 다시 그린다. */
  function applyD1Day(ctx, code, day, stale) {
    var root = $("#" + (ctx === "points" ? "points-cards" : "weekend-cards"));
    var el = root ? $('.hcard[data-code="' + code + '"]', root) : null;
    if (!el || !day) return false;
    el.hidden = false;
    el.removeAttribute("data-d1-missing");
    var standard = day.rewardType === "standard";

    var pts = $(".hcard__points", el);
    if (pts) {
      pts.className = "hcard__points" + (day.points == null ? " hcard__points--none" : "");
      pts.innerHTML = day.points != null ? num(day.points) + "<small>P</small>"
        : (day.rewardType === "sold_out" ? "매진" : "포인트 정보 없음");
    }
    var side = $(".hcard__side", el);
    if (side) {
      side.innerHTML = '<p class="hcard__cash">' +
          (day.cashKrw != null ? "세금 포함 " + won(day.cashKrw) : "현금가 미표시") + "</p>" +
        (day.valuePerPoint != null ? '<p class="hcard__vpp">≈ ' + day.valuePerPoint.toFixed(2) + "원/P</p>" : "");
    }
    var badge = $(".badge", el);
    if (badge) {
      var b = day.rewardType === "standard" ? { cls: "badge--standard", text: "숙박권 가능" }
        : day.rewardType === "premium" ? { cls: "badge--premium", text: "Premium만" }
          : day.rewardType === "sold_out" ? { cls: "badge--soldout", text: "매진" }
            : { cls: "badge--unknown", text: "포인트 정보 없음" };
      badge.className = "badge " + b.cls;
      badge.textContent = b.text;
    }
    var note = $(".hcard__note", el);
    if (note) {
      var clock = kstStamp(day.observedAt, true);
      note.textContent = day.date + " 1박" + (clock ? " · " + clock + " KST 조회" : "") +
        (stale ? " · 12시간 경과" : "") + " · " + rewardLabel(day.rewardType);
    }
    var save = $(".hcard__save", el);
    if (save && ctx === "weekend") {
      if (standard) {
        save.innerHTML = day.cashKrw != null
          ? "숙박권 1장 사용 시 약 <b>" + won(day.cashKrw) + "</b> 절약 (Standard · " + WEEKEND_LABEL + " 숙박)"
          : "가치 계산에서 현금가를 넣으면 절약액이 계산됩니다.";
      } else if (day.rewardType === "premium") {
        save.textContent = "주말숙박권 사용 불가 — 이 날짜는 Premium Room Rewards만 열려 있어요.";
      } else if (day.rewardType === "sold_out") {
        save.textContent = "주말숙박권 사용 불가 — 이 날짜는 매진이에요.";
      } else {
        save.textContent = "이 날짜의 Standard 재고를 확인하지 못했어요. 공식 날짜 조회로 확인해 주세요.";
      }
    }
    /* 가치 계산 입력칸도 D1 값으로 맞춘다 */
    var cashIn = $("#cash-" + code, el), ptsIn = $("#pts-" + code, el);
    if (cashIn && day.cashKrw != null) cashIn.value = day.cashKrw;
    if (ptsIn && day.points != null) ptsIn.value = day.points;
    el.setAttribute("data-d1", day.date);
    var cs = state.cards[ctx] && state.cards[ctx][code];
    if (cs) {
      cs.standard = standard;
      cs.points = day.points == null ? null : day.points;
      cs.cashKrw = day.cashKrw == null ? null : day.cashKrw;
      cs.hidden = false;
      updateSummary(ctx);
    }
    return true;
  }

  function hideD1MissingDay(ctx, code) {
    var root = $("#" + (ctx === "points" ? "points-cards" : "weekend-cards"));
    var el = root ? $('.hcard[data-code="' + code + '"]', root) : null;
    if (!el) return false;
    el.hidden = true;
    el.setAttribute("data-d1-missing", D1SYNC.checkIn);
    var cs = state.cards[ctx] && state.cards[ctx][code];
    if (cs) { cs.hidden = true; updateSummary(ctx); }
    return true;
  }

  /* 선택 날짜를 아직 수집하지 않아 웹큐에 넣은 카드 — 30일 최저값을 그대로 보여 주되,
     카드 하단에 그 날짜 수집 대기 중임을 한 번만 덧붙인다. */
  function markD1Waiting(ctx, code) {
    var root = $("#" + (ctx === "points" ? "points-cards" : "weekend-cards"));
    var el = root ? $('.hcard[data-code="' + code + '"]', root) : null;
    if (!el) return;
    var note = $(".hcard__note", el);
    if (!note || note.getAttribute("data-d1-wait") === "1") return;
    note.setAttribute("data-d1-wait", "1");
    if (ctx === "weekend") {
      note.textContent = D1SYNC.checkIn + " 조회 대기 중 (완료 시 자동 반영)";
    } else {
      note.textContent = note.textContent + " · " + D1SYNC.checkIn + " 요금은 조회 대기";
    }
  }

  function startD1Sync(ctx, city, checkIn, checkOut, adults) {
    stopD1Sync();
    var month = String(checkIn || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    if (String(checkIn) < kstToday() || month < kstToday().slice(0, 7)) return;   // 지난 날짜는 조회·웹큐 금지
    var list = hotelsInCity(city).filter(function (h) { return !h.excluded; });
    if (!list.length) return;

    D1SYNC.ctx = ctx;
    D1SYNC.month = month;
    D1SYNC.checkIn = String(checkIn);
    D1SYNC.checkOut = checkOut || addDays(checkIn, 1);
    D1SYNC.adults = String(adults || 2);
    D1SYNC.codes = list.map(function (h) { return h.code; });
    D1SYNC.tries = 0;
    D1SYNC.item = {};
    D1SYNC.dates = usesNightlyRows(ctx) ? stayDates(checkIn, D1SYNC.checkOut) : [];
    D1SYNC.months = Array.from(new Set(D1SYNC.dates.map(function (date) { return date.slice(0, 7); })));
    D1SYNC.codes.forEach(function (code) { D1SYNC.item[code] = { months: {} }; });

    setSyncBox(ctx, D1SYNC.dates.length ? "선택한 날짜를 확인하고 있어요…" : D1SYNC.checkIn + " 요금을 확인하고 있어요…", "loading");
    runD1SyncPass(D1SYNC.token);
  }

  function d1Open(codes) {
    return codes.filter(function (code) {
      var st = D1SYNC.item[code] || {};
      return !st.applied && !st.settled && !st.cooldown && !st.failed;
    });
  }

  function runD1SyncPass(run) {
    var ctx = D1SYNC.ctx;
    if (!ctx || !d1Alive(ctx, run)) return;
    var todo = d1Open(D1SYNC.codes);
    if (!todo.length) { finishD1Sync(); return; }
    Promise.all(todo.map(function (code) { return D1SYNC.dates.length ? syncStayHotel(code, run) : syncOneHotel(code, run); })).then(function () {
      if (!d1Alive(ctx, run)) return;
      updateSyncBox();
      if (!d1Open(D1SYNC.codes).length) { finishD1Sync(); return; }
      D1SYNC.tries += 1;
      if (D1SYNC.tries > D1SYNC_POLL_MAX) {
        setSyncBox(ctx, "아직 조회가 끝나지 않았어요. 잠시 뒤 [조회]를 다시 누르면 이어서 반영됩니다.", "warn");
        return;
      }
      if (D1SYNC.timer) clearTimeout(D1SYNC.timer);
      D1SYNC.timer = setTimeout(function () {
        if (d1Alive(ctx, run)) runD1SyncPass(run);
      }, D1SYNC_POLL_MS);
    });
  }

  function finishD1Sync() {
    var ctx = D1SYNC.ctx;
    if (!ctx) return;
    var c = d1Counts();
    if (D1SYNC.dates.length) { showStayStatus(ctx, c, true); return; }
    if (c.applied) {
      setSyncBox(ctx, "<b>" + D1SYNC.checkIn + "</b> 요금을 <b>" + c.applied + "</b>곳에 반영했어요." +
        (c.missing ? " 공식 달력에 아직 열리지 않은 " + c.missing + "곳은 제외했습니다." : "") +
        (c.waiting ? " 조회 요청 " + c.waiting + "건은 완료 시 자동 반영됩니다." : "") +
        (c.cooldown || c.failed ? " (확인 못 한 " + (c.cooldown + c.failed) + "곳)" : ""), "ok");
    } else if (c.cooldown || c.failed) {
      setSyncBox(ctx, "날짜별 요금을 불러오지 못했습니다. 매진이라는 뜻이 아닙니다. 잠시 뒤 [조회]를 다시 눌러 주세요.", "warn");
    } else if (c.waiting || c.queued) {
      setSyncBox(ctx, D1SYNC.checkIn + " 요금은 아직 미조회라 조회 요청으로 <b>" + (c.waiting || c.queued) +
        "</b>건 등록했습니다. 조회가 끝나면 카드에 자동 반영됩니다.", "queued");
    } else {
      setSyncBox(ctx, D1SYNC.checkIn + " 날짜는 미조회입니다. [월별 달력]이나 공식 날짜 조회로 확인해 주세요.", "warn");
    }
  }

  function showStayStatus(ctx, counts, finished) {
    var issues = counts.failed + counts.cooldown;
    var text = counts.waiting ? "조회 요청했습니다. 완료 시 자동 반영됩니다."
      : finished ? (issues ? "일부 날짜를 확인하지 못했어요." : (ctx === "weekend" ? "날짜별 숙박권 사용 여부를 확인했어요." : "날짜별 1박 참고값이에요. 연박 요금은 힐튼에서 확인해 주세요."))
        : "선택한 날짜를 확인하고 있어요…";
    setSyncBox(ctx, text, issues ? "warn" : finished && !counts.waiting ? "ok" : "loading");
  }

  function stayRows(dates, months) {
    var labels = { standard: "스탠다드 객실", premium: "프리미엄만", sold_out: "매진" };
    return dates.map(function (date) {
      var month = months[date.slice(0, 7)] || {};
      var day = month.days && month.days[date];
      var status = day ? (labels[day.rewardType] || "포인트 미확인")
        : month.fresh ? "달력에 미표시" : month.done ? "미조회" : "확인 중";
      return { date: date, day: day, label: status, stale: !!day && !month.fresh };
    });
  }

  function initialStayRows(ctx) {
    var range = selectedRange(ctx);
    return stayRowsHtml(stayRows(stayDates(range[0], range[1]), {}), nightCount(range[0], range[1]), ctx, state[ctx].adults);
  }

  function rewardEligibility(row, adults) {
    if (!row.day || row.stale) return "숙박권 사용 미확인";
    if (row.day.rewardType === "standard") return Number(adults) > 2 ? "인원 조건 확인" : "숙박권 사용 가능";
    if (row.day.rewardType === "premium" || row.day.rewardType === "sold_out") return "숙박권 사용 불가";
    return "숙박권 사용 미확인";
  }

  function stayRowsHtml(rows, nights, ctx, adults) {
    var weekend = ctx === "weekend";
    return '<p class="hcard__stay-title">' + (weekend ? "날짜별 숙박권 사용 여부" : "날짜별 1박 참고 요금") +
      (nights > rows.length ? " · 처음 " + rows.length + "박만 표시" : "") + '</p>' +
      '<ul class="hcard__stay-list">' + rows.map(function (row) {
        var day = row.day || {};
        var price = day.points == null ? "포인트 미표시" : num(day.points) + "P";
        var cash = day.cashKrw == null ? "현금가 미표시" : "현금가 " + won(day.cashKrw);
        var checkout = addDays(row.date, 1);
        var end = parts(checkout);
        return '<li data-night="' + esc(row.date) + '"><span><strong>' + esc(shortDate(row.date)) +
          ' → ' + end.m + '/' + end.d + '</strong> ' + esc(weekend && !row.day ? (row.label === "확인 중" ? "확인 중" : "객실 미확인") : row.label) +
          (row.stale ? ' <small>이전 조회</small>' : '') + '</span><span>' +
          (weekend ? rewardEligibility(row, adults) : price + ' · ' + cash) + '</span></li>';
      }).join("") + '</ul><p class="hcard__stay-note">' +
      (weekend ? "숙박권은 스탠다드 객실 2인 기준입니다. 실제 사용 및 연박 가능 여부는 힐튼에서 확인하세요."
        : "연박 가능 여부·전체 요금은 힐튼 공식 조회에서 확인하세요.") + '</p>';
  }

  function highlightFreshHotelCard(el) {
    if (!el || el.hidden || el.classList.contains("hcard--fresh-lookup")) return;
    el.classList.add("hcard--fresh-lookup");
    setTimeout(function () { el.classList.remove("hcard--fresh-lookup"); }, 5100);
  }

  // A job may finish without collecting. The displayed day must itself be newer than our request.
  function isNewLookupDay(day, progress) {
    if (!day || !progress || !progress.completedOwnLookup) return false;
    var observed = Date.parse(day.observedAt);
    return Number.isFinite(observed) && observed >= progress.lookupRequestedAt &&
      (day.points != null || day.cashKrw != null ||
        ["standard", "premium", "sold_out"].indexOf(day.rewardType) !== -1);
  }

  function renderStay(ctx, code, months) {
    var root = $("#" + ctx + "-cards");
    var cardEl = root && $('.hcard[data-code="' + code + '"]', root);
    var place = cardEl && $("[data-stay]", cardEl);
    if (!place) return;
    var rows = stayRows(D1SYNC.dates, months);
    place.innerHTML = stayRowsHtml(rows, nightCount(D1SYNC.checkIn, D1SYNC.checkOut), ctx, D1SYNC.adults);
    if (rows.some(function (r) { return !r.stale && isNewLookupDay(r.day, months[r.date.slice(0, 7)]); })) {
      highlightFreshHotelCard(cardEl);
    }
    Object.keys(months).forEach(function (month) { months[month].completedOwnLookup = false; });
    var cardState = state.cards[ctx] && state.cards[ctx][code];
    if (cardState) {
      cardState.standard = rows.some(function (r) { return r.day && !r.stale && r.day.rewardType === "standard"; });
      updateSummary(ctx);
    }
  }

  // While queued, poll one request state and keep the displayed cached dates.
  // Reload the full calendar once after the terminal state; the job id avoids stale browser cache.
  function calendarForSync(params, progress, isCurrent) {
    if (!progress.queued) return HotelApi.loadCalendar(params);
    var statusParams = Object.assign({}, params, { requestId: progress.requestId });
    return HotelApi.calendarStatus(statusParams).then(function (res) {
      if (!isCurrent() || res.status === "pending" || res.status === "processing") return null;
      if (res.status === "failed") {
        progress.error = true;
        progress.done = true;
        return null;
      }
      var terminalParams = Object.assign({}, params, { refreshKey: (res.item && res.item.id) || Date.now() });
      return HotelApi.loadCalendar(terminalParams).then(function (data) {
        if (isCurrent()) {
          progress.done = true;
          progress.completedOwnLookup = res.status === "done" && !!res.item &&
            res.item.id === progress.requestId && Number.isFinite(progress.lookupRequestedAt);
        }
        return data;
      });
    });
  }

  function syncStayHotel(code, run) {
    var ctx = D1SYNC.ctx;
    var stateForHotel = D1SYNC.item[code];
    if (!stateForHotel || !d1Alive(ctx, run)) return Promise.resolve();
    return Promise.all(D1SYNC.months.map(function (month) {
      var bucket = stateForHotel.months[month] || (stateForHotel.months[month] = {});
      if (bucket.done) return Promise.resolve();
      var params = { hotelCode: code, month: month, adults: D1SYNC.adults };
      return calendarForSync(params, bucket, function () { return d1Alive(ctx, run); }).then(function (data) {
        if (!d1Alive(ctx, run) || !data) return;
        bucket.days = Object.create(null);
        ((data && data.days) || []).forEach(function (day) { bucket.days[day.date] = day; });
        bucket.fresh = !!(data && data.freshness && data.freshness.fresh === true);
        if (data && data.source !== "static-backup" && data.freshness && data.freshness.collected_at) noteD1Stamp(data.freshness.collected_at);
        if (bucket.fresh) { bucket.done = true; return; }
        if (bucket.queued || bucket.done) return;
        return HotelApi.requestCalendar(params).then(function (res) {
          if (!d1Alive(ctx, run)) return;
          if (res.status === "queued" || res.status === "deduped" || res.status === "fresh_enough") {
            bucket.queued = true;
            bucket.requestId = res.item && res.item.id;
            if (res.status === "queued" && bucket.requestId) bucket.lookupRequestedAt = Date.parse(res.item.requestedAt);
            return;
          }
          bucket.error = true; bucket.done = true;
        });
      }).catch(function (err) {
        if (!d1Alive(ctx, run)) return;
        /* 방문자 한도(10분 2건 · 24시간 10건) — 실패가 아니라 잠시 쉬는 상태로 둔다. */
        if (err && err.code === "RATE_LIMITED") { stateForHotel.cooldown = true; bucket.done = true; return; }
        bucket.error = true; bucket.done = true;
      });
    })).then(function () {
      if (!d1Alive(ctx, run)) return;
      var buckets = Object.keys(stateForHotel.months).map(function (month) { return stateForHotel.months[month]; });
      stateForHotel.settled = buckets.every(function (b) { return b.done; });
      stateForHotel.applied = stateForHotel.settled && buckets.some(function (b) { return b.fresh; });
      stateForHotel.queued = buckets.some(function (b) { return b.queued && !b.done; });
      stateForHotel.failed = stateForHotel.settled && buckets.some(function (b) { return b.error; });
      renderStay(ctx, code, stateForHotel.months);
    });
  }

  /* 한 호텔 — 선택 날짜가 있으면 즉시 표시하고, 달 자체가 없거나 오래됐을 때만 웹큐에 넣는다.
     카드를 숨기는 경우는 '12시간 안에 수집된 달(days 있음)에 그 날짜 행이 없는' 때뿐이다. */
  function syncOneHotel(code, run) {
    var ctx = D1SYNC.ctx;
    var st = D1SYNC.item[code];
    if (!st || !d1Alive(ctx, run)) return Promise.resolve();
    var args = { hotelCode: code, month: D1SYNC.month, adults: D1SYNC.adults };
    return calendarForSync(args, st, function () { return d1Alive(ctx, run); }).then(function (data) {
      if (!d1Alive(ctx, run)) return;
      if (st.error) { st.failed = true; st.settled = true; }
      if (!data) return;
      if (st.done) st.settled = true;
      var days = (data && data.days) || [];
      var day = null;
      for (var i = 0; i < days.length; i += 1) {
        if (days[i].date === D1SYNC.checkIn) { day = days[i]; break; }
      }
      var fresh = Boolean(data && data.freshness && data.freshness.fresh === true);
      if (data && data.source !== "static-backup" && data.freshness && data.freshness.collected_at) noteD1Stamp(data.freshness.collected_at);
      if (day) {
        var applied = applyD1Day(ctx, code, day, !fresh);
        if (!applied) { st.settled = true; return; }   // 이 목록에 없는 카드
        if (fresh) {
          if (isNewLookupDay(day, st)) {
            var root = $("#" + ctx + "-cards");
            highlightFreshHotelCard(root && $('.hcard[data-code="' + code + '"]', root));
          }
          st.applied = true;
          st.settled = true;
          return;
        }
        st.stale = true;   // 12시간 지난 값도 보여 주고, 이 호텔-월만 웹큐에서 갱신
      } else if (fresh && days.length > 0) {
        /* 12시간 안에 수집된 달인데도 그 날짜 행이 없다 = 힐튼 달력에 아직 날짜가 안 열렸다.
           이때만 결과에서 빼고, 바로 다시 요청해도 나오지 않으므로 웹큐에는 넣지 않는다. */
        hideD1MissingDay(ctx, code);
        st.missing = true;
        st.settled = true;
        return;
      }
      /* 여기까지 왔으면 달 자체가 아직 수집 전(days 없음)이거나 12시간이 지난 상태다.
         카드는 그대로 두고(기존 30일 스냅샷 유지) 그 호텔-월만 웹큐에 등록한다. */
      markD1Waiting(ctx, code);
      if (st.queued) return;  // 같은 요청을 다시 넣지 않는다.
      return HotelApi.requestCalendar(args).then(function (res) {
        if (!d1Alive(ctx, run)) return;
        var status = res && res.status;
        if (status === "queued" || status === "deduped" || status === "fresh_enough") {
          st.queued = true;
          st.requestId = res.item && res.item.id;
          if (status === "queued" && st.requestId) st.lookupRequestedAt = Date.parse(res.item.requestedAt);
          return;
        }
        if (status === "failed_cooldown") { st.cooldown = true; return; }
        st.failed = true;
      }).catch(function (err) {
        if (!d1Alive(ctx, run)) return;
        if (err && err.code === "RATE_LIMITED") { st.cooldown = true; st.settled = true; return; }
        st.failed = true;
      });
    }).catch(function () {
      if (d1Alive(ctx, run)) st.failed = true;
    });
  }

  /* ------------------------------------------------------------ directory */

  function renderDirectory() {
    if (!state.meta) return;
    var d = state.dir;
    var q = d.q.trim().toLowerCase();
    var list = state.hotels.filter(function (h) {
      if (d.brand && h.brand !== d.brand) return false;
      if (d.region && h.region !== d.region) return false;
      if (d.standardOnly && !h.standardAvailable) return false;
      if (q) {
        var hay = [h.name, h.city, h.cityKo, h.country, h.countryKo, h.code, h.brandLabel].join(" ").toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      if (d.sort === "points-asc" || d.sort === "points-desc") {
        if (a.points == null && b.points == null) return a.name.localeCompare(b.name);
        if (a.points == null) return 1;
        if (b.points == null) return -1;
        return d.sort === "points-asc" ? a.points - b.points : b.points - a.points;
      }
      if (d.sort === "value-desc") {
        var av = a.valuePerPoint, bv = b.valuePerPoint;
        if (av == null && bv == null) return a.name.localeCompare(b.name);
        if (av == null) return 1;      // 미계산·Premium 전용·매진은 뒤로
        if (bv == null) return -1;
        if (bv !== av) return bv - av;
        if (a.points == null && b.points == null) return 0;
        if (a.points == null) return 1;
        if (b.points == null) return -1;
        return a.points - b.points;
      }
      if (d.sort === "name") return a.name.localeCompare(b.name);
      if (d.sort === "region") {
        var ri = (state.meta.regions || []).indexOf(a.region) - (state.meta.regions || []).indexOf(b.region);
        return ri !== 0 ? ri : a.city.localeCompare(b.city);
      }
      return 0;
    });

    $("#dir-count").textContent = list.length + "곳";
    var shown = list.slice(0, d.limit);
    $("#dir-grid").innerHTML = shown.length
      ? shown.map(function (h) { return card(h, "dir"); }).join("")
      : '<div class="empty"><b>조건에 맞는 호텔이 없습니다.</b>검색어나 필터를 바꿔 보세요.</div>';
    hydrateCalcs($("#dir-grid"));
    $("#dir-more-wrap").hidden = list.length <= d.limit;
  }

  function bindDirectory() {
    $$("[data-brand-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.dir.brand = btn.getAttribute("data-brand-filter");
        state.dir.limit = 24;
        $$("[data-brand-filter]").forEach(function (b) {
          b.setAttribute("aria-pressed", String(b === btn));
        });
        renderDirectory();
      });
    });
    $("#dir-region").addEventListener("change", function () {
      state.dir.region = this.value; state.dir.limit = 24; renderDirectory();
    });
    var qTimer = null;
    $("#dir-q").addEventListener("input", function () {
      var v = this.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { state.dir.q = v; state.dir.limit = 24; renderDirectory(); }, 180);
    });
    $("#dir-standard").addEventListener("click", function () {
      state.dir.standardOnly = !state.dir.standardOnly;
      this.setAttribute("aria-pressed", String(state.dir.standardOnly));
      state.dir.limit = 24;
      renderDirectory();
    });
    $("#dir-sort").value = state.dir.sort;   // 셀렉트 표시값을 실제 정렬 상태와 맞춘다
    $("#dir-sort").addEventListener("change", function () {
      state.dir.sort = this.value; renderDirectory();
    });
    $("#dir-more").addEventListener("click", function () {
      state.dir.limit += 24; renderDirectory();
    });

    /* 날짜를 고르면 디렉터리 카드의 '공식 날짜 조회'가 그 날짜의 예약 화면으로 바뀐다. */
    var ci = $("#dir-checkin");
    var co = $("#dir-checkout");
    if (ci && co) {
      var today = kstToday();
      ci.min = today;
      co.min = addDays(today, 1);
      ci.addEventListener("change", function () {
        if (this.value && this.value < today) this.value = today;   // 지난 날짜 금지
        co.min = this.value ? addDays(this.value, 1) : addDays(today, 1);
        if (this.value && (!co.value || co.value <= this.value)) co.value = addDays(this.value, 1);
        state.dir.checkIn = this.value;
        state.dir.checkOut = co.value;
        renderDirectory();
      });
      co.addEventListener("change", function () {
        if (this.value && this.value <= ci.value) this.value = ci.value ? addDays(ci.value, 1) : this.value;
        state.dir.checkIn = ci.value;
        state.dir.checkOut = this.value;
        renderDirectory();
      });
      $("#dir-adults").addEventListener("change", function () {
        state.dir.adults = this.value; renderDirectory();
      });
      $("#dir-date-clear").addEventListener("click", function () {
        ci.value = ""; co.value = "";
        state.dir.checkIn = ""; state.dir.checkOut = "";
        renderDirectory();
      });
    }
  }

  /* -------------------------------------------------------------- calc */

  function hydrateCalcs(root) {
    $$(".calc", root).forEach(function (calcEl) {
      if (calcEl.getAttribute("data-bound") === "1") return;
      calcEl.setAttribute("data-bound", "1");
      calcEl.addEventListener("input", function (e) {
        if (e.target && e.target.getAttribute("data-f")) {
          if (e.target.getAttribute("data-f") === "cur") {
            var wrap = $("[data-fxwrap]", calcEl);
            var cur = e.target.value;
            if (wrap) wrap.hidden = cur === "KRW";
            var rateInput = $('[data-f="rate"]', calcEl);
            if (rateInput && cur !== "KRW" && !rateInput.value) rateInput.value = state.fx[cur] || "";
          }
          updateCalc(calcEl);
        }
      });
      calcEl.addEventListener("change", function () { updateCalc(calcEl); });
      updateCalc(calcEl);
    });
  }

  function updateCalc(calcEl) {
    var out = $("[data-out]", calcEl);
    if (!out) return;
    var cash = parseNum($('[data-f="cash"]', calcEl).value);
    var cur = $('[data-f="cur"]', calcEl).value;
    var rate = cur === "KRW" ? 1 : parseNum($('[data-f="rate"]', calcEl) ? $('[data-f="rate"]', calcEl).value : "");
    var points = parseNum($('[data-f="points"]', calcEl).value);
    var extra = parseNum($('[data-f="extra"]', calcEl).value) || 0;
    var cardEl = calcEl.closest(".hcard");
    var code = cardEl ? cardEl.getAttribute("data-code") : "";
    var hotel = state.hotels.filter(function (h) { return h.code === code; })[0] || {};

    if (cash == null || !points || points <= 0) {
      out.innerHTML = '<p class="calc__line">현금가와 필요 포인트를 입력하면 1포인트 가치가 계산됩니다.</p>';
      return;
    }
    if (cur !== "KRW" && !rate) {
      out.innerHTML = '<p class="calc__line">환율을 입력하면 원화 가치가 계산됩니다. (1 ' + esc(cur) + " = ? 원)</p>";
      return;
    }

    var cashKrw = cash * rate;
    var net = cashKrw - extra;
    var v = net / points;
    var grade, gradeCls;
    if (v >= 7) { grade = "대박 — 포인트로 결제하는 게 확실히 유리"; gradeCls = "great"; }
    else if (v >= 5) { grade = "양호 — 포인트 결제 추천"; gradeCls = "good"; }
    else if (v >= 3.5) { grade = "보통 — 현금·포인트 취향 차이"; gradeCls = "ok"; }
    else { grade = "현금 결제가 유리"; gradeCls = "cash"; }

    var fnr;
    if (hotel.excluded) {
      fnr = "이 호텔은 숙박권 제외 유형입니다.";
    } else if (hotel.rewardType === "PREMIUM") {
      fnr = "Premium Room Rewards만 열려 있어 숙박권을 쓸 수 없습니다.";
    } else if (hotel.rewardType === "STANDARD") {
      fnr = "숙박권 1장 사용 시 약 <b>" + won(Math.max(0, net)) + "</b> 절약 (Standard · " + WEEKEND_LABEL + " 숙박 기준)";
    } else {
      fnr = "Standard Room Reward 여부를 공식 조회에서 확인하면 숙박권 절약액을 계산할 수 있습니다.";
    }

    out.innerHTML = '' +
      '<div class="calc__value">' + v.toFixed(2) + "원/P</div>" +
      '<div class="calc__grade" data-grade="' + gradeCls + '">' + esc(grade) + "</div>" +
      '<div class="calc__line">세금 포함 현금가 <b>' + won(cashKrw) + "</b>" +
        (cur !== "KRW" ? " (" + esc(cashText(cash, cur)) + " × " + rate + "원)" : "") +
        " − 추가비용 " + won(extra) + " ÷ " + num(points) + "P</div>" +
      '<div class="calc__line">' + fnr + "</div>";
  }

  function bindCalcToggles() {
    document.addEventListener("click", function (e) {
      var openBtn = e.target.closest("[data-calc]");
      if (openBtn) {
        var code = openBtn.getAttribute("data-calc");
        var block = document.getElementById("calc-" + code);
        if (block) {
          block.hidden = !block.hidden;
          if (!block.hidden) {
            var input = $('[data-f="cash"]', block);
            if (input) setTimeout(function () { input.focus(); }, 40);
          }
        }
        return;
      }
      var closeBtn = e.target.closest("[data-close]");
      if (closeBtn) {
        var b = document.getElementById("calc-" + closeBtn.getAttribute("data-close"));
        if (b) b.hidden = true;
      }
    });
  }

  /* ---------------------------------------------------------------- tabs */

  var hotelsPromise;
  var hotelTabs = ["points", "weekend", "directory", "today", "guide"];

  /* 포인트 조회 ↔ 주말숙박권: 고른 도시와 인원을 그대로 가져간다. 날짜는 요일 조건이 달라 각자 유지한다. */
  function carrySelection(from, to) {
    var prefix = { points: "p", weekend: "w" };
    if (!prefix[from] || !prefix[to] || !state.cities.length) return;
    pickCity(to, $("#" + prefix[from] + "-city").value);
    $("#" + prefix[to] + "-adults").value = $("#" + prefix[from] + "-adults").value;
  }

  /* 목록에 있는 도시면 권역·도시 칸을 함께 맞춘다. */
  function pickCity(tab, city) {
    var p = tab === "weekend" ? "w" : "p";
    var hit = state.cities.filter(function (c) { return c.city === city && (p === "p" || c.standard); })[0];
    if (!hit) return false;
    var region = $("#" + p + "-region");
    if (region.value && region.value !== hit.region) region.value = hit.region;
    fillCities($("#" + p + "-city"), region.value, city, p === "w");
    return true;
  }

  /* 조회한 조건을 주소에 남긴다 — 새로고침·뒤로가기·링크 공유 때 다시 고르지 않게. */
  function saveSelection(tab, f) {
    var q = new URLSearchParams({ city: f.city, in: tab === "weekend" ? f.date : f.checkIn, out: f.checkOut, adults: f.adults });
    try { history.replaceState(null, "", "?" + q + "#" + tab); } catch (err) { /* noop */ }
  }

  /* 주소의 조건을 칸에만 채운다. 조회 요청은 [조회]를 눌렀을 때만 보낸다. */
  function restoreSelection() {
    var q = new URLSearchParams(location.search);
    var tab = state.tab === "weekend" ? "weekend" : "points";
    if (!q.get("city") || !pickCity(tab, q.get("city"))) return;
    var checkIn = q.get("in") || "", checkOut = q.get("out") || "";
    var valid = /^\d{4}-\d{2}-\d{2}$/.test(checkIn) && /^\d{4}-\d{2}-\d{2}$/.test(checkOut) &&
      checkIn >= kstToday() && checkOut > checkIn;
    var adults = /^[1-4]$/.test(q.get("adults") || "") ? q.get("adults") : "2";
    $(tab === "weekend" ? "#w-adults" : "#p-adults").value = adults;
    if (!valid) return;
    if (tab === "points") {
      $("#p-checkin").value = checkIn;
      $("#p-checkout").min = addDays(checkIn, 1);
      $("#p-checkout").value = checkOut;
    } else if (isWeekend(checkIn)) {
      setWeekendDate(checkIn);
      if (checkOut <= maxCheckout(checkIn)) state.weekend.checkOut = checkOut;
      showWeekendMonthOf(checkIn);
      syncWeekendInputs();
      renderWeekendCalendar();
    }
  }

  function setTab(tab, push) {
    if (hotelTabs.indexOf(tab) === -1) tab = "points";
    if (tab !== state.tab) carrySelection(state.tab, tab);
    /* 다른 탭으로 옮기면 D1·웹큐 폴링을 정리한다(새 검색이 다시 켠다). */
    if (D1SYNC.ctx && D1SYNC.ctx !== tab) stopD1Sync();
    state.tab = tab;
    $$(".hotel-tab").forEach(function (b) {
      var on = b.getAttribute("data-tab") === tab;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    $("#panel-points").hidden = tab !== "points";
    $("#panel-weekend").hidden = tab !== "weekend";
    $("#panel-directory").hidden = tab !== "directory";
    $("#panel-today").hidden = tab !== "today";
    $("#panel-guide").hidden = tab !== "guide";
    if (push !== false && location.hash !== "#" + tab) {
      try { history.replaceState(null, "", "#" + tab); } catch (err) { /* noop */ }
    }
    if (tab === "directory") renderDirectory();
    if (tab === "today") HotelToday.show(hotelsPromise);
  }

  function syncTabFromHash() {
    var hash = location.hash.slice(1);
    if (hash === "hotel-today-results") {
      setTab("today", false);
      var results = document.getElementById(hash);
      if (results) results.scrollIntoView({ block: "start" });
    } else if (!hash || hotelTabs.indexOf(hash) !== -1) {
      setTab(hash || "points", false);
    }
  }

  function bindTabs() {
    $$(".hotel-tab").forEach(function (btn) {
      btn.addEventListener("click", function () { setTab(btn.getAttribute("data-tab")); });
      btn.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        var tabs = $$(".hotel-tab");
        var i = tabs.indexOf(btn) + (e.key === "ArrowRight" ? 1 : -1);
        var next = tabs[(i + tabs.length) % tabs.length];
        next.focus();
        setTab(next.getAttribute("data-tab"));
      });
    });
  }

  /* ------------------------------------------------ 월별 달력 (D1 · 웹큐) */

  /* 저장값을 먼저 읽고, 명시적 새로 조회만 큐에 등록한다. */
  var HCAL_MONTHS = 24;          // 월별 달력 조회 범위 — 이번 달부터 24개월(API 상한과 같다)
  var CAL_POLL_MS = 8000;
  var CAL_POLL_MAX = 24;
  var CAL = { code: "", name: "", month: "", adults: 2, timer: null, tries: 0, token: 0, selected: "", opener: null, records: {} };

  function rewardLabel(type) {
    if (type === "standard") return "Standard";
    if (type === "premium") return "Premium";
    if (type === "sold_out") return "매진";
    return "정보 없음";
  }

  function calMonthOptions(select, keep) {
    var t = parts(kstToday());
    var html = "";
    for (var i = 0; i < HCAL_MONTHS; i++) {
      var m = t.m + i, y = t.y;
      while (m > 12) { m -= 12; y += 1; }
      var value = y + "-" + HotelApi.pad(m);
      html += '<option value="' + value + '">' + y + "년 " + m + "월" +
        (i === 0 ? " (이번 달)" : "") + "</option>";
    }
    select.innerHTML = html;
    var keepMonth = String(keep || "").slice(0, 7);
    var thisMonth = t.y + "-" + HotelApi.pad(t.m);
    /* 지난 달이 들어오면 이번 달로 맞춘다(과거 월은 조회·요청하지 않는다). */
    select.value = (keepMonth && keepMonth >= thisMonth && keepMonth <= value) ? keepMonth : thisMonth;
  }

  function calStatus(text, kind) {
    var el = $("#hcal-status");
    if (!el) return;
    el.className = "hcal__status" + (kind ? " is-" + kind : "");
    el.innerHTML = text;
  }

  function calStopPolling() {
    if (CAL.timer) { clearTimeout(CAL.timer); CAL.timer = null; }
  }

  function calFreshLabel(fresh) {
    var clock = fresh && kstStamp(fresh.collected_at);
    return clock ? "최근 확인 " + clock + " KST" : "저장된 달력입니다.";
  }

  function calContext() {
    return { hotelCode: CAL.code, month: CAL.month, adults: CAL.adults, token: CAL.token };
  }

  function calIsCurrent(ctx) {
    return CAL.code === ctx.hotelCode && CAL.month === ctx.month &&
      CAL.adults === ctx.adults && CAL.token === ctx.token;
  }

  function calRefreshButton(enabled) {
    var btn = $("[data-hcal-refresh]");
    if (btn) btn.disabled = !enabled;
  }

  function openCalendar(code, context, opener) {
    var hotel = state.hotels.filter(function (h) { return h.code === code; })[0];
    var layer = $("#hcal-layer");
    if (!hotel || !layer) return;
    calStopPolling();
    var searched = context === "points" || context === "weekend";
    var start = searched ? selectedRange(context)[0] : "";
    CAL.code = code;
    CAL.name = hotel.name;
    var todayCard = context === "today" && opener;
    CAL.adults = Number(todayCard ? opener.dataset.calAdults : searched && state[context].adults) || 2;
    CAL.tries = 0;
    CAL.selected = start || "";
    CAL.opener = opener || null;
    var month = todayCard ? opener.dataset.calMonth : (start || kstToday()).slice(0, 7);

    layer.hidden = false;
    document.body.style.overflow = "hidden";
    layer.innerHTML = '' +
      '<div class="hcal" role="dialog" aria-modal="true" aria-labelledby="hcal-title">' +
        '<div class="hcal__head">' +
          '<div>' +
            '<span class="hcard__brand" data-brand="' + esc(hotel.brand) + '">' + esc(hotel.brandLabel) + "</span>" +
            '<h2 class="hcal__title" id="hcal-title">' + esc(hotel.name) + " 월별 달력</h2>" +
            '<p class="hcal__loc">' + esc((hotel.cityKo || hotel.city) + " · " + (hotel.countryKo || hotel.country)) +
              " · 성인 " + CAL.adults + "명 · 1박 기준</p>" +
          "</div>" +
          '<button type="button" class="btn btn--ghost btn--sm" data-hcal-close>닫기</button>' +
        "</div>" +
        '<div class="hcal__bar">' +
          '<label class="hcal__pick" for="hcal-month">조회 월</label>' +
          '<select class="select" id="hcal-month"></select>' +
          '<button type="button" class="btn btn--ghost btn--sm hcal__refresh" data-hcal-refresh disabled>이 달 새로 조회</button>' +
        "</div>" +
        '<div class="hcal__status" id="hcal-status" aria-live="polite"></div>' +
        '<div class="hcal__detail" id="hcal-detail" aria-live="polite" hidden></div>' +
        '<div class="hcal__grid" id="hcal-grid"></div>' +
        '<p class="hcal__hint">1박 기준이며, 현금가는 세금·수수료를 포함한 원화입니다. 실제 예약과 숙박권 사용 여부는 힐튼에서 확인하세요.</p>' +
      "</div>";

    var select = $("#hcal-month");
    calMonthOptions(select, month);
    CAL.month = select.value;
    select.addEventListener("change", function () {
      CAL.month = this.value;
      CAL.tries = 0;
      CAL.selected = "";
      loadCalendarMonth();
    });
    loadCalendarMonth();
    var close = $("[data-hcal-close]", layer);
    if (close) close.focus();
  }

  function closeCalendar() {
    calStopPolling();
    var layer = $("#hcal-layer");
    if (!layer) return;
    layer.hidden = true;
    layer.innerHTML = "";
    document.body.style.overflow = "";
    CAL.code = "";
    CAL.month = "";
    CAL.token += 1;
    CAL.records = {};
    if (CAL.opener && CAL.opener.isConnected) CAL.opener.focus();
    CAL.opener = null;
  }

  function loadCalendarMonth(refreshKey) {
    calStopPolling();
    CAL.token += 1;
    CAL.records = {};
    var ctx = calContext();
    if (Number.isSafeInteger(refreshKey)) ctx.refreshKey = refreshKey;
    calRefreshButton(false);
    calStatus("저장된 달력을 불러오는 중…");
    $("#hcal-grid").innerHTML = "";
    $("#hcal-detail").hidden = true;
    HotelApi.loadCalendar(ctx).then(function (data) {
      if (!calIsCurrent(ctx)) return;
      renderCalendar(data);
      var freshness = data.freshness;
      if (data.source !== "static-backup" && freshness && freshness.collected_at) noteD1Stamp(freshness.collected_at);
      var hasRows = !!(data.days && data.days.length);
      if (data.source === "static-backup") {
        calStatus((hasRows ? "마지막 조회 결과입니다. " + calFreshLabel(freshness) : "저장된 날짜가 없어요.") + " · 신규 조회는 일시 지연 중입니다.", "warn");
        calRefreshButton(false);
        return;
      }
      if (freshness && freshness.fresh === true) {
        calStatus(hasRows ? calFreshLabel(freshness) : "최근 확인한 달력에 표시할 객실이 없어요.", hasRows ? "ok" : "warn");
        return;
      }
      calStatus(hasRows ? "이전 조회 결과예요. 최신 정보가 필요하면 이 달을 새로 조회하세요."
        : "저장된 결과가 없어요. 필요하면 이 달을 새로 조회하세요.", "warn");
      HotelApi.calendarStatus(ctx).then(function (status) {
        if (!calIsCurrent(ctx)) return;
        if (status.status === "pending" || status.status === "processing") {
          ctx.requestId = status.item && status.item.id;
          calQueued();
          pollCalendar(ctx);
        } else {
          calRefreshButton(true);
        }
      }).catch(function () { if (calIsCurrent(ctx)) calRefreshButton(true); });
    }).catch(function () {
      if (!calIsCurrent(ctx)) return;
      calStatus(HotelApi.pausedUntil() ? "저장된 백업 달력이 없어요. 신규 조회는 일시 지연 중입니다." : "저장된 달력을 불러오지 못했어요. 월을 다시 선택해 주세요.", "err");
    });
  }

  function queueCalendar(ctx) {
    calRefreshButton(false);
    CAL.tries = 0;
    calStatus("선택한 달의 조회를 요청하고 있어요…");
    HotelApi.requestCalendar(ctx).then(function (res) {
      if (!calIsCurrent(ctx)) return;
      if (res.status === "fresh_enough") { loadCalendarMonth(); return; }
      if (res.status === "queued" || res.status === "deduped") {
        ctx.requestId = res.item && res.item.id;
        calQueued();
        pollCalendar(ctx);
        return;
      }
      if (res.status === "failed_cooldown") {
        var minutes = Math.max(1, Math.ceil((res.retry_after_seconds || 0) / 60));
        calStatus("최근 조회에 실패했어요. 약 " + minutes + "분 뒤 다시 시도해 주세요.", "warn");
      } else {
        calStatus("조회 요청을 등록하지 못했어요.", "err");
      }
      calRefreshButton(true);
    }).catch(function (err) {
      if (!calIsCurrent(ctx)) return;
      if (err && err.code === "RATE_LIMITED") {
        /* 방문자 한도 — 남은 시간을 분 단위로 안내한다(화면은 오늘 조회 결과 기준). */
        var wait = Math.max(1, Math.ceil((err.retryAfterSeconds || 600) / 60));
        calStatus("조회 요청 한도(10분 2건 · 하루 10건)를 넘었어요. 약 " + wait + "분 뒤 다시 시도해 주세요.", "warn");
        calRefreshButton(true);
        return;
      }
      calStatus("조회 요청을 등록하지 못했어요.", "err");
      calRefreshButton(true);
    });
  }

  function calQueued() {
    calStatus("조회 요청했습니다. 완료 시 자동 반영됩니다.", "queued");
  }

  function pollCalendar(ctx) {
    CAL.tries += 1;
    if (CAL.tries > CAL_POLL_MAX) {
      calStatus("조회가 아직 진행 중이에요. 잠시 뒤 다시 열어 확인해 주세요.", "warn");
      return;
    }
    calStopPolling();
    CAL.timer = setTimeout(function () {
      if (!calIsCurrent(ctx)) return;
      HotelApi.calendarStatus(ctx).then(function (status) {
        if (!calIsCurrent(ctx)) return;
        if (status.status === "done" || status.status === "none") {
          loadCalendarMonth(status.item && status.item.id);
        } else if (status.status === "failed") {
          calStatus("조회에 실패했어요. 잠시 뒤 다시 시도해 주세요.", "err");
          calRefreshButton(true);
        } else {
          pollCalendar(ctx);
        }
      }).catch(function () { if (calIsCurrent(ctx)) { if (HotelApi.pausedUntil()) { calStatus("신규 조회 일시 지연 중입니다. 기존 조회 결과를 유지합니다.", "warn"); calRefreshButton(false); } else pollCalendar(ctx); } });
    }, CAL_POLL_MS);
  }

  function compactPoints(points) {
    if (points == null) return "—";
    if (points < 10000) return num(points);
    return String(Math.round(points / 1000) / 10) + "만";
  }

  function calendarRoomLabel(type) {
    return ({ standard: "스탠다드 객실", premium: "프리미엄만", sold_out: "매진" })[type] || "객실 미확인";
  }

  function showCalendarDay(date) {
    var detail = $("#hcal-detail");
    if (!detail) return;
    $$("#hcal-grid [data-hcal-day]").forEach(function (cell) {
      cell.setAttribute("aria-pressed", String(cell.getAttribute("data-hcal-day") === date));
    });
    CAL.selected = date;
    var row = CAL.records[date];
    var parts = row ? [calendarRoomLabel(row.rewardType)] : ["저장된 정보 없음"];
    if (row && row.points != null) parts.push(num(row.points) + "P");
    if (row && row.rewardType !== "sold_out") parts.push(row.cashKrw == null ? "현금가 미표시" : "현금가 " + won(row.cashKrw));
    detail.innerHTML = '<strong>' + esc(dateLabel(date)) + '</strong><span>' + esc(parts.join(" · ")) + '</span>';
    detail.hidden = false;
  }

  function renderCalendar(data) {
    var grid = $("#hcal-grid");
    if (!grid) return;
    var month = data.month || CAL.month;
    var p = parts(month + "-01");
    var firstWeekday = new Date(Date.UTC(p.y, p.m - 1, 1)).getUTCDay();
    var total = new Date(Date.UTC(p.y, p.m, 0)).getUTCDate();
    var today = kstToday();
    var byDate = CAL.records = Object.create(null);
    (data.days || []).forEach(function (day) { byDate[day.date] = day; });

    var cells = "";
    for (var blank = 0; blank < firstWeekday; blank += 1) cells += '<div class="hcal__cell is-blank"></div>';
    for (var d = 1; d <= total; d += 1) {
      var iso = month + "-" + HotelApi.pad(d);
      var record = byDate[iso];
      var weekdayIndex = new Date(Date.UTC(p.y, p.m - 1, d)).getUTCDay();
      var cls = "hcal__cell" +
        ((weekdayIndex === 5 || weekdayIndex === 6 || weekdayIndex === 0) ? " is-weekend" : "") +
        (iso === today ? " is-today" : "") +
        (iso < today ? " is-past" : "");
      var body;
      if (!record) {
        body = '<span class="hcal__none">' + (iso < today ? "" : "—") + "</span>";
      } else {
        var compactLabel = ({ standard: "스탠다드", premium: "프리미엄", sold_out: "매진" })[record.rewardType] || "미확인";
        body = '<span class="hcal__mobile-points" aria-hidden="true">' + esc(compactPoints(record.points)) + '</span>' +
          '<span class="hcal__mobile-label" aria-hidden="true">' + esc(compactLabel) + '</span>' +
          '<span class="hcal__points">' + (record.points != null ? num(record.points) + "<small>P</small>" : "—") + "</span>" +
          '<span class="hcal__cash">' + (record.cashKrw != null ? won(record.cashKrw) : "현금 미표시") + "</span>" +
          (record.valuePerPoint != null ? '<span class="hcal__vpp">' + record.valuePerPoint.toFixed(2) + "원/P</span>" : "") +
          '<span class="hcal__reward hcal__reward--' + esc(record.rewardType) + '">' + esc(calendarRoomLabel(record.rewardType)) + "</span>";
      }
      var tag = iso < today ? "div" : "button";
      var label = dateLabel(iso) + " · " + (record ? calendarRoomLabel(record.rewardType) : "저장 정보 없음");
      if (record && record.points != null) label += " · " + num(record.points) + " 포인트";
      var attrs = tag === "button" ? ' type="button" data-hcal-day="' + iso + '" aria-pressed="false" aria-label="' + esc(label) + '"' : "";
      cells += '<' + tag + attrs + ' class="' + cls + '" data-reward="' + esc(record ? record.rewardType : "none") + '">' +
        '<span class="hcal__day">' + d + "</span>" + body + "</" + tag + ">";
    }

    var counts = data.counts || {};
    var summary = '<p class="hcal__sum">' +
      "<span>스탠다드 <b>" + (counts.standard || 0) + "</b>일</span><span>프리미엄 <b>" + (counts.premium || 0) + "</b>일</span>" +
      "<span>매진 <b>" + (counts.soldOut || 0) + "</b>일</span>" +
      (counts.minPoints ? "<span>최저 <b>" + num(counts.minPoints) + "P</b></span>" : "") +
      (counts.withCash ? "<span>현금가 <b>" + (counts.withCash || 0) + "</b>일</span>" : "") +
      "</p>";

    grid.innerHTML = summary +
      '<p class="hcal__mobile-tip">포인트는 만 단위로 간략히 표시해요. 날짜를 누르면 정확한 금액을 볼 수 있어요.</p>' +
      '<div class="hcal__days">' +
        ["일", "월", "화", "수", "목", "금", "토"].map(function (name) {
          return '<div class="hcal__dow">' + name + "</div>";
        }).join("") +
        cells +
      "</div>";
    if (CAL.selected && CAL.selected.slice(0, 7) === month) showCalendarDay(CAL.selected);
  }

  function bindHotelCalendar() {
    document.addEventListener("click", function (event) {
      var opener = event.target.closest("[data-cal]");
      if (opener) {
        openCalendar(opener.getAttribute("data-cal"), opener.getAttribute("data-cal-context"), opener);
        return;
      }
      var refresh = event.target.closest("[data-hcal-refresh]");
      if (refresh && !refresh.disabled && CAL.code) {
        queueCalendar(calContext());
        return;
      }
      var day = event.target.closest("[data-hcal-day]");
      if (day && CAL.code) {
        showCalendarDay(day.getAttribute("data-hcal-day"));
        return;
      }
      if (event.target.closest("[data-hcal-close]")) {
        closeCalendar();
        return;
      }
      var layer = $("#hcal-layer");
      if (layer && !layer.hidden && event.target === layer) closeCalendar();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      var layer = $("#hcal-layer");
      if (layer && !layer.hidden) closeCalendar();
    });
  }

  /* ---------------------------------------------------------------- init */

  function setDefaults() {
    var today = kstToday();
    var checkIn = addDays(today, 14);
    $("#p-checkin").value = checkIn;
    $("#p-checkin").min = today;
    $("#p-checkout").value = addDays(checkIn, 1);
    $("#p-checkout").min = addDays(today, 1);
    $("#p-checkin").addEventListener("change", function () {
      $("#p-checkout").min = addDays(this.value || today, 1);
      if (!$("#p-checkout").value || $("#p-checkout").value <= this.value) {
        $("#p-checkout").value = addDays(this.value || today, 1);
      }
    });

    var wd = nextWeekend(today);
    if (weekday(wd) === 0) wd = addDays(wd, 5);   // 일요일이면 다음 금요일로
    if (wd < today) wd = nextWeekend(today);
    setWeekendDate(wd);
    showWeekendMonthOf(wd);
    syncWeekendInputs();
    renderWeekendCalendar();
  }

  /* 금·토·일만 고를 수 있는 달력. 한 번에 1개월만 보여 주고 ‹ › 로 넘긴다.
     범위는 이번 달부터 12개월. 주말숙박권은 금·토·일 밤 숙박이므로
     체크아웃은 최대 월요일까지 — 금→월(3박)·토→월(2박)·일→월(1박). */
  var CAL_MONTHS = 12;

  function maxCheckout(iso) {
    var w = weekday(iso);
    if (w === 5) return addDays(iso, 3);   // 금 → 월요일 체크아웃(최대 3박)
    if (w === 6) return addDays(iso, 2);   // 토 → 월요일 체크아웃(최대 2박)
    return addDays(iso, 1);                // 일 → 월요일 체크아웃(1박)
  }

  /* 이번 달을 0으로 한 달 오프셋 — 달력이 보여 줄 수 있는 범위(0~11)로 자른다. */
  function monthOffset(iso) {
    if (!iso) return 0;
    var t = parts(kstToday()), p = parts(iso);
    var i = (p.y - t.y) * 12 + (p.m - t.m);
    return Math.min(Math.max(i, 0), CAL_MONTHS - 1);
  }

  /* 오프셋에 해당하는 연·월 */
  function calMonthOf(index) {
    var p = parts(kstToday());
    var m = p.m + index, y = p.y;
    while (m > 12) { m -= 12; y += 1; }
    while (m < 1) { m += 12; y -= 1; }
    return { y: y, m: m };
  }

  function setWeekendDate(iso) {
    if (!iso || !isWeekend(iso)) return;
    state.weekend.date = iso;
    state.weekend.checkOut = addDays(iso, 1);
  }

  function syncWeekendInputs() {
    var d = $("#w-date");
    var c = $("#w-checkout");
    if (d) d.value = state.weekend.date || "";
    if (c) c.value = state.weekend.checkOut || "";
  }

  function updateWeekendPicked() {
    var el = $("#w-picked");
    if (!el) return;
    var f = state.weekend;
    if (!f.date) { el.textContent = "날짜를 선택하세요"; return; }
    el.textContent = dateLabel(f.date) + " → " + dateLabel(f.checkOut) + " · " + nightCount(f.date, f.checkOut) + "박";
  }

  function renderWeekendCalendar() {
    var box = $("#w-cal-months");
    if (!box) return;
    var today = kstToday();
    var idx = state.weekend.monthIndex || 0;
    if (idx < 0) idx = 0;
    if (idx > CAL_MONTHS - 1) idx = CAL_MONTHS - 1;
    state.weekend.monthIndex = idx;
    var ym = calMonthOf(idx);
    box.innerHTML = weekendMonth(ym.y, ym.m, today);

    var label = $("#w-month-label");
    if (label) label.textContent = ym.y + "년 " + ym.m + "월";

    /* 첫 달에서는 ‹, 마지막 달에서는 › 비활성 */
    var prev = $("#w-prev"), next = $("#w-next");
    if (prev) {
      prev.disabled = idx === 0;
      prev.setAttribute("aria-disabled", String(idx === 0));
    }
    if (next) {
      next.disabled = idx >= CAL_MONTHS - 1;
      next.setAttribute("aria-disabled", String(idx >= CAL_MONTHS - 1));
    }
    var note = $("#w-range-note");
    if (note) {
      var firstM = calMonthOf(0), lastM = calMonthOf(CAL_MONTHS - 1);
      note.textContent = firstM.y + "년 " + firstM.m + "월 ~ " + lastM.y + "년 " + lastM.m + "월";
    }
    updateWeekendPicked();
  }

  function goWeekendMonth(delta) {
    var i = (state.weekend.monthIndex || 0) + delta;
    if (i < 0 || i > CAL_MONTHS - 1) return;
    state.weekend.monthIndex = i;
    renderWeekendCalendar();
  }

  /* 고른 날짜가 있는 달로 달력을 맞춘다 (초기값·도시 변경 시). */
  function showWeekendMonthOf(iso) {
    if (!iso) return;
    state.weekend.monthIndex = monthOffset(iso);
  }

  function weekendMonth(y, m, today) {
    var first = isoOf(Date.UTC(y, m - 1, 1));
    var pad = weekday(first);                       // 0=일 … 6=토
    var days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    var f = state.weekend;
    var cells = "";
    for (var i = 0; i < pad; i++) cells += '<span class="wcal__cell is-blank"></span>';
    for (var d = 1; d <= days; d++) {
      var iso = isoOf(Date.UTC(y, m - 1, d));
      var w = weekday(iso);
      /* 금·토·일은 체크인 후보, 그 밖에 고른 체크인의 범위 안에 드는 월요일은 체크아웃 후보. */
      var isCheckinOk = (w === 5 || w === 6 || w === 0) && iso >= today;
      var isCheckoutMon = Boolean(f.date && w === 1 && iso > f.date && iso <= maxCheckout(f.date));
      var ok = isCheckinOk || isCheckoutMon;
      var cls = "wcal__cell" +
        (isCheckinOk ? " is-weekend" : "") +
        (isCheckoutMon ? " is-checkout-opt" : "") +
        (iso === f.date ? " is-on" : "") +
        (iso === f.checkOut ? " is-out" : "") +
        (f.date && iso > f.date && iso < (f.checkOut || "") ? " is-range" : "");
      cells += ok
        ? '<button type="button" class="' + cls + '" data-wday="' + iso + '" aria-label="' +
            m + "월 " + d + "일(" + WEEKDAY_KO[w] + (isCheckoutMon && !isCheckinOk ? " · 체크아웃" : "") + ')">' + d + "</button>"
        : '<span class="' + cls + '">' + d + "</span>";
    }
    return '<div class="wcal__month">' +
      '<div class="wcal__grid">' +
        ["일", "월", "화", "수", "목", "금", "토"].map(function (n) {
          return '<span class="wcal__dow">' + n + "</span>";
        }).join("") +
        cells +
      "</div></div>";
  }

  function bindWeekendCalendar() {
    var box = $("#w-cal-months");
    if (!box) return;
    var prev = $("#w-prev"), next = $("#w-next");
    if (prev) prev.addEventListener("click", function () { goWeekendMonth(-1); });
    if (next) next.addEventListener("click", function () { goWeekendMonth(1); });
    box.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-wday]");
      if (!btn) return;
      var iso = btn.getAttribute("data-wday");
      var f = state.weekend;
      // 이미 체크인을 고른 뒤 그 범위 안의 날짜를 누르면 체크아웃 변경
      if (f.date && iso > f.date && iso <= maxCheckout(f.date)) {
        f.checkOut = iso;
      } else {
        setWeekendDate(iso);
      }
      syncWeekendInputs();
      renderWeekendCalendar();
      var err = $("#weekend-error");
      if (err) err.hidden = true;
    });
  }

  function bindForms() {
    $("#form-points").addEventListener("submit", runPointsQuery);
    $("#form-weekend").addEventListener("submit", runWeekendQuery);

    $("#p-region").addEventListener("change", function () {
      fillCities($("#p-city"), this.value, "", false);
      $("#p-city").value = $("#p-city").options.length > 1 ? $("#p-city").options[1].value : "";
    });
    $("#w-region").addEventListener("change", function () {
      fillCities($("#w-city"), this.value, "", true);
      $("#w-city").value = $("#w-city").options.length > 1 ? $("#w-city").options[1].value : "";
    });
    $("#w-city").addEventListener("change", function () {
      // 도시를 바꾸면 가장 가까운 금요일로 다시 맞춘다
      var d = kstToday();
      for (var i = 0; i < 8; i++) {
        if (weekday(d) === 5) break;
        d = addDays(d, 1);
      }
      setWeekendDate(d);
      showWeekendMonthOf(d);
      syncWeekendInputs();
      renderWeekendCalendar();
    });
  }

  function renderHeroStats() {
    var c = state.meta.counts || {};
    var el = $("#hero-stats");
    if (!el) return;
    var stamp = state.asOf || obsStamp(state.meta);
    el.innerHTML = '' +
      '<li><b>' + num(state.meta.masterCount || 119) + "</b>곳 하이엔드</li>" +
      '<li><b>' + num((c.standard || 0) + (c.premium || 0) + (c.other || 0)) + "</b>곳 포인트 확인</li>" +
      '<li><b>' + num(c.standard || 0) + "</b>곳 숙박권 가능</li>" +
      '<li><b data-asof>' + esc(stamp) + "</b> 기준</li>";
  }

  /* 관측 창(30일) 표기 — '향후 30일'이 어느 날짜까지인지 화면에 명시한다. */
  function fillObsWindow() {
    var o = state.obs || { start: "", end: "" };
    if (!o.start) return;
    var range = o.start.replace(/-/g, ".") + "~" + o.end.replace(/-/g, ".");
    $$("[data-obs-window]").forEach(function (el) { el.textContent = "향후 30일(" + range + ")"; });
    $$("[data-obs-range]").forEach(function (el) { el.textContent = range; });
    $$("[data-obs-end]").forEach(function (el) { el.textContent = shortDate(o.end); });
    $$("[data-obs-start]").forEach(function (el) { el.textContent = shortDate(o.start); });
    $$("[data-observed-date]").forEach(function (el) { el.textContent = o.start; });
    var stamp = state.asOf || obsStamp(state.meta);
    $$("[data-observed-at]").forEach(function (el) { el.textContent = stamp || o.start; });
  }

  function init() {
    setDefaults();
    bindTabs();
    bindForms();
    bindDirectory();
    bindWeekendCalendar();
    bindCalcToggles();
    bindHotelCalendar();

    hotelsPromise = HotelApi.loadHotels();
    syncTabFromHash();
    window.addEventListener("hashchange", syncTabFromHash);

    hotelsPromise.then(function (data) {
      state.meta = data.meta || {};
      state.meta.counts = state.meta.counts || {};
      state.meta.regions = state.meta.regions || [];
      state.fx = Object.assign({ KRW: 1 }, (state.meta.fx && state.meta.fx.rates) || {});
      state.hotels = (data.hotels || []).filter(function (h) { return h.status === "open"; });
      state.cities = data.cities || [];
      if (window.HotelSummary) window.HotelSummary.update(data);

      state.asOf = asOfStamp(obsStamp(state.meta));
      state.asOfLive = false;
      renderHeroStats();
      state.obs = obsWindow(state.meta);
      fillObsWindow();
      fillRegions($("#p-region"), "한국");
      fillRegions($("#w-region"), "한국");
      fillRegions($("#dir-region"), "");
      fillCities($("#p-city"), "한국", "Seoul", false);
      fillCities($("#w-city"), "한국", "Seoul", true);
      if (!$("#p-city").value && $("#p-city").options.length > 1) $("#p-city").selectedIndex = 1;
      if (!$("#w-city").value && $("#w-city").options.length > 1) $("#w-city").selectedIndex = 1;
      restoreSelection();
      if (state.tab === "directory") renderDirectory();
      $("#data-status").textContent = (state.asOf || obsStamp(state.meta) || "") + " 기준";

      /* 상단 기준 시각은 웹큐가 D1 에 적재한 최신 시각까지 올라간다(/api/hotel/latest, 1행).
         탭으로 돌아올 때도 한 번 더 확인해 오래된 시각에 머무르지 않게 한다. */
      refreshLiveAsOf();
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState !== "visible") return;
        if (Date.now() - state.latestAt < 60000) return;
        refreshLiveAsOf();
      });

      /* 처음 들어오면 검색 폼만 보여 준다 — 결과 카드·요약·D1 동기화는 [조회]를 눌렀을 때만. */
    }).catch(function (err) {
      $("#data-status").textContent = "데이터를 불러오지 못했습니다";
      var box = $("#load-error");
      if (box) {
        box.hidden = false;
        box.textContent = "호텔 데이터를 불러오지 못했습니다. 잠시 후 새로고침해 주세요. (" +
          String(err && err.message || err) + ")";
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
