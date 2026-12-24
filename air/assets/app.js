/* ==========================================================================
   마일지도 AIR — 공통 모듈
   - 데이터: Cloudflare D1 API(/api/air/manifest + /api/air/routes) 우선,
             실패하면 정적 매니페스트(/air/data/preview/index.json + snapshots) 폴백
   - 화면: 공통 헤더/푸터, 필터 상태(URL), 공항 자동완성, 공제 마일 표시 규칙
   - 원칙: 대한항공(KE)만, 프레스티지석(P)·일등석(F) 두 등급만 표시(일반석 E·프리미엄석 R 제외),
           R(프리미엄석)·G/U(승급 전용) 제외, 좌석 수는 제공하지 않음,
           공제 마일은 공식 공제표 + 성수기/평수기 규칙으로만 계산,
           NEW는 확인된 unavailable→available 전환만.
   ========================================================================== */
(() => {
  "use strict";

  const ROOT = "/air/";

  /* 운영 전환 시 이 한 줄만 ../data/ 로 바꾼다. */
  const DATA_ROOT = ROOT + "data/preview/";

  /* D1 API (functions/api/air/*).
     - 기본 데이터(행·월 목록)는 정적 스냅숏(air/data/preview/*)에서 읽는다 → D1 0행.
     - D1 은 '스냅숏 이후 바뀐 노선-월'(/api/air/changes)과 그 행(/api/air/routes?scopes=)만
       읽어 스냅숏 위에 겹쳐 그린다. 그래서 접속 1회당 D1 읽기가 수천 행 이하로 줄어든다.
     - ?data=static 은 정적만, ?data=d1 은 D1 전체를 강제한다(점검용). */
  const API_ROOT = "/api/air/";
  const D1_PAGE_LIMIT = 20000;   // GET /api/air/routes 의 1회 상한
  const D1_MAX_PAGES = 40;       // 안전장치(20,000행 × 40 = 80만행)

  /* 정적 스냅숏이 이보다 오래되면 신선도를 위해 D1 매니페스트·전체 조회를 먼저 쓴다. */
  const STATIC_MAX_AGE_HOURS = 48;
  /* 스냅숏 이후 D1 변경분을 다시 확인하는 간격(같은 페이지 안에서). */
  const OVERLAY_TTL_MS = 5 * 60 * 1000;
  /* 파일 버전보다 새로운(=겹쳐 그릴) 노선-월 상한 — 넘으면 D1 전체 조회로 되돌린다(정확성 우선). */
  const OVERLAY_MAX_SCOPES = 200;
  /* changes(all=1) 1회에 받는 후보 노선-월 상한(스캔 창 크기 수준). */
  const OVERLAY_CANDIDATE_LIMIT = 1500;
  /* scopes= 요청 1회에 넣는 노선-월 수. */
  const OVERLAY_SCOPE_CHUNK = 25;
  /* 변경분이 상한을 넘었을 때 한 번 더 넓혀 보는 스캔 행 수. */
  const OVERLAY_RETRY_SPAN = 8000;


  const FRESH_HOURS = 26;

  const PROGRAM = "KE_SKYPASS";
  const PROGRAM_LABEL = "대한항공 스카이패스";

  const KE_AWARD_URL =
    "https://www.koreanair.com/booking/book-and-manage/award-seat-availability";
  const KE_HOTPICK_URL =
    "https://www.koreanair.com/contents/skypass/use-miles/award-ticket/hotpick";

  /* 화면에는 프레스티지석(P) · 일등석(F) 두 등급만 표시한다.
     일반석(E)·프리미엄석(R)은 표시·검색·수집·합산 어디에서도 쓰지 않는다. */
  const CABINS = [
    { key: "business", letter: "P", name: "프레스티지석", short: "프레스티지", cls: "cabin-p" },
    { key: "first", letter: "F", name: "일등석", short: "일등", cls: "cabin-f" }
  ];

  const CABIN_BY_KEY = new Map(CABINS.map(c => [c.key, c]));
  const CABIN_BY_LETTER = new Map(CABINS.map(c => [c.letter, c]));

  /* 데이터에 남아 있을 수 있는 값 별칭. 일반석(E)·프리미엄석(R)·G/U(승급 전용)는 쓰지 않는다. */
  const CABIN_ALIAS = {
    p: "business", business: "business", prestige: "business", o: "business",
    "프레스티지석": "business", "프레스티지": "business", j: "business", c: "business",
    f: "first", first: "first", first_combined: "first", first_award: "first",
    "일등석": "first"
  };

  const EXCLUDED_CABINS = new Set([
    "e", "economy", "일반석", "일반", "y", "x",
    "r", "premium", "프리미엄석", "프리미엄",
    "g", "u", "premium_upgrade", "business_upgrade", "first_upgrade",
    "upgrade_premium", "upgrade_business", "upgrade_first",
    "premium_upgrade_seat", "business_upgrade_seat",
    "좌석승급(프리미엄)", "좌석승급(프레스티지)"
  ]);

  const STATUS_LABEL = {
    available: "좌석 있음",
    unavailable: "좌석 없음",
    unknown: "미조회"
  };

  const REGION_LABEL = {
    "japan": "일본",
    "china": "중국·동북아",
    "southeast-asia": "동남아시아",
    "southwest-asia": "서남아시아",
    "northeast-asia": "동북아시아",
    "north-america": "북미",
    "south-america": "남미",
    "europe": "유럽·중동",
    "oceania": "대양주·괌",
    "middle-east": "중동",
    "africa": "아프리카",
    "domestic": "국내"
  };

  /* 지도와 달력은 /air/calendar/ 하나로 통합했다(2026-11-26 유희원 님 지시).
     /air/map/ 은 /air/calendar/ 로 이동한다. */
  const NAV = [
    { key: "search", href: "", label: "검색" },
    { key: "calendar", href: "calendar/", label: "달력/지도" },
    { key: "first", href: "first/", label: "일등석" },
    { key: "mileage", href: "mileage/", label: "공제표" },
    { key: "today", href: "today/", label: "오늘의 좌석" },
    { key: "guide", href: "guide/", label: "이용안내" }
  ];

  /* -------------------------------------------------------------- 유틸 */

  function el(tag, props, children) {
    const node = document.createElement(tag);

    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value === null || value === undefined || value === false) continue;

        if (key === "class") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key === "html") node.innerHTML = value;
        else if (key === "dataset") Object.assign(node.dataset, value);
        else if (key.startsWith("on") && typeof value === "function") {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (value === true) node.setAttribute(key, "");
        else node.setAttribute(key, String(value));
      }
    }

    if (children) {
      for (const child of [].concat(children)) {
        if (child === null || child === undefined || child === false) continue;
        node.append(child.nodeType ? child : document.createTextNode(String(child)));
      }
    }

    return node;
  }

  // gnb=true opens the default booking form and ignores the itinerary.
  function liveSeatUrl({ origin, destination, date } = {}) {
    if (typeof origin !== "string" || typeof destination !== "string" ||
        !/^[A-Z]{3}$/.test(origin) || !/^[A-Z]{3}$/.test(destination) ||
        origin === destination || typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const day = new Date(date + "T00:00:00Z");
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) return null;

    const query = new URLSearchParams({
      bookingType: "A", tripType: "OW", departure: origin, arrival: destination,
      adults: "1", children: "0", infants: "0", departureDate: date
    });
    return "https://www.koreanair.com/booking/search?" + query;
  }

  function liveSeatLink(row, className = "flight-card__link") {
    const href = liveSeatUrl(row);
    if (!href) return null;
    return el("a", {
      class: className, href, target: "_blank", rel: "noopener noreferrer",
      text: "실시간 좌석 보기 ↗"
    });
  }

  const nf = new Intl.NumberFormat("ko-KR");

  function fmtMiles(n) {
    return Number.isInteger(n) && n > 0 ? nf.format(n) + " 마일" : null;
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    const [y, m, d] = String(iso).slice(0, 10).split("-");
    if (!y || !m || !d) return String(iso);
    return `${y}.${m}.${d}`;
  }

  function fmtMonth(value) {
    if (!value) return "전체 기간";
    const [y, m] = String(value).split("-");
    return `${y}년 ${Number(m)}월`;
  }

  const dtf = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });

  function fmtDateTime(iso) {
    if (!iso) return null;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return dtf.format(date).replace(/\./g, ".").replace(/\s+/g, " ").trim() + " KST";
  }

  function hoursSince(iso) {
    if (!iso) return null;
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) return null;
    return (Date.now() - t) / 36e5;
  }

  function fmtAge(iso) {
    const h = hoursSince(iso);
    if (h === null) return null;
    if (h < 1) return "방금 전";
    if (h < 24) return `${Math.round(h)}시간 전`;
    return `${Math.round(h / 24)}일 전`;
  }

  function todayKst() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(new Date());
  }

  /* ---------------------------------------------------------- 데이터 계층 */

  const state = {
    manifest: null,
    manifestPromise: null,
    parts: new Map(),
    rows: null,
    rowsKey: "",
    rowsPending: new Map(),
    stats: null,
    airports: null,
    airportPromise: null,
    catalog: null,
    catalogPromise: null,
    /* "d1" | "static" — 지금 실제로 읽고 있는 데이터 출처 */
    source: null,
    /* 정적 스냅숏 위에 겹쳐 그릴 D1 변경분 { since, at, scopes:Map } */
    overlay: null,
    overlaySince: null,
    overlayPromise: null,
    /* 노선-월별 D1 행 캐시 { collectedMs, items } — 같은 수집 시각이면 다시 읽지 않는다 */
    scopeItems: new Map(),
    /* 상단 기준 시각용 D1 조회(/api/air/manifest) 응답 1회 캐시 */
    d1StampPromise: null
  };

  // Fail closed for live calls, not for static assets. A short per-browser circuit
  // avoids polling a failing D1; a confirmed daily quota lasts until UTC reset.
  let d1PauseUntil = 0;
  function d1HoldUntil() {
    const until = Math.max(d1PauseUntil, refreshStored("air-d1-pause-until"),
      refreshStored("dff-d1-quota-until"), refreshStored("air-refresh-quota-until"));
    return until > Date.now() ? until : 0;
  }
  function d1Failure(payload) {
    const detail = [payload?.error, payload?.detail, payload?.message].join(" ");
    const quota = /d1_daily_(quota|read_limit|write_limit)|daily row (read|write) limit/i.test(detail);
    let until = Date.now() + 60000;
    if (quota) {
      const reset = new Date(); reset.setUTCHours(24, 0, 0, 0);
      until = reset.getTime();
      refreshStore("dff-d1-quota-until", until);
    }
    d1PauseUntil = Math.max(d1PauseUntil, until);
    refreshStore("air-d1-pause-until", d1PauseUntil);
    const target = typeof document !== "undefined" && document.getElementById?.("air-updated");
    if (target && !target.querySelector?.("[data-d1-degraded]")) {
      target.append(el("span", {"data-d1-degraded": "", text: " · 저장된 조회 결과 표시 · 신규 조회 일시 지연"}));
    }
  }
  function d1PauseError() {
    const error = new Error("D1_UNAVAILABLE");
    error.code = "DAILY_QUOTA"; // existing refresh UI uses its non-retrying limited state
    return error;
  }
  async function fetchD1(url, options) {
    if (d1HoldUntil()) throw d1PauseError();
    let response;
    try { response = await fetch(url, options); }
    catch (error) { d1Failure(null); throw error; }
    if (response.status >= 500 || response.status === 429) {
      // 429 from the per-visitor refresh limiter is handled separately.
      const payload = await response.clone?.().json().catch(() => null);
      if (response.status >= 500 || /d1_daily_/i.test(String(payload?.error || ""))) d1Failure(payload);
    }
    return response;
  }
  async function fetchJson(url, cacheMode) {
    const options = cacheMode ? { cache: cacheMode } : { cache: "no-store" };
    const response = await (url.startsWith(API_ROOT) ? fetchD1(url, options) : fetch(url, options));
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function sourceOverride() {
    const value = params().get("data");
    return value === "static" || value === "d1" ? value : null;
  }

  /** D1 매니페스트(/api/air/manifest) → 정적 index.json 과 같은 모양으로 맞춘다. */
  async function d1Manifest() {
    const payload = await fetchJson(API_ROOT + "manifest", "no-store");

    if (!payload || payload.ok !== true) throw new Error("D1_MANIFEST_UNAVAILABLE");
    if (!Array.isArray(payload.files) || !payload.files.length) throw new Error("D1_MANIFEST_EMPTY");

    return {
      mode: payload.mode === "test" ? "test" : "production",
      schema_version: payload.schema_version || 3,
      generated_at: payload.generated_at || null,
      updated_at: payload.updated_at || null,
      total: Number.isFinite(payload.total) ? payload.total : null,
      snapshot: payload.snapshot || "d1",
      files: payload.files.map(file => ({ month: file.month, total: file.total, source: "d1" })),
      source: payload.source_name || null,
      source_url: payload.source_url || null,
      source_updated_at: payload.source_updated_at || null,
      collection: payload.collection || { method: "D1", logged_in: false, routes: [], months: payload.months || [] },
      last_success_at: payload.last_success_at || payload.generated_at || null,
      last_error: payload.last_error || null,
      data_source: "d1"
    };
  }

  /** 정적 스냅샷 매니페스트(폴백) */
  async function staticManifest() {
    const manifest = await fetchJson(DATA_ROOT + "index.json");

    if (manifest.mode !== "test" && manifest.mode !== "production") {
      throw new Error("INVALID_MANIFEST_MODE");
    }
    if (!Array.isArray(manifest.files) || !manifest.files.length) {
      throw new Error("INVALID_MANIFEST_FILES");
    }

    return Object.assign({}, manifest, { data_source: "static" });
  }

  /**
   * 매니페스트: 정적 스냅숏 우선(D1 0행). 오래된 스냅숏도 먼저 변경 로그로 안전하게
   * 보강하고, 로그 창이 부족하거나 확인할 수 없을 때만 loadRows가 D1으로 전환한다.
   * (?data=static 이면 정적만, ?data=d1 이면 D1 만)
   */
  function getManifest() {
    if (state.manifest) return Promise.resolve(state.manifest);

    if (!state.manifestPromise) {
      const override = sourceOverride();

      state.manifestPromise = (async () => {
        if (override === "static") {
          const snapshot = await staticManifest();
          state.source = "static";
          return snapshot;
        }

        if (override === "d1") {
          const manifest = await d1Manifest();
          state.source = "d1";
          return manifest;
        }

        try {
          const snapshot = await staticManifest();

          state.source = "static";
          return snapshot;
        } catch (error) {
          /* 정적 매니페스트 자체가 없으면 D1 으로 */
        }

        const manifest = await d1Manifest();
        state.source = "d1";
        return manifest;
      })()
        .then(manifest => {
          state.manifest = manifest;
          return manifest;
        })
        .catch(error => {
          state.manifestPromise = null;
          throw error;
        });
    }

    return state.manifestPromise;
  }

  /** 스냅숏이 신선도 기준(STATIC_MAX_AGE_HOURS)보다 오래됐는가. */
  function isSnapshotStale(manifest) {
    const hours = hoursSince(manifest && manifest.generated_at);
    return hours !== null && hours > STATIC_MAX_AGE_HOURS;
  }

  function safePath(path) {
    const base = new URL(DATA_ROOT, location.origin);
    const url = new URL(path, base);

    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
      throw new Error("INVALID_DATA_PATH");
    }

    return url.href;
  }

  /** D1 한 달 전체 행 — 20,000행 상한을 넘으면 offset 으로 이어 읽는다. */
  async function loadD1Month(month) {
    const items = [];

    for (let page = 0; page < D1_MAX_PAGES; page += 1) {
      const offset = page * D1_PAGE_LIMIT;
      const url = `${API_ROOT}routes?month=${encodeURIComponent(month)}` +
        `&limit=${D1_PAGE_LIMIT}&offset=${offset}`;
      const payload = await fetchJson(url, "default");

      if (!payload || payload.ok !== true || !Array.isArray(payload.items)) {
        throw new Error("D1_ROUTES_UNAVAILABLE");
      }

      items.push(...payload.items);

      /* 서버는 노선-월을 모두 지정한 조회에만 total(COUNT(*))을 센다. 그 밖에는
         has_more 로 알려 주므로 이어 읽기 여부를 그 값으로 판단한다(D1 행 읽기 절약). */
      const total = Number.isFinite(payload.total) ? payload.total : null;
      const more = typeof payload.has_more === "boolean"
        ? payload.has_more
        : (total !== null ? items.length < total : payload.items.length >= D1_PAGE_LIMIT);
      if (!payload.items.length || !more) break;
    }

    return items;
  }

  async function loadPart(file) {
    const key = file.source === "d1" ? `d1:${file.month}` : file.path;
    if (state.parts.has(key)) return state.parts.get(key);

    const promise = (file.source === "d1"
      ? loadD1Month(file.month)
      /* 경로에 내용 해시가 들어 있어 바뀌지 않는 파일 — 브라우저 캐시를 그대로 쓴다. */
      : fetchJson(safePath(file.path), /^snapshots\/[0-9a-f]{8,}\//.test(file.path) ? "default" : "no-store").then(part => {
          if (!Array.isArray(part.items)) throw new Error("INVALID_DATA_PART");
          return part.items;
        }))
      .catch(error => {
        state.parts.delete(key);
        throw error;
      });

    state.parts.set(key, promise);
    return promise;
  }

  /* 한 노선(양방향)은 권역 파일 하나에만 들어 있다. 노선을 알면 그 권역만 받는다.
     표에 없거나 어긋난 노선은 loadRows 가 전체 권역을 다시 읽으므로 좌석이 빠지지 않는다. */
  const FILE_REGION = new Map(Object.entries({
    "china": "HKG MFM PEK PKX PVG SHA TPE",
    "europe": "AMS BCN BUD CDG FCO FRA IST LHR LIS MAD MXP PRG VIE",
    "japan": "CTS HND KIX NRT OKA",
    "north-america": "ATL BOS DFW HNL IAD JFK LAS LAX ORD SEA SFO YVR YYZ",
    "oceania": "AKL BNE GUM SYD",
    "southeast-asia": "BKK CEB CXR DAD DPS HKT MNL PQC SGN SIN"
  }).flatMap(([region, codes]) => codes.split(" ").map(code => [code, region])));

  function fileRegion(route) {
    return route ? FILE_REGION.get(["ICN", "GMP"].includes(route.origin) ? route.destination : route.origin) || "" : "";
  }

  function fileMatches(file, filter) {
    const todayMonth = todayKst().slice(0, 7);
    if (file.month && file.month < todayMonth) return false;
    /* D1 파일은 월 단위이고 권역 정보가 없다 — 권역 필터는 정적 파일에만 쓴다. */
    if (file.source !== "d1" && filter.region && file.region !== filter.region) return false;
    if (filter.month && file.month !== filter.month) return false;
    return true;
  }

  /**
   * 필터(지역/월)에 해당하는 정적 파일을 읽고, 그 위에 D1 변경분을 겹쳐
   * 정규화된 행을 돌려준다.
   */
  /* --------------------------------------------------- D1 변경분 오버레이
     정적 스냅숏은 수집 배치가 커밋될 때마다 갱신된다. 그 사이에 웹 재조회 큐가
     D1 에만 다시 올린 노선-월이 있으면 /api/air/changes 가 알려 주고,
     그 노선-월 행만 /api/air/routes?scopes= 로 읽어 스냅숏 행을 갈아 끼운다.
     → 화면은 D1 처럼 최신이고, D1 읽기는 수십~수천 행에 그친다. */

  function scopeKeyOf(origin, destination, month) {
    return `${String(origin || "").toUpperCase()}-${String(destination || "").toUpperCase()}-${String(month || "").slice(0, 7)}`;
  }

  function rawScopeKey(raw) {
    const date = String((raw && raw.departure_date) || "").slice(0, 10);
    const month = (raw && raw.month) || date.slice(0, 7);
    return scopeKeyOf(raw && raw.origin, raw && raw.destination, month);
  }

  /* 노선-월의 '데이터 버전' = 그 노선-월 행의 collected_at 최댓값(ms).
     스냅숏 generated_at 은 파일 전체를 다시 쓴 시각이라 다른 노선만 배포돼도 바뀐다.
     최신 여부는 배포 파일에 실제 들어 있는 그 노선-월의 버전으로 판단한다. */
  function stampMs(value) {
    const t = Date.parse(String(value || ""));
    return Number.isFinite(t) ? t : null;
  }

  async function fetchChanges(since, span) {
    /* all=1: 스캔 창 안의 모든 노선-월과 최신 collected_at (D1 읽기 행 수는 since 필터와 같다). */
    const query = `${API_ROOT}changes?since=${encodeURIComponent(since)}&all=1` +
      `&limit=${OVERLAY_CANDIDATE_LIMIT}` + (span ? `&span=${span}` : "");
    return fetchJson(query, "default");
  }

  async function fetchScopeItems(entries) {
    const items = [];

    for (let i = 0; i < entries.length; i += OVERLAY_SCOPE_CHUNK) {
      const chunk = entries.slice(i, i + OVERLAY_SCOPE_CHUNK);
      const param = chunk.map(entry => `${entry.origin}-${entry.destination}-${entry.month}`).join(",");
      const payload = await fetchJson(`${API_ROOT}routes?scopes=${encodeURIComponent(param)}`, "default");

      if (!payload || payload.ok !== true || !Array.isArray(payload.items)) {
        throw new Error("D1_OVERLAY_UNAVAILABLE");
      }

      items.push(...payload.items);
    }

    return items;
  }

  function overlayTooMany() {
    const error = new Error("D1_OVERLAY_TOO_MANY");
    error.code = "OVERLAY_TOO_MANY";
    return error;
  }

  /**
   * D1 변경 로그의 최근 창에 있는 노선-월과 완전 확인/콘텐츠 변경 시각(후보).
   * 행은 읽지 않는다 — 실제로 겹쳐 그릴지는 resolveOverlay 가 파일 버전과 비교해 정한다.
   * @returns {Promise<{since:string, at:number, candidates:Map<string,{origin,destination,month,checkedMs,contentMs}>}|null>}
   */
  function getOverlay(manifest) {
    const since = manifest && (manifest.generated_at || manifest.last_success_at);
    if (!since || sourceOverride() === "static" || d1HoldUntil()) return Promise.resolve(null);

    const cached = state.overlay;
    if (cached && cached.since === since && Date.now() - cached.at < OVERLAY_TTL_MS) {
      return Promise.resolve(cached);
    }

    if (state.overlayPromise && state.overlaySince === since) return state.overlayPromise;
    state.overlaySince = since;

    const pending = (async () => {
      let payload = await fetchChanges(since, 0);

      if (payload && payload.ok === true && payload.truncated) {
        /* 창이 스냅숏 이후를 다 덮지 못했다 — 스캔 범위를 넓혀 한 번만 더 시도한다. */
        payload = await fetchChanges(since, OVERLAY_RETRY_SPAN);
      }

      if (!payload || payload.ok !== true || !Array.isArray(payload.scopes)) {
        throw new Error("D1_CHANGES_UNAVAILABLE");
      }

      if (payload.truncated) throw overlayTooMany();

      const candidates = new Map();
      for (const scope of payload.scopes) {
        const origin = String(scope.origin || "");
        const destination = String(scope.destination || "");
        const month = String(scope.month || "");
        const hasCheckedAt = Object.prototype.hasOwnProperty.call(scope, "checked_at");
        const checkedMs = stampMs(hasCheckedAt ? scope.checked_at : null);
        const hasContentAt = Object.prototype.hasOwnProperty.call(scope, "content_at");
        const contentMs = stampMs(hasContentAt ? scope.content_at : scope.collected_at);
        if (!/^[A-Z]{3}$/.test(origin) || !/^[A-Z]{3}$/.test(destination) ||
            !/^\d{4}-\d{2}$/.test(month) || (checkedMs === null && contentMs === null)) continue;
        candidates.set(scopeKeyOf(origin, destination, month), {
          origin, destination, month, checkedMs, contentMs
        });
      }

      const overlay = { since, at: Date.now(), candidates };
      state.overlay = overlay;
      return overlay;
    })().finally(() => {
      /* 다른 since 요청이 이미 시작됐다면 그 Promise는 지우지 않는다. */
      if (state.overlayPromise === pending) state.overlayPromise = null;
    });

    state.overlayPromise = pending;
    return pending;
  }

  /**
   * 읽어 온 정적 파일의 노선-월 버전과 D1 후보를 비교해, D1 이 더 새로운 노선-월만
   * D1 행으로 갈아 끼울 목록을 만든다.
   *  · 파일에 있는 노선-월: D1 content_at > 파일 버전일 때만(다른 노선 배포로 generated_at 이
   *    늦어져도 빠지지 않는다. 파일이 같거나 더 새로우면 D1 을 읽지 않는다).
   *  · 파일에 없는 노선-월: 예전처럼 스냅숏 생성 이후 올라온 것만.
   * @returns {Promise<{scopes:Map<string,{origin,destination,month,items:Array}>}|null>}
   */
  function routeMatches(row, route) {
    if (!route) return true;
    if (!row) return false;
    return (row.origin === route.origin && row.destination === route.destination) ||
      Boolean(route.both && row.origin === route.destination && row.destination === route.origin);
  }

  async function resolveOverlay(overlay, parts, filter) {
    if (!overlay || !overlay.candidates || !overlay.candidates.size) return null;

    const versions = new Map();
    const regions = new Map();
    for (const { file, items } of parts) {
      for (const raw of items) {
        if (!routeMatches(raw, filter.route)) continue;
        const key = rawScopeKey(raw);
        if (file && file.region && !regions.has(key)) regions.set(key, file.region);
        const t = stampMs(raw && raw.collected_at);
        const current = versions.get(key);
        if (current === undefined) versions.set(key, t);
        else if (t !== null && (current === null || t > current)) versions.set(key, t);
      }
    }

    const sinceMs = stampMs(overlay.since);
    const stale = [];
    const checks = new Map();
    for (const [key, entry] of overlay.candidates) {
      if (!routeMatches(entry, filter.route)) continue;
      if (filter.month && entry.month !== filter.month) continue;
      if (entry.checkedMs !== null) checks.set(key, entry.checkedMs);
      if (entry.contentMs === null) continue;
      if (versions.has(key)) {
        const fileMs = versions.get(key);
        if (fileMs !== null && entry.contentMs <= fileMs) continue;
      } else if (sinceMs !== null && entry.contentMs <= sinceMs) {
        continue;
      }
      stale.push([key, entry]);
    }

    if (stale.length > OVERLAY_MAX_SCOPES) throw overlayTooMany();
    if (!stale.length) return checks.size ? { scopes: new Map(), checks } : null;

    /* 같은 수집 시각의 노선-월 행은 한 번만 읽는다. */
    const missing = stale.filter(([key, entry]) => {
      const hit = state.scopeItems.get(key);
      return !hit || hit.collectedMs !== entry.contentMs;
    });

    if (missing.length) {
      const items = await fetchScopeItems(missing.map(([, entry]) => entry));
      const fetched = new Map(missing.map(([key, entry]) => [key, { collectedMs: entry.contentMs, items: [] }]));
      for (const raw of items) {
        const hit = fetched.get(rawScopeKey(raw));
        if (hit) hit.items.push(raw);
      }
      for (const [key, value] of fetched) state.scopeItems.set(key, value);
    }

    const scopes = new Map();
    for (const [key, entry] of stale) {
      scopes.set(key, {
        origin: entry.origin,
        destination: entry.destination,
        month: entry.month,
        region: regions.get(key) || "",
        items: state.scopeItems.get(key).items
      });
    }
    return { scopes, checks };
  }

  /**
   * 필터(지역/월)에 해당하는 정적 파일 + D1 변경분을 합쳐 정규화된 행을 돌려준다.
   * 정적 읽기가 실패하면 D1 전체 조회로 한 번 되돌아간다.
   * @returns {Promise<{rows:Array, stats:Object}>}
   */
  async function loadRows(filter = {}) {
    const region = filter.region ? "" : fileRegion(filter.route);
    if (region) {
      const result = await readRows({ ...filter, region });
      if (result.rows.length) return result;
    }
    return readRows(filter);
  }

  async function readRows(filter) {
    const manifest = await getManifest();

    if (manifest.data_source === "d1") {
      try {
        return await assembleRows(manifest, filter, null);
      } catch (error) {
        if (sourceOverride() === "d1") throw error;

        /* D1(API·D1 장애) 폴백 — 한 번만 정적 스냅숏으로 다시 읽는다. */
        state.manifest = null;
        state.manifestPromise = null;
        state.parts.clear();
        state.source = "static";
        const fallback = await staticManifest();
        state.manifest = fallback;
        state.manifestPromise = Promise.resolve(fallback);
        return assembleRows(fallback, filter, null);
      }
    }

    /* 바뀐 노선-월이 너무 많다 — D1 에서 그 달만 다시 읽어 정확성을 지킨다. */
    const useD1 = async () => {
      try {
        const d1 = await d1Manifest();
        state.manifest = d1;
        state.manifestPromise = Promise.resolve(d1);
        state.parts.clear();
        state.source = "d1";
        return await assembleRows(d1, filter, null);
      } catch (d1Error) {
        state.manifest = manifest;
        state.manifestPromise = Promise.resolve(manifest);
        state.source = "static";
        return null;
      }
    };

    /* 정적 스냅숏 + D1 변경분 오버레이 — 변경 로그를 기다리는 동안 파일도 함께 받는다. */
    for (const file of manifest.files) if (fileMatches(file, filter)) loadPart(file).catch(() => {});
    let overlay = null;

    try {
      overlay = await getOverlay(manifest);
    } catch (error) {
      if (error && error.code === "OVERLAY_TOO_MANY") {
        const viaD1 = await useD1();
        if (viaD1) return viaD1;
      } else if (isSnapshotStale(manifest)) {
        /* 오래된 파일의 변경 범위를 확인하지 못하면 정확성을 위해 D1 전체 경로를 쓴다. */
        const viaD1 = await useD1();
        if (viaD1) return viaD1;
      }
      overlay = null;
    }

    try {
      return await assembleRows(manifest, filter, overlay);
    } catch (error) {
      if (error && error.code === "OVERLAY_TOO_MANY") {
        const viaD1 = await useD1();
        if (viaD1) return viaD1;
        return assembleRows(manifest, filter, null);
      }
      if (sourceOverride() === "static") throw error;

      /* 정적 파일 일부가 비었거나 CDN 오류 — D1 으로 한 번 더 시도한다. */
      const d1 = await d1Manifest();
      state.manifest = d1;
      state.manifestPromise = Promise.resolve(d1);
      state.parts.clear();
      state.source = "d1";
      return assembleRows(d1, filter, null);
    }
  }

  async function assembleRows(manifest, filter, overlayCandidates) {
    const files = manifest.files.filter(file => fileMatches(file, filter));

    let parts;
    if (filter.route && manifest.data_source === "d1") {
      // A route detail never needs the other calendars in the same month.
      const months = [...new Set(files.map(file => file.month))].sort();
      const items = await fetchScopeItems(months.flatMap(month => {
        const { origin, destination, both } = filter.route;
        return [{ origin, destination, month }, ...(both ? [{ origin: destination, destination: origin, month }] : [])];
      }));
      const byMonth = new Map(months.map(month => [month, []]));
      for (const item of items) {
        const month = String(item.month || item.departure_date || "").slice(0, 7);
        byMonth.get(month)?.push(item);
      }
      parts = files.map(file => ({ file, items: byMonth.get(file.month) || [] }));
    } else {
      parts = await Promise.all(files.map(async file => ({ file, items: await loadPart(file) })));
    }

    /* 파일 버전보다 새로운 노선-월만 D1 행으로 갈아 끼운다.
       D1 조회 실패는 스냅숏만으로 보여 주고, 너무 많으면 호출자가 D1 전체로 전환한다. */
    let overlay = null;
    if (overlayCandidates) {
      try {
        overlay = await resolveOverlay(overlayCandidates, parts, filter);
      } catch (error) {
        if ((error && error.code === "OVERLAY_TOO_MANY") || isSnapshotStale(manifest)) throw error;
        overlay = null;
      }
    }

    /* 겹쳐 그릴 노선-월 — 정적 행을 빼고 D1 행으로 갈아 끼운다. */
    const replaceScopes = new Set();
    if (overlay && overlay.scopes && overlay.scopes.size) {
      for (const [key, entry] of overlay.scopes) {
        if (filter.month && entry.month !== filter.month) continue;
        replaceScopes.add(key);
      }
    }

    const rows = [];
    const stats = {
      raw: 0,
      excludedProgram: 0,
      excludedCabin: 0,
      invalid: 0,
      fConflict: 0,
      newUnproven: 0,
      firstCombined: 0,
      files: files.map(f => ({ region: f.region, month: f.month, total: f.total }))
    };

    const withCheckedAt = raw => {
      const checkedMs = overlay?.checks?.get(rawScopeKey(raw));
      const rawMs = stampMs(raw && raw.collected_at);
      return checkedMs !== undefined && (rawMs === null || checkedMs > rawMs)
        ? Object.assign({}, raw, { collected_at: new Date(checkedMs).toISOString() })
        : raw;
    };

    for (const { file, items } of parts) {
      for (const raw of items) {
        if (!routeMatches(raw, filter.route)) continue;
        if (replaceScopes.size && replaceScopes.has(rawScopeKey(raw))) continue;
        const { row, reason } = normalize(withCheckedAt(raw), stats, file.region);
        if (row) rows.push(row);
        else if (reason) {
          if (reason === "program") stats.excludedProgram++;
          else if (reason === "cabin") stats.excludedCabin++;
          else stats.invalid++;
        }
      }
    }

    /* 파일보다 새로운 노선-월은 D1 행으로 갈아 끼운다(파일에 있던 노선-월은 그 권역, 없으면 빈 값). */
    if (replaceScopes.size) {
      for (const key of replaceScopes) {
        const entry = overlay.scopes.get(key);
        if (!entry) continue;
        for (const raw of entry.items) {
          const { row, reason } = normalize(withCheckedAt(raw), stats, entry.region || "");
          if (row) rows.push(row);
          else if (reason) {
            if (reason === "program") stats.excludedProgram++;
            else if (reason === "cabin") stats.excludedCabin++;
            else stats.invalid++;
          }
        }
      }
    }

    return { rows, stats };
  }

  // Open a saved month without loading the whole map or registering a refresh.
  async function savedMonth({ origin, destination, month }) {
    if (![origin, destination].every(code => /^[A-Z]{3}$/.test(code)) ||
        origin === destination || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new Error("INVALID_SAVED_SCOPE");
    }

    const match = row => row.origin === origin && row.destination === destination && row.month === month;
    if (sourceOverride() !== "static") {
      try {
        const key = `${origin}-${destination}-${month}`;
        const result = await fetchJson(API_ROOT + "routes?" + new URLSearchParams({ scopes: key }), "default");
        if (result.ok !== true || !Array.isArray(result.items) || !result.scopes?.includes(key)) {
          throw new Error("SAVED_SCOPE_UNAVAILABLE");
        }
        const stats = { raw: 0, newUnproven: 0 };
        const rows = result.items.map(item => normalize(item, stats, "").row).filter(row => row && match(row));
        if (rows.length || sourceOverride() === "d1") return { rows, source: "d1" };
      } catch (error) {
        if (sourceOverride() === "d1") throw error;
      }
    }

    const manifest = await staticManifest();
    const payload = await assembleRows(manifest, { month }, null);
    return { rows: payload.rows.filter(match), source: "static" };
  }

  function normalize(raw, stats, region) {
    stats.raw++;

    if (raw && raw.test_data !== undefined && raw.test_data !== null &&
        raw.test_data !== 1 && raw.test_data !== true) {
      /* 운영 export 에 섞인 fixture 는 표시하지 않는다. */
      return { reason: "invalid" };
    }

    if (!raw || typeof raw !== "object") return { reason: "invalid" };

    const program = String(raw.program || "");

    if (program !== PROGRAM) return { reason: "program" };

    const cabinRaw = String(raw.cabin || "").trim();
    const cabinKey = CABIN_ALIAS[cabinRaw.toLowerCase()] || CABIN_ALIAS[cabinRaw];

    if (!cabinKey) {
      if (EXCLUDED_CABINS.has(cabinRaw.toLowerCase()) || EXCLUDED_CABINS.has(cabinRaw)) {
        return { reason: "cabin" };
      }
      return { reason: "invalid" };
    }

    const origin = String(raw.origin || "").toUpperCase();
    const destination = String(raw.destination || "").toUpperCase();
    const date = String(raw.departure_date || "").slice(0, 10);

    if (!/^[A-Z]{3}$/.test(origin) || !/^[A-Z]{3}$/.test(destination) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return { reason: "invalid" };
    }

    if (date < todayKst()) return { reason: "past" };
    if (origin === "CNX" || origin === "MEL" || destination === "CNX" || destination === "MEL") {
      return { reason: "excluded_airport" };
    }

    const statusRaw = String(raw.status || "").toLowerCase();
    const status = ["available", "unavailable", "unknown"].includes(statusRaw)
      ? statusRaw : "unknown";

    const cabin = CABIN_BY_KEY.get(cabinKey);

    const newlyAvailable = raw.newly_available === true;
    const previousStatus = raw.previous_status ? String(raw.previous_status) : null;
    const newEvidence = raw.new_evidence ? String(raw.new_evidence) : null;

    /* 확인된 unavailable → available 전환만 NEW 로 인정한다. */
    const isNew = newlyAvailable && status === "available" &&
      (previousStatus === "unavailable" || newEvidence === "confirmed_transition");

    if (newlyAvailable && !isNew) stats.newUnproven++;

    const pricingRaw = raw.pricing && typeof raw.pricing === "object" ? raw.pricing : {};

    return {
      row: {
        program,
        origin,
        destination,
        date,
        month: date.slice(0, 7),
        region: region || "",
        cabinKey,
        cabin,
        status,
        seatCount: null,
        newlyAvailable,
        isNew,
        previousStatus,
        firstCombined: raw.first_combined === true,
        collectedAt: raw.collected_at || null,
        sourceUpdatedAt: raw.source_updated_at || null,
        pricing: {
          status: String(pricingRaw.status || "unverified"),
          standard: Number.isInteger(pricingRaw.standard_miles) ? pricingRaw.standard_miles : null,
          discounted: Number.isInteger(pricingRaw.discounted_miles) ? pricingRaw.discounted_miles : null,
          promotion: pricingRaw.promotion || null
        }
      }
    };
  }

  function cacheKey(filter) {
    return `${filter.region || "*"}|${filter.month || "*"}|${filter.route?.origin || "*"}|${filter.route?.destination || "*"}|${filter.route?.both ? "both" : ""}`;
  }

  /**
   * 뷰에서 공통으로 쓰는 캐시된 로더.
   */
  async function data(filter = {}) {
    const key = cacheKey(filter);
    if (state.rowsKey === key && state.rows) {
      return { rows: state.rows, stats: state.stats };
    }

    /* 같은 조건을 동시에 부르면 한 번만 읽는다. */
    if (!state.rowsPending.has(key)) {
      state.rowsPending.set(key, loadRows(filter).finally(() => state.rowsPending.delete(key)));
    }
    const result = await state.rowsPending.get(key);
    state.rowsKey = key;
    state.rows = result.rows;
    state.stats = result.stats;
    return result;
  }

  /* 지도·달력·검색에서 쓰는 전체(모든 지역·월) 데이터 */
  function allData() {
    return data({});
  }

  /* 상단 '마지막 데이터 생성' 시각용 D1 조회 — 아주 가벼운 응답(요약 표 13행,
     엣지 캐시에 맞으면 세대 확인 1행)만 쓴다. 정적 스냅숏이 48시간 안이라
     getManifest() 가 D1 을 부르지 않아도, 상단 시각은 D1 의 최신 generated_at 을
     반영하기 위해 이 호출 하나만 따로 한다(같은 화면에서 한 번만).
     cache: "no-store" — 새로고침 때 브라우저 캐시에 남은 예전 시각을 쓰지 않는다. */
  function d1StampMeta() {
    if (!state.d1StampPromise) {
      state.d1StampPromise = fetchJson(API_ROOT + "manifest?view=stamp", "no-store")
        .then(payload => (payload && payload.ok === true)
          ? { generated_at: payload.generated_at || null }
          : null)
        .catch(() => null);
    }
    return state.d1StampPromise;
  }

  /** 두 시각 문자열 중 더 최근 것 — 파싱 불가면 첫 값을 그대로 둔다. */
  function laterStamp(a, b) {
    const ta = Date.parse(String(a || ""));
    const tb = Date.parse(String(b || ""));
    if (!Number.isFinite(ta)) return Number.isFinite(tb) ? b : (a || null);
    if (!Number.isFinite(tb)) return a || null;
    return tb > ta ? b : a;
  }

  async function manifestMeta() {
    const manifest = await getManifest();
    let generatedAt = manifest.generated_at || null;

    /* 정적 스냅숏을 읽고 있으면 D1 최신 시각과 비교해 더 최근 것으로 상단 시각을 올린다.
       ?data=static (정적만) 으로 열었을 때는 D1 을 부르지 않는다. */
    if (manifest.data_source !== "d1" && sourceOverride() !== "static" && !d1HoldUntil()) {
      const live = await d1StampMeta();
      if (live) generatedAt = laterStamp(generatedAt, live.generated_at);
    }

    const ageHours = hoursSince(generatedAt);
    const stale = ageHours !== null && ageHours > FRESH_HOURS;
    const todayMonth = todayKst().slice(0, 7);
    const activeFiles = manifest.files.filter(f => !f.month || f.month >= todayMonth);

    return {
      mode: manifest.mode,
      schemaVersion: manifest.schema_version,
      generatedAt,
      generatedLabel: fmtDateTime(generatedAt),
      ageHours,
      ageLabel: fmtAge(generatedAt),
      stale,
      regions: [...new Set(activeFiles.map(f => f.region).filter(Boolean))].sort(),
      months: [...new Set(activeFiles.map(f => f.month).filter(Boolean))].sort(),
      files: activeFiles,
      dataSource: manifest.data_source || "static",
      snapshot: manifest.snapshot || null,
      total: manifest.total || null,
      lastSuccess: manifest.last_success_at || null,
      lastError: manifest.last_error || null,
      sourceUpdatedAt: manifest.source_updated_at || null,
      sourceUpdatedLabel: fmtDateTime(manifest.source_updated_at || null),
      sourceUrl: manifest.source_url || null,
      collectionRoutes: manifest.collection && Array.isArray(manifest.collection.routes)
        ? manifest.collection.routes : null
    };
  }

  function isStaleRow(row, reference) {
    const stamp = row.collectedAt || row.sourceUpdatedAt;
    const h = hoursSince(stamp);
    if (h === null) return false;
    const ref = hoursSince(reference);
    if (ref !== null && h > ref + 6) return true;
    return h > FRESH_HOURS;
  }

  /* ------------------------------------------------------------- 공제량 */

  /**
   * 행의 공제량 상태 — 대한항공 공식 공제표 + 성수기 계산만 사용한다.
   * kind: official | no-chart
   */
  function priceOf(row) {
    const award = window.Air && Air.award;

    if (!award || typeof award.miles !== "function") {
      return { kind: "no-chart", cabin: null, region: null };
    }

    const result = award.miles(row.origin, row.destination, row.date, row.cabinKey);

    if (!result || result.state !== "ok") {
      return { kind: "no-chart", cabin: result ? result.cabin : null, region: result ? result.region : null };
    }

    return Object.assign({ kind: "official" }, result);
  }

  function payableMiles(row) {
    const price = priceOf(row);
    return price.kind === "official" ? price.miles : null;
  }

  /** 성수기/평수기 배지 (달력·카드·표 공통) */
  function seasonBadge(origin, date, options) {
    const award = window.Air && Air.award;
    if (!award || typeof award.seasonOf !== "function") return null;

    const season = award.seasonOf(date, origin);

    return el("span", {
      class: `badge ${season.peak ? "badge--peak" : "badge--offpeak"}`,
      title: season.peak
        ? "대한항공 성수기 기간에 포함되는 날짜입니다."
        : "대한항공 비수기(평수기) 기간입니다.",
      text: (options && options.long ? "" : "") + season.label
    });
  }

  function milesText(value) {
    return fmtMiles(value) || "—";
  }

  /* ------------------------------------------------------- 보너스 핫픽 */

  function hotpickBadge(row) {
    const award = window.Air && Air.award;
    if (!award || typeof award.hotpickAt !== "function") return null;

    const hit = award.hotpickAt(row.origin, row.destination, row.date, row.cabinKey);

    if (hit.state === "applies") {
      return el("span", {
        class: "badge badge--hotpick",
        title: `대한항공 보너스 핫픽 할인 대상 구간입니다. 편도 ${fmtMiles(hit.discount)} 할인.`,
        text: `핫픽 -${fmtMiles(hit.discount)}`
      });
    }

    if (hit.state === "excluded") {
      const labels = (hit.item && Array.isArray(hit.item.excluded) ? hit.item.excluded : [])
        .map(range => range.label).filter(Boolean);

      return el("span", {
        class: "badge badge--hotpick-off",
        title: `대한항공 공식 안내 기준 핫픽 출발 제외 기간(${labels.join(", ") || "12/23~1/4, 2/4~3/2"})에 들어가는 날짜입니다. 실제 할인 여부는 예매 화면의 초록색 할인 표시로 확인해야 합니다.`,
        text: "핫픽 제외 기간"
      });
    }

    return null;
  }

  /** 카드 가격 영역에 붙는 핫픽 안내(적용 시 실공제 + 편명 조건) */
  function hotpickNote(row) {
    const award = window.Air && Air.award;
    if (!award || typeof award.hotpickMiles !== "function") return null;

    const hit = award.hotpickMiles(row.origin, row.destination, row.date, row.cabinKey);
    if (!hit) return null;

    const flightNote = hit.flights && hit.flights.length
      ? `대상 편명 ${hit.flights.join("·")} 확인 필요`
      : "해당 노선 전편";

    return el("div", { class: "price-hotpick" }, [
      el("b", { text: `보너스 핫픽 시 ${fmtMiles(hit.miles)}` }),
      el("span", { text: ` (-${fmtMiles(hit.discount)}) · ${flightNote}` })
    ]);
  }

  /* --------------------------------------------------------------- 공항 */

  function airports() {
    if (state.airports) return Promise.resolve(state.airports);

    if (!state.airportPromise) {
      const award = window.Air && Air.award;

      const loadAward = award && typeof award.load === "function"
        ? award.load()
        : Promise.reject(new Error("AWARD_MODULE_MISSING"));

      state.airportPromise = loadAward.then(() => {
        const map = new Map();

        for (const entry of award.airports()) {
          if (entry.code === "CNX" || entry.code === "MEL") continue;
          map.set(entry.code, {
            code: entry.code,
            name: entry.name || entry.code,
            city: entry.city || "",
            english: entry.english || "",
            municipality: entry.municipality || "",
            region: entry.region || "",
            country: entry.country || "",
            aliases: entry.aliases || [],
            chart: entry.chart === true,
            lat: Number.isFinite(entry.lat) ? entry.lat : null,
            lon: Number.isFinite(entry.lon) ? entry.lon : null
          });
        }

        state.airports = map;
        return map;
      }).catch(error => {
        state.airportPromise = null;
        throw error;
      });
    }

    return state.airportPromise;
  }

  function routeCatalog() {
    const award = window.Air && Air.award;
    if (!award || typeof award.load !== "function") {
      return Promise.resolve({ routes: [], airports: [] });
    }

    return award.load().then(() => ({
      routes: award.airports()
        .filter(entry => entry.chart)
        .map(entry => ({ program: PROGRAM, origin: "ICN", destination: entry.code })),
      airports: award.airports()
    }));
  }

  function airport(code) {
    const award = window.Air && Air.award;

    if (award && typeof award.airport === "function") {
      const entry = award.airport(code);
      if (entry) return entry;
    }

    return state.airports ? state.airports.get(String(code || "").toUpperCase()) || null : null;
  }

  function airportLabel(code) {    const airport = state.airports && state.airports.get(code);
    if (!airport) return code;
    return `${airport.name} (${code})`;
  }

  function airportShort(code) {
    const airport = state.airports && state.airports.get(code);
    return airport ? airport.name : code;
  }

  /* 화면 공통 — 같은 노선 상세로 가는 링크. 검색·일등석·신규 카드가 모두 쓴다. */
  function routeHref(row) {
    return ROOT + "route/?" + new URLSearchParams({
      origin: row.origin,
      destination: row.destination,
      month: row.month
    }).toString();
  }

  /* flight-card 상단 — 노선 링크 + IATA 코드. 세 뷰에 복사되어 있던 같은 블록. */
  function routeHead(row) {
    return el("div", null, [
      el("a", {
        class: "flight-card__route",
        href: routeHref(row),
        text: `${airportShort(row.origin)} → ${airportShort(row.destination)}`
      }),
      el("span", { class: "flight-card__code", text: `${row.origin} → ${row.destination}` })
    ]);
  }

  function searchText(airport) {
    return [
      airport.code, airport.name, airport.english, airport.municipality, airport.region
    ].filter(Boolean).join(" ").toLowerCase();
  }

  /* ---------------------------------------------------------- URL 상태 */

  function params() {
    return new URLSearchParams(location.search);
  }

  function param(name, fallback = "") {
    return params().get(name) || fallback;
  }

  /**
   * 현재 필터 상태를 URL 에 반영한다. push=false 면 replaceState.
   */
  function setParams(values, push = false) {
    const url = new URL(location.href);

    for (const [key, value] of Object.entries(values)) {
      if (value === null || value === undefined || value === "" || value === "all") {
        url.searchParams.delete(key);
      } else {
        url.searchParams.set(key, String(value));
      }
    }

    if (url.href === location.href) return;

    if (push) history.pushState(null, "", url);
    else history.replaceState(null, "", url);

    syncNavLinks();
    renderHeaderUpdated();
  }

  /* 상단 메뉴 링크는 처음 만든 뒤에도 지금 고른 노선·월·등급을 따라가야 한다. */
  function syncNavLinks() {
    document.querySelectorAll?.(".air-nav a").forEach((link, index) => {
      if (NAV[index]) link.setAttribute("href", viewLink(NAV[index].href));
    });
  }

  /**
   * 다른 뷰로 이동할 때 현재 필터를 그대로 넘긴다.
   */
  function viewLink(path, extra = {}) {
    const url = new URL(ROOT + path, location.origin);
    const current = params();

    for (const [key, value] of current.entries()) {
      /* 페이지 번호는 화면별로 달라서 넘기지 않는다. */
      if (key === "page") continue;
      url.searchParams.set(key, value);
    }

    for (const [key, value] of Object.entries(extra)) {
      if (value === null || value === undefined || value === "") url.searchParams.delete(key);
      else url.searchParams.set(key, String(value));
    }

    return url.pathname + url.search;
  }

  function onPopState(handler) {
    window.addEventListener("popstate", () => handler(params()));
  }

  /* --------------------------------------------------------------- 화면 */

  function pageKey() {
    return document.body.dataset.airPage || "search";
  }

  async function renderHeaderUpdated() {
    const target = document.getElementById("air-updated");
    if (!target) return;

    try {
      const meta = await manifestMeta();

      target.replaceChildren();

      if (!meta.generatedAt) {
        target.append(el("span", { class: "air-dot" }), "데이터 갱신 시각 미확인");
        return;
      }

      const stale = meta.ageHours !== null && meta.ageHours > FRESH_HOURS;

      target.append(
        el("span", {
          class: `air-dot${stale ? " air-dot--stale" : ""}`,
          "aria-hidden": "true"
        }),
        /* 전체 파일을 만든 시각일 뿐이다. 노선별 조회 시각으로 읽히지 않게 구분해 적는다. */
        el("span", null, [
          "전체 데이터 파일 생성 ",
          el("strong", { text: meta.generatedLabel || "미확인" }),
          stale ? " · 오래된 데이터" : "",
          " · 노선마다 실제 조회 시각은 다릅니다",
          ...(d1HoldUntil() ? [el("span", {"data-d1-degraded": "", text: " · 저장된 조회 결과 표시 · 신규 조회 일시 지연"})] : [])
        ])
      );
    } catch {
      target.replaceChildren(
        el("span", { class: "air-dot air-dot--error", "aria-hidden": "true" }),
        "데이터 상태 확인 실패"
      );
    }
  }

  function mountChrome() {
    if (document.querySelector(".air-header")) return;

    const key = pageKey();

    const skip = el("a", { class: "skip-link", href: "#air-main", text: "본문으로 바로 가기" });
    document.body.prepend(skip);

    /* /hotel/과 동일한 상단: 왼쪽 배지+이름/부제, 오른쪽 탭(하위 메뉴) 한 줄 */
    const header = el("header", { class: "air-header" }, [
      el("div", { class: "air-header__inner" }, [
        el("a", { class: "air-logo", href: ROOT, "aria-label": "마일지도 홈" }, [
          el("span", { class: "air-logo__badge", "aria-hidden": "true", text: "✈" }),
          el("span", null, [
            el("b", { text: "마일지도" }),
            el("small", { text: "대한항공 보너스 좌석" })
          ])
        ]),
        el("div", { class: "air-header__links" }, [
          el("nav", { class: "air-nav", "aria-label": "주요 메뉴" },
            NAV.map(item => el("a", {
              href: viewLink(item.href),
              "aria-current": item.key === key ? "page" : null,
              text: item.label
            }))
          ),
          el("a", {
            class: "air-instagram", href: "https://www.instagram.com/cc071429/",
            target: "_blank", rel: "noopener noreferrer",
            "aria-label": "인스타그램 @cc071429 (새 창)", title: "인스타그램 @cc071429"
          }, [el("img", { src: "/assets/icons/instagram-glyph.svg", alt: "인스타그램 아이콘", width: 20, height: 20 })])
        ])
      ])
    ]);

    const main = document.getElementById("air-main");
    if (main) main.before(header);
    else document.body.prepend(header);

    const footer = el("footer", { class: "air-footer" }, [
      el("div", { class: "air-footer__inner" }, [
        el("div", null, [
          el("h2", { text: "마일지도 · 서비스 안내" }),
          el("p", null, [
            "마일지도는 대한항공 SKYPASS 국제선 보너스 좌석을 날짜별로 확인할 수 있게 ",
            "정리한 독립 서비스입니다. 대한항공 및 어떤 항공사와도 제휴 관계가 없으며, ",
            "공식 서비스가 아닙니다."
          ]),
          // 정적 푸터(.air-sitefoot)에 같은 면책 문구가 있는 페이지에서는 반복하지 않는다.
          document.querySelector(".air-sitefoot")
            ? null
            : el("p", null, "표시된 내용은 예약 가능 여부나 좌석을 보장하지 않습니다. 실제 발권 전 항공사 공식 채널에서 확인하세요.")
        ]),
        el("div", null, [
          el("h2", { text: "데이터 출처" }),
          el("ul", null, [
            el("li", null, [
              el("a", {
                href: KE_AWARD_URL, target: "_blank", rel: "noopener noreferrer",
                text: "대한항공 보너스 좌석 조회 ↗"
              })
            ]),
            el("li", null, [
              el("a", {
                href: KE_HOTPICK_URL, target: "_blank", rel: "noopener noreferrer",
                text: "대한항공 보너스 핫픽 ↗"
              })
            ]),
            el("li", { text: "공항 좌표: OurAirports (Public Domain)" }),
            el("li", { text: "노선 후보: 공공데이터 기반 운항 스케줄" })
          ])
        ]),
        el("div", null, [
          el("h2", { text: "약관·정책" }),
          el("ul", null, [
            el("li", null, [el("a", { href: ROOT + "guide/", text: "이용안내·FAQ" })]),
            el("li", null, [el("a", { href: ROOT + "guide/#terms", text: "이용조건" })]),
            el("li", null, [el("a", { href: "/privacy/", text: "개인정보처리방침" })]),
            el("li", null, [el("a", { href: "/contact/", text: "서비스 문의" })])
          ])
        ])
      ]),
      el("div", { class: "air-footer__bar" }, [
        el("span", { text: "© 2026 마일지도 · Everyday.zip" }),
        el("span", { text: "공식 조회 화면 수집 · 실제 예약 보장 아님 · 무제휴" })
      ])
    ]);

    document.body.append(footer);

    renderHeaderUpdated();
  }

  function autoMount() {
    mountChrome();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoMount, { once: true });
  } else {
    autoMount();
  }

  /* --------------------------------------------------------- 자동완성 */

  /**
   * 공항 자동완성 콤보박스.
   * container: .air-combo 요소, getItems: () => [{value,label,code,search}]
   */
  function combobox(container, options) {
    const input = container.querySelector("input");
    const list = el("ul", {
      class: "air-combo__list",
      role: "listbox",
      id: container.id + "-list",
      hidden: true
    });

    container.append(list);

    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-controls", list.id);

    let items = [];
    let active = -1;
    let selected = options.value || "";

    function labelFor(value) {
      if (!value) return "";
      const found = items.find(item => item.value === value);
      return found ? found.label : value;
    }

    function close() {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      active = -1;
    }

    function open() {
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }

    function filterItems() {
      const keyword = input.value.trim().toLowerCase();

      const base = options.includeEmpty !== false
        ? [{ value: "", label: options.emptyLabel || "전체", code: "" }, ...items]
        : items.slice();

      if (!keyword || keyword === labelFor(selected).toLowerCase()) {
        return base;
      }

      return base.filter(item =>
        !item.value ? false : item.search.includes(keyword) ||
          item.label.toLowerCase().includes(keyword)
      );
    }

    function paint() {
      const view = filterItems();

      list.replaceChildren();

      if (!view.length) {
        list.append(el("li", { class: "air-combo__empty", text: "일치하는 공항이 없습니다." }));
        open();
        return;
      }

      view.forEach((item, index) => {
        const li = el("li", {
          role: "option",
          id: `${list.id}-${index}`,
          "aria-selected": item.value === selected ? "true" : "false",
          class: index === active ? "is-active" : null
        }, [
          el("span", { text: item.label }),
          item.code ? el("span", { class: "air-combo__code", text: item.code }) : ""
        ]);

        li.addEventListener("mousedown", event => {
          event.preventDefault();
          choose(item);
        });

        list.append(li);
      });

      open();
    }

    function choose(item) {
      selected = item.value;
      input.value = item.value ? item.label : "";
      close();
      if (typeof options.onSelect === "function") options.onSelect(item.value);
    }

    function move(step) {
      const view = filterItems();
      if (!view.length) return;
      active = (active + step + view.length) % view.length;
      [...list.children].forEach((li, index) =>
        li.classList.toggle("is-active", index === active));
      const current = list.children[active];
      if (current) {
        input.setAttribute("aria-activedescendant", current.id);
        current.scrollIntoView({ block: "nearest" });
      }
    }

    input.addEventListener("input", () => {
      active = -1;
      paint();
    });

    input.addEventListener("focus", () => {
      input.select();
      paint();
    });

    input.addEventListener("keydown", event => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (list.hidden) paint();
        else move(1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        move(-1);
      } else if (event.key === "Enter") {
        const view = filterItems();
        if (!list.hidden && view.length) {
          event.preventDefault();
          choose(view[Math.max(0, active)] || view[0]);
        }
      } else if (event.key === "Escape") {
        close();
      }
    });

    input.addEventListener("blur", () => {
      setTimeout(() => {
        if (!container.contains(document.activeElement)) {
          /* 입력값이 남아 있으면 확정된 선택으로 되돌린다. */
          input.value = selected ? labelFor(selected) : "";
          close();
        }
      }, 120);
    });

    document.addEventListener("pointerdown", event => {
      if (!container.contains(event.target)) close();
    });

    return {
      setItems(next) {
        items = next;
        if (!selected) input.value = "";
        else input.value = labelFor(selected);
      },
      setValue(value) {
        selected = value || "";
        input.value = selected ? labelFor(selected) : "";
      },
      getValue() {
        return selected;
      }
    };
  }

  /* ---------------------------------------------------- 공항 자동완성 */

  /**
   * 공항 자동완성 입력란. 도시명·공항명·영문·IATA 코드를 모두 받는다.
   * 데이터가 없는 공항도 후보에 뜨고, 후보마다 좌석 데이터 유무를 정직하게 표시한다.
   */
  function airportCombo(container, options = {}) {
    const input = container.querySelector("input");
    const list = el("ul", {
      class: "air-combo__list",
      role: "listbox",
      id: container.id + "-list",
      hidden: true
    });

    container.append(list);

    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-controls", list.id);
    if (options.placeholder) input.setAttribute("placeholder", options.placeholder);

    let selected = options.value || "";
    let view = [];
    let active = -1;

    function labelOf(code) {
      const airport = state.airports && state.airports.get(code);
      return airport ? `${airport.name} (${code})` : (code || "");
    }

    function liveCodes() {
      return window.Air && Air.award && Air.award.hasLive ? Air.award.hasLive : () => false;
    }

    function popular() {
      const award = window.Air && Air.award;
      if (!award) return [];

      const live = award.airports().filter(entry => award.hasLive(entry.code));
      const korea = award.airports().filter(entry => ["ICN", "GMP"].includes(entry.code));
      const charted = award.airports().filter(entry => entry.chart);

      const seen = new Set();
      const out = [];

      for (const entry of [...live, ...korea, ...charted]) {
        if (seen.has(entry.code)) continue;
        seen.add(entry.code);
        out.push(entry);
      }

      return out;
    }

    function candidates(keyword) {
      const award = window.Air && Air.award;
      if (!award) return [];

      const keywordTrimmed = keyword.trim();

      if (!keywordTrimmed || keywordTrimmed === labelOf(selected)) return popular();
      return award.search(keywordTrimmed, 8);
    }

    function open() {
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }

    function close() {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      active = -1;
    }

    function paint() {
      view = candidates(input.value);
      list.replaceChildren();

      if (!view.length) {
        list.append(el("li", {
          class: "air-combo__empty",
          text: "일치하는 공항이 없습니다. 도시명·공항명·코드(ICN)로 다시 입력해 보세요."
        }));
        open();
        return;
      }

      const hasLive = liveCodes();

      view.forEach((entry, index) => {
        const live = hasLive(entry.code);

        const title = el("strong", { text: entry.name });
        const sub = [entry.english || entry.municipality, entry.region]
          .filter(Boolean).join(" · ");

        const li = el("li", {
          role: "option",
          id: `${list.id}-${index}`,
          "aria-selected": entry.code === selected ? "true" : "false",
          class: index === active ? "is-active" : null
        }, [
          el("span", { class: "air-combo__body" }, [
            title,
            sub ? el("small", { text: sub }) : null
          ]),
          el("span", { class: "air-combo__meta" }, [
            el("span", { class: "air-combo__code", text: entry.code }),
            el("span", {
              class: `air-combo__tag ${live ? "is-live" : "is-idle"}`,
              title: live
                ? "이 공항이 포함된 노선의 좌석 데이터가 수집되어 있습니다."
                : "이 공항의 좌석 데이터는 아직 수집되지 않았습니다. 공제표 기준 마일리지는 확인할 수 있습니다.",
              text: live ? "좌석 데이터" : "미수집"
            })
          ])
        ]);

        li.addEventListener("mousedown", event => {
          event.preventDefault();
          choose(entry);
        });

        list.append(li);
      });

      open();
    }

    function choose(entry) {
      selected = entry.code;
      input.value = labelOf(entry.code);
      close();
      if (typeof options.onSelect === "function") options.onSelect(entry.code);
    }

    function move(step) {
      if (!view.length) return;
      active = (active + step + view.length) % view.length;

      [...list.children].forEach((li, index) =>
        li.classList.toggle("is-active", index === active));

      const current = list.children[active];
      if (current) {
        input.setAttribute("aria-activedescendant", current.id);
        current.scrollIntoView({ block: "nearest" });
      }
    }

    input.addEventListener("input", () => {
      active = -1;
      paint();
    });

    input.addEventListener("focus", () => {
      paint();
    });

    input.addEventListener("keydown", event => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (list.hidden) paint();
        else move(1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        move(-1);
      } else if (event.key === "Enter") {
        if (!list.hidden && view.length) {
          event.preventDefault();
          choose(view[Math.max(0, active)] || view[0]);
        }
      } else if (event.key === "Escape") {
        close();
      }
    });

    input.addEventListener("blur", () => {
      setTimeout(() => {
        if (!container.contains(document.activeElement)) {
          input.value = selected ? labelOf(selected) : "";
          close();
        }
      }, 120);
    });

    document.addEventListener("pointerdown", event => {
      if (!container.contains(event.target)) close();
    });

    if (selected) input.value = labelOf(selected);

    return {
      setValue(code) {
        selected = code || "";
        input.value = selected ? labelOf(selected) : "";
      },
      getValue() {
        return selected;
      }
    };
  }

  /* ----------------------------------------------------- 상태 배지 등 */

  function statusBadge(row, meta) {
    const stale = meta && isStaleRow(row, meta.generatedAt);

    if (row.isNew) {
      return el("span", { class: "badge badge--new", text: "NEW" });
    }

    if (row.status === "available") {
      return el("span", { class: "badge badge--available", text: STATUS_LABEL.available });
    }

    if (row.status === "unavailable") {
      return el("span", {
        class: `badge badge--unavailable${stale ? " badge--stale" : ""}`,
        text: stale ? "좌석 없음 · 오래됨" : STATUS_LABEL.unavailable
      });
    }

    return el("span", {
      class: "badge badge--unknown",
      text: "미조회",
      title: "이 날짜는 아직 조회된 기록이 없습니다. 좌석 없음과 다릅니다."
    });
  }

  function cabinChip(cabinKey) {
    const cabin = CABIN_BY_KEY.get(cabinKey);
    if (!cabin) return null;

    return el("span", { class: `cabin-chip ${cabin.cls}` }, [
      el("span", { class: "cabin-chip__l", text: cabin.letter }),
      el("span", { text: cabin.short })
    ]);
  }

  function priceNode(row) {
    const price = priceOf(row);

    if (price.kind !== "official") {
      return el("div", { class: "flight-card__price" }, [
        el("strong", { text: "공제 구간 확인 중", class: "price-estimate" }),
        el("small", { text: "이 노선은 대한항공 공식 공제표에 아직 표기되어 있지 않습니다." })
      ]);
    }

    const otherLabel = price.season.peak ? "평수기" : "성수기";
    const otherMiles = price.season.peak ? price.offpeak : price.peak;

    return el("div", { class: "flight-card__price" }, [
      el("strong", { text: milesText(price.miles) }),
      el("small", { text: `${price.season.label} 적용 · ${otherLabel} ${milesText(otherMiles)}` }),
      el("small", { class: "price-sub", text: "편도 공제량 · 세금·유류할증료 별도" }),
      hotpickNote(row)
    ]);
  }

  function emptyState(title, description, actions) {
    return el("div", { class: "air-empty" }, [
      el("strong", { text: title }),
      description ? el("p", { text: description }) : null,
      actions ? el("div", { class: "air-empty__actions" }, actions) : null
    ]);
  }

  /** 파일을 읽지 못했을 때 — '좌석 없음'과 섞이지 않게 실패라고 적고 다시 시도할 길을 준다. */
  function loadFailedState() {
    const retry = el("button", { type: "button", class: "air-btn air-btn--sm", text: "다시 불러오기" });
    retry.addEventListener("click", () => location.reload());
    return emptyState("좌석 데이터를 불러오지 못했습니다",
      "불러오기에 실패한 것이며 좌석이 없다는 뜻이 아닙니다. 잠시 후 다시 시도하거나 대한항공에서 확인해 주세요.", [
        retry,
        el("a", { class: "air-btn air-btn--ghost air-btn--sm", href: KE_AWARD_URL,
          target: "_blank", rel: "noopener noreferrer", text: "대한항공 공식 조회 ↗" })
      ]);
  }

  /* ----------------------------------------- 저장된 행으로만 만드는 탐색 도구 */

  /** 노선·월·등급의 날짜 수. known 이 0이면 '좌석 없음'이 아니라 '미조회'다. */
  function seatDays(rows, { origin, destination, month, cabin }) {
    const known = new Set();
    const available = new Set();
    for (const row of rows || []) {
      if (row.origin !== origin || row.destination !== destination || row.status === "unknown") continue;
      if ((month && row.month !== month) || (cabin && row.cabinKey !== cabin)) continue;
      known.add(row.date);
      if (row.status === "available") available.add(row.date);
    }
    return { known: known.size, available: available.size };
  }

  function seatDaysText({ known, available }) {
    if (!known) return "미조회";
    return available ? `좌석 ${available}일` : "좌석 없음";
  }

  /** 가는 편·오는 편 전환. 한국 출발을 항상 '가는 편'에 두어 눌러도 자리가 바뀌지 않는다. */
  function directionTabs({ origin, destination, month, cabin, rows, onSelect }) {
    const korea = code => code === "ICN" || code === "GMP";
    const reversed = korea(destination) && !korea(origin);
    const legs = reversed ? [[destination, origin], [origin, destination]] : [[origin, destination], [destination, origin]];

    return el("div", { class: "air-dir", role: "group", "aria-label": "가는 편·오는 편 전환" },
      legs.map(([from, to], index) => {
        const current = from === origin;
        const button = el("button", {
          type: "button", "aria-pressed": String(current), dataset: { focusKey: `dir:${index}` }
        }, [
          el("b", { text: index ? "오는 편" : "가는 편" }),
          el("span", { text: `${from} → ${to}` }),
          el("small", { text: seatDaysText(seatDays(rows, { origin: from, destination: to, month, cabin })) })
        ]);
        button.addEventListener("click", () => { if (!current) onSelect(from, to); });
        return button;
      }));
  }

  /* 두 화면 공통: 노선·월 전체 자동 갱신 — 최근 12시간 안에 확인하지 않은 범위만 요청. 수동 요청 버튼 없음. */
  const REFRESH = { pollMs: 20000, pollTries: 9, sessionTtlMs: 2 * 3600000, freshnessHours: 12 };
  /* KST(서머타임 없는 UTC+9) 달력 날짜 — 화면 날짜 표시와 지난 날짜 제외에 사용한다. */
  function kstDateValue(value) {
    const at = typeof value === "number" ? value : Date.parse(String(value || ""));
    if (!Number.isFinite(at)) return null;
    return new Date(at + 9 * 3600000).toISOString().slice(0, 10);
  }
  const refreshMemory = new Map();
  const refreshKey = scope => `${scope.origin}-${scope.destination}-${scope.month}`;
  /* 관리자 예외 토큰은 브라우저에 두지 않는다(2026-12-15 리뷰 반영).
     레이트 리밋 우회는 `x-air-admin-token` / `Authorization: Bearer $AIR_ADMIN_TOKEN` 으로
     서버에 직접 요청할 때(터미널·스크립트)만 쓴다. 브라우저 localStorage 에 토큰을 넣지 않으므로
     공용 PC·XSS 로 토큰이 새거나, 적재 토큰이 브라우저에 남는 일이 없다. */
  function refreshStored(key) {
    try { return Number(localStorage.getItem(key)) || 0; } catch (error) { return 0; }
  }
  function refreshStore(key, value) {
    try { localStorage.setItem(key, String(value)); } catch (error) { /* 서버에서도 중복을 검사한다. */ }
  }
  function refreshChecked(scope, value) {
    const at = Date.parse(value || "");
    if (Number.isFinite(at) && at <= Date.now() + 60000) refreshStore("air-checked:" + refreshKey(scope), at);
  }
  function refreshQuotaUntil() {
    const at = refreshStored("air-refresh-quota-until");
    return Math.max(at > Date.now() ? at : 0, d1HoldUntil());
  }
  /* 방문자 레이트 리밋(10분 2건·하루 10건)에 걸린 뒤 서버가 알려 준 재요청 가능 시각. */
  let rateLimitDeadline = 0;
  function refreshRateLimitedUntil() {
    const at = Math.max(rateLimitDeadline, refreshStored("air-refresh-rate-limited-until"));
    return at > Date.now() ? at : 0;
  }
  function refreshRateLimitedMessage(until) {
    const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60000));
    return `잠시 후 다시 요청해 주세요 (10분 2건 · 하루 10건 제한) · 약 ${minutes}분 후 다시 요청할 수 있습니다`;
  }
  function refreshFreshness(rows, origin, destination, month) {
    let latest = null; let count = 0;
    for (const row of rows || []) {
      if (row.origin !== origin || row.destination !== destination || row.month !== month) continue;
      count += 1;
      const at = Date.parse(row.collectedAt || "");
      if (Number.isFinite(at) && (latest === null || at > latest)) latest = at;
    }
    const checked = refreshStored("air-checked:" + refreshKey({origin, destination, month}));
    if (checked > 0 && checked <= Date.now() + 60000 && (latest === null || checked > latest)) latest = checked;
    const hours = latest === null ? null : (Date.now() - latest) / 36e5;
    const today = kstDateValue(Date.now());
    return { rows: count, collectedAt: latest === null ? null : new Date(latest).toISOString(), hours,
      fresh: hours !== null && hours < REFRESH.freshnessHours, freshDate: latest === null ? null : kstDateValue(latest), today };
  }
  async function refreshResponse(response) {
    const payload = (await response.json().catch(() => null)) || {};
    if (response.status === 429 || payload.status === "rate_limited") {
      const error = new Error("HTTP 429");
      error.code = "RATE_LIMITED";
      const retryAfter = Number(payload.retry_after_seconds) || Number(response.headers?.get?.("Retry-After"));
      error.retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 600;
      error.limitWindow = payload.limit_window || "10m";
      rateLimitDeadline = Math.max(refreshRateLimitedUntil(), Date.now() + error.retryAfterSeconds * 1000);
      refreshStore("air-refresh-rate-limited-until", rateLimitDeadline);
      throw error;
    }
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      if (/daily row (read|write) limit/.test(String(payload.detail || payload.message || ""))) {
        error.code = "DAILY_QUOTA";
        const reset = new Date(); reset.setUTCDate(reset.getUTCDate() + 1); reset.setUTCHours(0, 0, 0, 0);
        refreshStore("air-refresh-quota-until", reset.getTime());
      }
      throw error;
    }
    return payload;
  }
  async function refreshPost(scope) {
    const headers = { "Content-Type": "application/json" };
    return refreshResponse(await fetchD1(API_ROOT + "refresh-request", { method: "POST",
      headers, body: JSON.stringify(scope), cache: "no-store" }));
  }
  async function refreshGet(scope) {
    return refreshResponse(await fetchD1(API_ROOT + "refresh-request?" + new URLSearchParams(scope), { cache: "no-store" }));
  }
  function refreshBar(options) {
    const scope = {origin: String(options.origin || "").toUpperCase(),
      destination: String(options.destination || "").toUpperCase(), month: String(options.month || "")};
    if (!/^[A-Z]{3}$/.test(scope.origin) || !/^[A-Z]{3}$/.test(scope.destination) || !/^\d{4}-\d{2}$/.test(scope.month)) return null;
    const key = refreshKey(scope);
    const dot = el("span", {class: "air-refresh__dot", "aria-hidden": "true"});
    const text = el("span", {class: "air-refresh__text"});
    const bar = el("div", {class: "air-refresh", role: "status", "aria-live": "polite"}, [dot, text]);
    let timer = null; let tries = 0; let requestedItem = null;
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    function paint() {
      const info = refreshFreshness(options.rows, scope.origin, scope.destination, scope.month);
      const saved = refreshMemory.get(key) || {};
      /* 첫 줄은 '지금 보이는 결과가 언제 것인지', 둘째 줄은 '새 조회가 어떻게 됐는지'만 말한다. */
      const known = seatDays(options.rows, scope).known > 0;
      const stamp = known && info.collectedAt
        ? `${info.fresh ? "최근 조회 결과" : "이전 조회 결과"} · ${fmtDateTime(info.collectedAt)} (${fmtAge(info.collectedAt)})`
        : info.collectedAt
          ? `미조회 · 좌석 상태가 확인되지 않았습니다 (${fmtDateTime(info.collectedAt)} 시도)`
          : "미조회 · 아직 확인한 좌석 정보가 없습니다";
      const kept = known ? "이전 조회 정보를 표시합니다" : "표시할 조회 기록이 없습니다";
      let state = known ? "stale" : "missing"; let message;
      if (d1HoldUntil()) { state = "limited"; message = `신규 조회 일시 지연 · ${kept}`; }
      else if (info.fresh) { state = known ? "fresh" : "missing"; message = "12시간 내 조회 완료"; }
      else if (refreshQuotaUntil() || saved.status === "quota") { state = "limited"; message = `갱신 보류 · 자동 갱신이 지연되어 ${kept}`; }
      else if (saved.status === "processing" || (saved.item && saved.item.status === "processing")) { state = "processing"; message = "갱신 중 · 최신 좌석 확인 중"; }
      else if (["queued", "deduped", "pending"].includes(saved.status)) { state = "queued"; message = "갱신 대기 · 조회 요청이 접수됐어요. 순서대로 처리해 시간이 걸릴 수 있어요."; }
      else if (saved.status === "done") { state = "done"; message = "월 전체 최신 좌석 확인이 완료되었습니다"; }
      else if (refreshRateLimitedUntil()) { state = "limited"; message = refreshRateLimitedMessage(refreshRateLimitedUntil()); }
      else if (saved.status === "rate_limited") { state = "limited"; message = "잠시 후 다시 요청해 주세요 (10분 2건 · 하루 10건 제한)"; }
      else if (["failed", "failed_cooldown", "error", "daily_limit_reached"].includes(saved.status)) { state = "failed"; message = `갱신 실패 · 새로 확인하지 못해 ${kept}. 좌석이 없다는 뜻이 아닙니다.`; }
      else if (saved.status === "submitting") { state = "processing"; message = "최신 좌석 확인을 요청하고 있습니다"; }
      else message = options.idleNote || "조회 시 12시간 지난 노선만 자동 갱신";
      bar.dataset.state = state; dot.dataset.state = state;
      text.textContent = `${stamp}\n${airportShort(scope.origin)} → ${airportShort(scope.destination)} ${fmtMonth(scope.month)} · ${message}`;
    }
    function remember(payload) {
      if (!payload || payload.ok !== true) throw new Error("REFRESH_FAILED");
      refreshMemory.set(key, {status: payload.status, item: payload.item || null, fresh: payload.fresh || null});
      if (payload.fresh && payload.fresh.fresh) refreshChecked(scope, payload.fresh.collected_at);
      // A done item can be a cache skip. Only the server observation advances freshness.
      if (["queued", "deduped", "pending", "processing"].includes(payload.status)) refreshStore("air-requested:" + key, Date.now());
      paint();
      return payload;
    }
    function failed(error) {
      stop();
      const status = error.code === "DAILY_QUOTA" ? "quota" : error.code === "RATE_LIMITED" ? "rate_limited" : "error";
      refreshMemory.set(key, {status}); paint();
    }
    function poll() {
      if (timer) return;
      timer = setInterval(async () => {
        if (++tries > REFRESH.pollTries || refreshQuotaUntil()) { stop(); paint(); return; }
        try {
          const payload = remember(await refreshGet(scope));
          if (!["pending", "processing"].includes(payload.status)) stop();
          if (payload.status === "done") {
            if (bar.isConnected && requestedItem?.id != null && requestedItem.id === payload.item?.id) {
              options.onRequestedComplete?.(scope, requestedItem.requested_at);
            }
            location.reload();
          }
        } catch (error) {
          if (error.code === "DAILY_QUOTA") failed(error);
          // The accepted queue item remains valid across transient status errors.
          else if (tries >= REFRESH.pollTries) stop();
        }
      }, REFRESH.pollMs);
    }
    async function ask() {
      if (refreshFreshness(options.rows, scope.origin, scope.destination, scope.month).fresh || refreshQuotaUntil() || refreshRateLimitedUntil()) { paint(); return; }
      const saved = refreshMemory.get(key);
      if (saved && ["submitting", "queued", "deduped", "pending", "processing"].includes(saved.status)) return;
      refreshMemory.set(key, {status: "submitting"}); paint();
      try {
        const payload = remember(await refreshPost(scope));
        if (payload.status === "queued") requestedItem = payload.item || null;
        if (["queued", "deduped", "pending", "processing"].includes(payload.status)) poll();
      } catch (error) { failed(error); }
    }
    paint();
    if (!refreshFreshness(options.rows, scope.origin, scope.destination, scope.month).fresh && !refreshQuotaUntil()) {
      let saved = refreshMemory.get(key);
      if (saved && ["error", "quota", "rate_limited"].includes(saved.status)) { refreshMemory.delete(key); saved = null; }
      if (saved && ["queued", "deduped", "pending", "processing"].includes(saved.status)) poll();
      else if (!saved && options.auto !== false && !refreshRateLimitedUntil()) {
        if (Date.now() - refreshStored("air-requested:" + key) > REFRESH.sessionTtlMs) ask();
        else refreshGet(scope).then(remember).then(payload => {
          if (["pending", "processing"].includes(payload.status)) poll();
          else if (payload.status === "none") ask();
        }).catch(failed);
      }
    }
    return bar;
  }

  /* ------------------------------------------------------------- 공개 API */

  window.Air = {
    ROOT, DATA_ROOT, API_ROOT, FRESH_HOURS, PROGRAM, PROGRAM_LABEL,
    KE_AWARD_URL, KE_HOTPICK_URL, liveSeatUrl, liveSeatLink,
    CABINS, CABIN_BY_KEY, CABIN_BY_LETTER, NAV, REGION_LABEL,
    el, fmtMiles, fmtDate, fmtMonth, fmtDateTime, fmtAge, hoursSince, todayKst,
    getManifest, loadRows, data, allData, savedMonth, manifestMeta, isStaleRow, safePath, fetchJson,
    priceOf, payableMiles, statusBadge, cabinChip, priceNode, emptyState, loadFailedState,
    seatDays, seatDaysText, directionTabs,
    seasonBadge, milesText, hotpickBadge, hotpickNote,
    airports, routeCatalog, airportLabel, airportShort, searchText, airport, routeHref, routeHead,
    params, param, setParams, viewLink, onPopState,
    mountChrome, combobox, airportCombo, pageKey, renderHeaderUpdated,
    refreshBar, refreshFreshness, refreshPost, refreshGet,
    regionLabel(region) { return REGION_LABEL[region] || region; },
    /* 지금 읽고 있는 데이터 출처("d1" | "static" | null) — 점검·디버그용 */
    dataSource() { return state.source; },
    statusLabel(status) { return STATUS_LABEL[status] || status; }
  };
})();
