/* ==========================================================================
   힐튼포숙지도 — 데이터 접근 계층 (D1 실시간 API 대비)
   --------------------------------------------------------------------------
   지금은 mode: "static" 으로 /hotel/data/hotels.json 스냅샷(2026-11-27 관측)을
   쓴다. Cloudflare D1 + Pages Function(/api/hotel/rates)이 준비되면
   HOTEL_API_CONFIG.mode = "live" 한 줄만 바꾸면 날짜·도시별 실시간 레코드를
   같은 화면 코드로 그린다.

   [GET /api/hotel/rates] 요청 (live)
     ?city=Seoul&checkIn=2026-12-18&checkOut=2026-12-19&adults=2&weekendOnly=1
     &hotelCode=SELCICI            (도시 대신 특정 호텔만 조회할 때)
   응답 (live)
     { "ok": true,
       "source": "d1", "observedAt": "2026-12-01T09:00:00Z",
       "records": [{
         "hotelCode": "SELCICI", "city": "Seoul",
         "checkIn": "2026-12-18", "checkOut": "2026-12-19",
         "adults": 2, "rooms": 1,
         "status": "AVAILABLE",            // AVAILABLE | SOLD_OUT | NOT_QUERIED | STALE | FAILED
         "currency": "KRW", "cash": 638000, "extra": 0,
         "points": 80000, "rewardType": "STANDARD", // STANDARD | PREMIUM
         "roomCode": "KING1", "taxIncluded": true, "conditionsMatched": true,
         "source": "MANUAL", "observedAt": "2026-12-01T09:00:00Z"
       }] }
   실패 (live) 503 { "ok": false, "error": "database_unavailable" }
   ========================================================================== */
(function () {
  "use strict";

  var HOTEL_API_CONFIG = {
    mode: "static",                        // "static" | "live"
    hotelsUrl: "/hotel/data/hotels.json",
    ratesEndpoint: "/api/hotel/rates",
    calendarEndpoint: "/api/hotel/calendar",           // 월별 달력(D1 · 12시간 신선도)
    latestEndpoint: "/api/hotel/latest",               // D1 최신 적재 시각(상단 기준 시각)
    calendarRequestEndpoint: "/api/hotel/refresh-request", // 월별 달력 웹큐 등록·상태
    timeoutMs: 8000,
    calendarTimeoutMs: 15000,
    staleHours: 12                         // 관측 후 12시간 초과 → STALE
  };

  var STATUS = {
    AVAILABLE: "AVAILABLE",
    SOLD_OUT: "SOLD_OUT",
    NOT_QUERIED: "NOT_QUERIED",
    STALE: "STALE",
    FAILED: "FAILED"
  };

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  /* 방문자 레이트 리밋(2026-12-15) — 429 를 받은 화면은 남은 시간 동안 자동 재요청을 멈춘다.
     저장 키는 /air/ 의 air-refresh-rate-limited-until 과 짝을 이루는 hotel-refresh-rate-limited-until. */
  var RATE_LIMIT_KEY = "hotel-refresh-rate-limited-until";
  var RATE_LIMIT_DEFAULT_MS = 10 * 60 * 1000;

  function rateLimitedUntil() {
    try {
      var until = Number(window.localStorage.getItem(RATE_LIMIT_KEY)) || 0;
      return until > Date.now() ? until : 0;
    } catch (err) { return 0; }
  }

  function rememberRateLimit(value) {
    var seconds = Number(value && value.retry_after_seconds);
    var until = Date.now() + (seconds > 0 ? seconds * 1000 : RATE_LIMIT_DEFAULT_MS);
    try { window.localStorage.setItem(RATE_LIMIT_KEY, String(until)); } catch (err) { /* 저장소 없이도 화면은 계속 동작한다. */ }
    return until;
  }

  function rateLimitError(value) {
    var error = new Error("rate_limited");
    error.code = "RATE_LIMITED";
    error.retryAfterSeconds = Number(value && value.retry_after_seconds) || 0;
    error.limits = (value && value.limits) || null;
    error.until = rememberRateLimit(value);
    return error;
  }

  var BRAND_SLUG = { wa: "waldorf-astoria", co: "conrad-hotels", lx: "lxr-hotels" };
  var BRAND_CODE = { wa: "WA", co: "CO", lx: "LX" };

  /* 특정 호텔·특정 날짜의 힐튼 예약(객실·포인트) 화면 — 사용자가 클릭하는 링크.
     디렉터리는 '향후 30일 최저'만 주므로, 12월~2027년 2월 값은 이 링크로 확인한다. */
  function officialUrl(hotelCode, checkIn, checkOut, adults) {
    var code = String(hotelCode || "").toUpperCase();
    var q = "ctyhocn=" + encodeURIComponent(code) +
      "&arrivalDate=" + encodeURIComponent(checkIn) +
      "&departureDate=" + encodeURIComponent(checkOut) +
      "&redeemPts=true" +
      "&room1NumAdults=" + encodeURIComponent(adults || 2);
    return "https://www.hilton.com/en/book/reservation/rooms/?" + q;
  }

  /* 같은 브랜드의 '도시 날짜별' 공식 검색 결과 — 브랜드 디렉터리에서 날짜를 고르고
     Update를 누르면 실제로 이동하는 주소 형식(2026-11-27 실측).
     예) /en/search/waldorf-astoria/?query=Seoul%2C%20South%20Korea&arrivalDate=2026-12-11&... */
  function searchUrl(brand, city, country, checkIn, checkOut, adults) {
    var slug = BRAND_SLUG[brand] || BRAND_SLUG.wa;
    var qs = [
      "query=" + encodeURIComponent([city, country].filter(Boolean).join(", ")),
      "arrivalDate=" + encodeURIComponent(checkIn || ""),
      "departureDate=" + encodeURIComponent(checkOut || ""),
      "flexibleDates=false",
      "numRooms=1",
      "numAdults=" + encodeURIComponent(adults || 2),
      "numChildren=0",
      "room1ChildAges=",
      "room1AdultAges=",
      "specialRateTokens=",
      "sortBy=DISTANCE",
      "f-brandCodes=" + encodeURIComponent(BRAND_CODE[brand] || BRAND_CODE.wa)
    ];
    return "https://www.hilton.com/en/search/" + slug + "/?" + qs.join("&");
  }

  function isStale(observedAt, now) {
    if (!observedAt) return true;
    var t = Date.parse(observedAt);
    if (!isFinite(t)) return true;
    return (now || Date.now()) - t > HOTEL_API_CONFIG.staleHours * 3600 * 1000;
  }

  function normalizeRecord(raw, now) {
    if (!raw || !raw.hotelCode) return null;
    var status = String(raw.status || "").toUpperCase();
    if (STATUS[status] === undefined) status = STATUS.NOT_QUERIED;
    if (status === STATUS.AVAILABLE && isStale(raw.observedAt, now)) status = STATUS.STALE;
    var available = status === STATUS.AVAILABLE || status === STATUS.STALE;
    var points = available && Number.isFinite(+raw.points) ? +raw.points : null;
    var cash = available && Number.isFinite(+raw.cash) ? +raw.cash : null;
    var extra = available && Number.isFinite(+raw.extra) ? +raw.extra : 0;
    return {
      hotelCode: String(raw.hotelCode).toUpperCase(),
      city: raw.city || null,
      checkIn: raw.checkIn || null,
      checkOut: raw.checkOut || null,
      adults: raw.adults != null ? +raw.adults : null,
      rooms: raw.rooms != null ? +raw.rooms : 1,
      status: status,
      currency: raw.currency || null,
      cash: cash,
      extra: extra,
      points: points,
      rewardType: raw.rewardType ? String(raw.rewardType).toUpperCase() : null,
      roomCode: raw.roomCode || null,
      taxIncluded: raw.taxIncluded === true,
      conditionsMatched: raw.conditionsMatched === true,
      source: raw.source || "D1",
      observedAt: raw.observedAt || null,
      valuePerPoint: (cash != null && points) ? (cash - extra) / points : null
    };
  }

  var d1Pause = 0;
  var backupPromise = null;
  function storedUntil(key) {
    try { return Number(window.localStorage.getItem(key)) || 0; } catch (_) { return 0; }
  }
  function pausedUntil() {
    var until = Math.max(d1Pause, storedUntil("hotel-d1-pause-until"), storedUntil("dff-d1-quota-until"));
    return until > Date.now() ? until : 0;
  }
  function d1Unavailable() {
    var err = new Error("D1_UNAVAILABLE"); err.code = "D1_UNAVAILABLE"; return err;
  }
  function noteD1Failure(payload) {
    var detail = [payload && payload.error, payload && payload.detail, payload && payload.message].join(" ");
    var quota = /d1_daily_(quota|read_limit|write_limit)|daily row (read|write) limit/i.test(detail);
    var until = Date.now() + 60000;
    if (quota) {
      var reset = new Date(); reset.setUTCHours(24, 0, 0, 0); until = reset.getTime();
      try { window.localStorage.setItem("dff-d1-quota-until", String(until)); } catch (_) {}
    }
    d1Pause = Math.max(d1Pause, until);
    try { window.localStorage.setItem("hotel-d1-pause-until", String(d1Pause)); } catch (_) {}
  }
  function fetchWithD1Gate(url, options) {
    var api = String(url).indexOf("/api/hotel/") === 0;
    if (api && pausedUntil()) return Promise.reject(d1Unavailable());
    return fetch(url, options).then(function (res) {
      if (!api || res.status < 500) return res;
      return (res.clone ? res.clone().json().catch(function () { return null; }) : Promise.resolve(null))
        .then(function (body) { noteD1Failure(body); return res; });
    }, function (err) {
      if (api) noteD1Failure(null);
      throw err;
    });
  }
  function backupCalendar(params) {
    if (!backupPromise) backupPromise = withTimeout("/hotel/data/calendar-backup.json", 8000)
      .then(function (r) { if (!r.ok) throw d1Unavailable(); return r.json(); })
      .catch(function (err) { backupPromise = null; throw err; });
    return backupPromise.then(function (body) {
      var code = String(params.hotelCode || "").toUpperCase(), month = String(params.month || ""), adults = Number(params.adults || 2);
      var entry = body && body.version === 1 && body.calendars && body.calendars[code + "|" + month + "|" + adults];
      if (!entry || entry.hotelCode !== code || entry.month !== month || entry.adults !== adults ||
          !Array.isArray(entry.days) || !Number.isFinite(Date.parse(entry.observedAt))) throw d1Unavailable();
      var today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      var days = entry.days.filter(function (d) { return d.date >= today && d.date.slice(0, 7) === month; });
      var counts = { days: days.length, standard: 0, premium: 0, soldOut: 0, unknown: 0, withCash: 0, minPoints: null };
      days.forEach(function (d) {
        if (d.rewardType === "sold_out") counts.soldOut++;
        else if (["standard","premium","unknown"].indexOf(d.rewardType) !== -1) counts[d.rewardType]++;
        if (d.cashKrw != null) counts.withCash++;
        if (d.points != null) counts.minPoints = counts.minPoints == null ? d.points : Math.min(counts.minPoints,d.points);
      });
      return {ok:true, source:"static-backup", hotelCode:code, month:month, adults:adults,
        days:days, counts:counts, empty:days.length === 0,
        freshness:{rows:days.length, collected_at:entry.observedAt, hours:Math.max(0,(Date.now()-Date.parse(entry.observedAt))/3600000),
          fresh:false, fresh_policy:"backup", fresh_hours:12}};
    });
  }
  function withTimeout(url, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || HOTEL_API_CONFIG.timeoutMs);
    var opt = ctrl ? { signal: ctrl.signal, credentials: "same-origin" } : { credentials: "same-origin" };
    return fetchWithD1Gate(url, opt).then(function (res) {
      clearTimeout(timer);
      return res;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function loadHotels() {
    return withTimeout(HOTEL_API_CONFIG.hotelsUrl, HOTEL_API_CONFIG.timeoutMs)
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.hotels)) throw new Error("invalid hotels payload");
        return data;
      });
  }

  /* live 모드: D1 레코드. static 모드: 빈 배열(화면은 스냅샷을 그대로 사용). */
  function queryRates(params) {
    if (HOTEL_API_CONFIG.mode !== "live") {
      return Promise.resolve({ ok: true, source: "static", records: [] });
    }
    var qs = [];
    ["city", "hotelCode", "checkIn", "checkOut", "adults", "rooms", "weekendOnly"].forEach(function (key) {
      if (params && params[key] != null && params[key] !== "") {
        qs.push(encodeURIComponent(key) + "=" + encodeURIComponent(params[key]));
      }
    });
    var url = HOTEL_API_CONFIG.ratesEndpoint + (qs.length ? "?" + qs.join("&") : "");
    return withTimeout(url, HOTEL_API_CONFIG.timeoutMs)
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (json) {
        if (!json || json.ok !== true || !Array.isArray(json.records)) {
          throw new Error((json && json.error) || "invalid rates payload");
        }
        var now = Date.now();
        return {
          ok: true,
          source: json.source || "d1",
          observedAt: json.observedAt || null,
          records: json.records.map(function (r) { return normalizeRecord(r, now); }).filter(Boolean)
        };
      })
      .catch(function (err) {
        return { ok: false, source: "live-failed", error: String(err && err.message || err), records: [] };
      });
  }

  /* 월별 달력(D1) — 날짜별 포인트·현금가·숙박권 라벨.
     params: { hotelCode, month:"2027-01", adults:2 }
     응답: { ok, hotelCode, month, adults,
             days:[{ date, points, cashKrw, valuePerPoint, rewardType, currency, taxIncluded, observedAt }],
             counts:{ days, standard, premium, soldOut, unknown, withCash, minPoints },
             freshness:{ rows, collected_at, hours, fresh, fresh_policy }, empty } */
  function loadCalendar(params) {
    var qs = ["hotelCode=" + encodeURIComponent(params.hotelCode),
              "month=" + encodeURIComponent(params.month),
              "adults=" + encodeURIComponent(params.adults || 2)];
    if (Number.isSafeInteger(params.refreshKey) && params.refreshKey > 0) {
      qs.push("refreshKey=" + params.refreshKey);
    }
    var url = HOTEL_API_CONFIG.calendarEndpoint + "?" + qs.join("&");
    return withTimeout(url, HOTEL_API_CONFIG.calendarTimeoutMs)
      .then(function (res) { return res.json(); })
      .then(function (json) {
        if (!json || json.ok !== true) throw new Error((json && json.error) || "calendar_failed");
        return json;
      }).catch(function (err) { if (pausedUntil()) return backupCalendar(params); throw err; });
  }

  /* 월별 달력 웹큐 등록 — 12시간 안에 확인된 건은 fresh_enough 로 바로 끝난다.
     POST /api/hotel/refresh-request  { hotelCode, month, adults } */
  function requestCalendar(params) {
    if (pausedUntil()) return Promise.reject(d1Unavailable());
    /* 이미 한도에 걸려 있으면 네트워크를 부르지 않고 바로 멈춘다(같은 429 를 반복하지 않음). */
    if (rateLimitedUntil()) {
      var blocked = new Error("rate_limited");
      blocked.code = "RATE_LIMITED";
      blocked.until = rateLimitedUntil();
      blocked.retryAfterSeconds = Math.max(1, Math.ceil((blocked.until - Date.now()) / 1000));
      return Promise.reject(blocked);
    }
    var url = HOTEL_API_CONFIG.calendarRequestEndpoint;
    var body = JSON.stringify({ hotelCode: params.hotelCode, month: params.month,
                                adults: params.adults || 2 });
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); },
                           HOTEL_API_CONFIG.calendarTimeoutMs);
    var opt = { method: "POST", credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: body };
    if (ctrl) opt.signal = ctrl.signal;
    return fetchWithD1Gate(url, opt).then(function (res) {
      clearTimeout(timer);
      return res.json();
    }, function (err) {
      clearTimeout(timer);
      throw err;
    }).then(function (json) {
      /* 방문자 한도(10분 2건 · 24시간 10건) 초과 — HTTP 429. */
      if (json && json.status === "rate_limited") throw rateLimitError(json);
      if (!json || json.ok !== true) throw new Error((json && json.error) || "request_failed");
      return json;
    });
  }

  /* D1 최신 적재(관측) 시각 — GET /api/hotel/latest.
     /hotel/ 상단 '기준 시각'이 hotels.json 스냅샷보다 최신이면 이 값으로 올라간다.
     실패·D1 없음이면 null 을 돌려주고 화면은 스냅샷 시각을 그대로 쓴다(에러 표시 없음). */
  function loadLatest() {
    return withTimeout(HOTEL_API_CONFIG.latestEndpoint, HOTEL_API_CONFIG.timeoutMs)
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (json) {
        if (!json || json.ok !== true) throw new Error((json && json.error) || "latest_failed");
        return {
          observedAt: json.observedAt || null,
          observedAtKst: json.observedAtKst || null,
          ageSeconds: json.ageSeconds == null ? null : json.ageSeconds,
          fresh: json.fresh === true
        };
      })
      .catch(function () { return null; });
  }

  /* 웹큐 진행 상태 — GET /api/hotel/refresh-request?...
     status: none | pending | processing | done | failed (+ fresh_enough·deduped 는 등록 응답에만) */
  function calendarStatus(params) {
    var qs = ["hotelCode=" + encodeURIComponent(params.hotelCode),
              "month=" + encodeURIComponent(params.month),
              "adults=" + encodeURIComponent(params.adults || 2)];
    qs.push("statusOnly=1");
    if (Number.isSafeInteger(params.requestId) && params.requestId > 0) qs.push("requestId=" + params.requestId);
    var url = HOTEL_API_CONFIG.calendarRequestEndpoint + "?" + qs.join("&");
    return withTimeout(url, HOTEL_API_CONFIG.calendarTimeoutMs)
      .then(function (res) { return res.json(); })
      .then(function (json) {
        if (!json || json.ok !== true) throw new Error((json && json.error) || "status_failed");
        return json;
      });
  }

  window.HOTEL_API_CONFIG = HOTEL_API_CONFIG;

  window.HotelApi = {
    config: HOTEL_API_CONFIG,
    STATUS: STATUS,
    loadHotels: loadHotels,
    queryRates: queryRates,
    loadCalendar: loadCalendar,
    loadLatest: loadLatest,
    requestCalendar: requestCalendar,
    calendarStatus: calendarStatus,
    rateLimitedUntil: rateLimitedUntil,
    pausedUntil: pausedUntil,
    normalizeRecord: normalizeRecord,
    officialUrl: officialUrl,
    searchUrl: searchUrl,
    BRAND_SLUG: BRAND_SLUG,
    isStale: isStale,
    pad: pad
  };
})();
