/* 마일지도 AIR — 공식 공제표·성수기 계산 + 공항 사전 (award)
   - data/award-chart.json : 대한항공 공식 보너스 공제표(권역·등급별 평수기/성수기) + 직항 노선표
   - data/peak-season.json : 2026~2027 성수기 기간
   - data/airports.json    : 자동완성용 공항 사전(한글·영문·도시·IATA 별칭)
   화면은 이 모듈이 계산한 값만 표시한다. 추정·임의 계산은 하지 않는다. */
(() => {
  "use strict";

  const AWARD_URL = "/air/data/award-chart.json";
  const PEAK_URL = "/air/data/peak-season.json";
  const AIRPORTS_URL = "/air/data/airports.json";
  const HOTPICK_URL = "/air/data/bonus-hotpick.json";

  const PEAK_KEY_DEFAULT = "국제선_미주출발외";
  const PEAK_KEY_AMERICAS = "국제선_미주출발";

  const CABIN_LETTER = { business: "P", first: "F" };

  const state = {
    chart: null,
    peak: null,
    airports: null,
    hotpick: null,
    hotpickMap: new Map(),
    hotpickEntries: new Map(),
    byCode: new Map(),
    routeMap: new Map(),
    americas: new Set(),
    liveCodes: new Set(),
    loading: null
  };

  async function fetchJson(url) {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
    return response.json();
  }

  function norm(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[\s.,()'’\-_/]/g, "");
  }

  function load() {
    if (state.chart && state.peak && state.airports && state.hotpick) return Promise.resolve(state);
    if (state.loading) return state.loading;

    state.loading = Promise.all([
      fetchJson(AWARD_URL).catch(error => {
        console.warn("AIR: award chart unavailable", error);
        return { regions: [], routes: [], pending: [] };
      }),
      fetchJson(PEAK_URL).catch(error => {
        console.warn("AIR: peak season unavailable", error);
        return { periods: {} };
      }),
      fetchJson(AIRPORTS_URL).catch(error => {
        console.warn("AIR: airport dictionary unavailable", error);
        return { airports: [] };
      }),
      fetchJson(HOTPICK_URL).catch(error => {
        console.warn("AIR: bonus hotpick unavailable", error);
        return { regions: [], index: [], notes: [] };
      })
    ]).then(([chart, peak, airports, hotpick]) => {
      state.chart = chart;
      state.peak = peak;
      state.airports = airports.airports || [];
      state.hotpick = hotpick || { regions: [], index: [], notes: [] };

      state.hotpickMap = new Map();
      state.hotpickEntries = new Map();
      const addHotpickEntry = item => {
        const key = `${item.o}-${item.d}-${item.cabin}`;
        if (!state.hotpickMap.has(key)) state.hotpickMap.set(key, item);
        if (!state.hotpickEntries.has(key)) state.hotpickEntries.set(key, []);
        state.hotpickEntries.get(key).push(item);
      };
      for (const item of state.hotpick.index || []) {
        addHotpickEntry({ ...item, event: item.event || "hotpick" });
      }
      // 스페셜 이벤트도 노선·등급·기간 단위로 같은 계산에 넣는다(현재 공식 표는 일반석 전용).
      for (const event of state.hotpick.special_events || []) {
        for (const item of event.index || []) {
          addHotpickEntry({ ...item, event: event.id, eventTitle: event.title || event.id });
        }
      }

      for (const airport of state.airports) {
        state.byCode.set(airport.code, airport);
      }

      for (const route of chart.routes || []) {
        const record = {
          origin: route.o,
          destination: route.d,
          region: route.region,
          miles: route.miles || {}
        };
        state.routeMap.set(`${route.o}-${route.d}`, record);
        if (!state.routeMap.has(`${route.d}-${route.o}`)) {
          state.routeMap.set(`${route.d}-${route.o}`, record);
        }
        if (route.region === "북미") state.americas.add(route.d);
      }

      state.loading = null;
      return state;
    }).catch(error => {
      state.loading = null;
      throw error;
    });

    return state.loading;
  }

  /* ------------------------------------------------------------- 공항 사전 */

  function airport(code) {
    return state.byCode.get(String(code || "").toUpperCase()) || null;
  }

  function allAirports() {
    return state.airports.slice();
  }

  function hasLive(code) {
    return state.liveCodes.has(String(code || "").toUpperCase());
  }

  function setLiveRoutes(codes) {
    state.liveCodes = new Set((codes || []).map(code => String(code).toUpperCase()));
  }

  function score(airportEntry, keyword) {
    const code = airportEntry.code.toLowerCase();
    const name = norm(airportEntry.name);
    const city = norm(airportEntry.city);
    const english = norm(airportEntry.english);
    const municipality = norm(airportEntry.municipality);
    const aliases = (airportEntry.aliases || []).map(norm);

    if (code === keyword) return 1000;
    if (city === keyword) return 940;
    if (aliases.includes(keyword)) return 900;
    if (name === keyword) return 880;
    if (name.startsWith(keyword)) return 820;
    if (city.startsWith(keyword)) return 800;
    if (aliases.some(alias => alias.startsWith(keyword))) return 780;
    if (code.startsWith(keyword)) return 760;
    if (english.startsWith(keyword)) return 720;
    if (municipality.startsWith(keyword)) return 700;
    if (name.includes(keyword)) return 620;
    if (aliases.some(alias => alias.includes(keyword))) return 580;
    if (english.includes(keyword) || municipality.includes(keyword)) return 520;
    if (code.includes(keyword)) return 480;
    return 0;
  }

  function search(keyword, limit = 8) {
    const q = norm(keyword);
    if (!q) return [];

    return state.airports
      .map(entry => {
        const value = score(entry, q);
        return value ? { entry, value } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.value - a.value ||
        Number(hasLive(b.entry.code)) - Number(hasLive(a.entry.code)) ||
        Number(b.entry.chart) - Number(a.entry.chart) ||
        String(a.entry.name).localeCompare(String(b.entry.name), "ko"))
      .slice(0, limit)
      .map(hit => hit.entry);
  }

  /* ------------------------------------------------------------- 공제표 */

  function route(origin, destination) {
    const o = String(origin || "").toUpperCase();
    const d = String(destination || "").toUpperCase();
    if (!o || !d || o === d) return null;
    return state.routeMap.get(`${o}-${d}`) || null;
  }

  function isAmericasOrigin(origin) {
    const airportEntry = airport(origin);
    if (!airportEntry) return false;
    return state.americas.has(airportEntry.code) || airportEntry.country === "US" || airportEntry.country === "CA";
  }

  function peakKey(origin) {
    return isAmericasOrigin(origin) ? PEAK_KEY_AMERICAS : PEAK_KEY_DEFAULT;
  }

  function dateParts(dateISO) {
    const match = String(dateISO || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    return { year: match[1], month: match[2], day: match[3], md: `${match[2]}-${match[3]}` };
  }

  function isPeak(dateISO, origin) {
    const parts = dateParts(dateISO);
    if (!parts) return false;

    const periods = state.peak &&
      state.peak.periods &&
      state.peak.periods[peakKey(origin)] &&
      state.peak.periods[peakKey(origin)][parts.year] &&
      state.peak.periods[peakKey(origin)][parts.year][String(Number(parts.month))];

    if (!Array.isArray(periods)) return false;

    return periods.some(range => {
      const [start, end] = String(range).split("~");
      if (!start || !end) return false;
      return parts.md >= start && parts.md <= end;
    });
  }

  function seasonOf(dateISO, origin) {
    const peak = isPeak(dateISO, origin);
    return { peak, key: peak ? "peak" : "offpeak", label: peak ? "성수기" : "평수기" };
  }

  /**
   * 노선·날짜·등급의 공식 공제 마일.
   * @returns {{state:'ok', miles:number, offpeak:number, peak:number, season:object, region:string, cabin:string}
   *          |{state:'no-chart', region:string|null, cabin:string}}
   */
  function miles(origin, destination, dateISO, cabinKey) {
    const letter = CABIN_LETTER[cabinKey] || String(cabinKey || "").toUpperCase();
    const record = route(origin, destination);

    if (!record) return { state: "no-chart", region: null, cabin: letter };

    const chart = record.miles && record.miles[letter];

    if (!Array.isArray(chart) || !Number.isInteger(chart[0])) {
      return { state: "no-chart", region: record.region, cabin: letter };
    }

    const season = seasonOf(dateISO, origin);

    return {
      state: "ok",
      region: record.region,
      cabin: letter,
      offpeak: chart[0],
      peak: chart[1],
      season,
      miles: season.peak ? chart[1] : chart[0]
    };
  }

  function regionTable() {
    return (state.chart && state.chart.regions ? state.chart.regions : []).filter(
      region => region.miles && Array.isArray(region.miles.P)
    );
  }

  function routes() {
    return (state.chart?.routes || []).map(({ o, d }) => ({ origin: o, destination: d }));
  }

  function pendingRoutes() {
    return state.chart && Array.isArray(state.chart.pending) ? state.chart.pending : [];
  }

  function peakPeriods(origin) {
    const key = peakKey(origin);
    const periods = state.peak && state.peak.periods ? state.peak.periods[key] : null;
    return { key, periods: periods || {} };
  }

  function peakPeriodsAll() {
    return state.peak && state.peak.periods ? state.peak.periods : {};
  }

  /* --------------------------------------------------------- 보너스 핫픽 */

  const KST_DATE = (() => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
    } catch (error) {
      return null;
    }
  })();

  /** 한국 시간 기준 오늘(YYYY-MM-DD). 구매 기간 판정에 쓴다. */
  function todayISO() {
    return KST_DATE ? KST_DATE.format(new Date()) : new Date().toISOString().slice(0, 10);
  }

  function hotpickKey(origin, destination, cabinKey) {
    return `${String(origin || "").toUpperCase()}-${String(destination || "").toUpperCase()}-${String(cabinKey || "").toLowerCase()}`;
  }

  /** 항목별 제외 기간. 일반 핫픽은 공통값을, 이벤트는 자기 값을 쓴다. */
  function entryExcluded(entry) {
    if (entry && Array.isArray(entry.excluded) && entry.excluded.length) return entry.excluded;
    if (entry && entry.event && entry.event !== "hotpick") return [];
    return (state.hotpick && state.hotpick.departure_window && state.hotpick.departure_window.excluded) || [];
  }

  /** MM-DD 범위 목록에 날짜가 들어가는지(연도를 넘는 구간 포함). 걸린 범위를 돌려준다. */
  function matchesExcluded(list, dateISO) {
    const parts = dateParts(dateISO);
    if (!parts || !Array.isArray(list)) return null;

    for (const range of list) {
      const start = String(range.start || "");
      const end = String(range.end || "");
      if (!start || !end) continue;
      const hit = start <= end
        ? parts.md >= start && parts.md <= end
        : parts.md >= start || parts.md <= end;
      if (hit) return range;
    }

    return null;
  }

  /** 후보 1건(노선·이벤트)을 탑승일 기준으로 판정한다. 구간·제외·구매 기간을 모두 본다. */
  function evaluateEntry(entry, day, today) {
    const base = {
      item: entry,
      event: entry.event || "hotpick",
      eventTitle: entry.eventTitle || null,
      discount: entry.discount_oneway,
      discountRound: entry.discount_round,
      flights: entry.flights || [],
      periodStart: entry.period_start || null,
      periodEnd: entry.period_end || null,
      purchaseStart: entry.purchase_start || null,
      purchaseEnd: entry.purchase_end || null,
      day
    };

    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || "")) return { ...base, state: "no-date" };
    if (entry.period_start && day < entry.period_start) return { ...base, state: "out-of-period" };
    if (entry.period_end && day > entry.period_end) return { ...base, state: "out-of-period" };

    const excluded = matchesExcluded(entryExcluded(entry), day);
    if (excluded) return { ...base, state: "excluded", excluded };

    if (today && entry.purchase_end && today > entry.purchase_end) return { ...base, state: "purchase-closed" };
    if (today && entry.purchase_start && today < entry.purchase_start) return { ...base, state: "purchase-closed" };

    return { ...base, state: "applies" };
  }

  /** 구간·등급의 핫픽 후보(일반 핫픽 + 스페셜 이벤트). */
  function hotpickCandidates(origin, destination, cabinKey) {
    return state.hotpickEntries.get(hotpickKey(origin, destination, cabinKey)) || [];
  }

  const HOTPICK_STATE_RANK = { applies: 4, excluded: 3, "purchase-closed": 2, "out-of-period": 1, "no-date": 0, none: -1 };

  /** 핫픽 할인 대상 여부. 이벤트가 겹치면 실제 적용되는 가장 큰 할인을 고른다. */
  function hotpickAt(origin, destination, dateISO, cabinKey) {
    const entries = hotpickCandidates(origin, destination, cabinKey);
    if (!entries.length) return { state: "none" };

    const day = String(dateISO || "").slice(0, 10);
    const today = todayISO();
    let best = null;

    for (const entry of entries) {
      const hit = evaluateEntry(entry, day, today);
      if (hit.state === "applies") {
        if (!best || best.state !== "applies" || (hit.discount || 0) > (best.discount || 0)) best = hit;
      } else if (!best || HOTPICK_STATE_RANK[hit.state] > HOTPICK_STATE_RANK[best.state]) {
        best = hit;
      }
    }

    return best || { state: "none" };
  }

  /** 공식 안내의 공통 출발 제외 기간(12/23~1/4, 2/4~3/2)에 드는지. */
  function hotpickExcluded(dateISO) {
    const ex = (state.hotpick && state.hotpick.departure_window && state.hotpick.departure_window.excluded) || [];
    return Boolean(matchesExcluded(ex, dateISO));
  }

  /** 노선별 출발 기간이 이미 끝났는지(표에서 ‘기간 종료’ 표시용). */
  function hotpickEnded(entry) {
    const end = entry && (entry.period_end || entry.periodEnd || (entry.period && entry.period.end));
    return Boolean(end && end < todayISO());
  }

  /** 노선·날짜·등급의 핫픽 적용 실공제 마일(편도). 대상이 아니면 null. */
  function hotpickMiles(origin, destination, dateISO, cabinKey) {
    const hit = hotpickAt(origin, destination, dateISO, cabinKey);
    if (hit.state !== "applies") return null;

    const base = miles(origin, destination, dateISO, cabinKey);
    if (base.state !== "ok") return null;

    return {
      base: base.miles,
      miles: Math.max(0, base.miles - hit.discount),
      discount: hit.discount,
      season: base.season,
      flights: hit.flights,
      item: hit.item
    };
  }

  /** 날짜와 무관하게 구간·등급의 핫픽 조건(기간·할인·편명)을 돌려준다. 대상이 아니면 null. */
  function hotpickFor(origin, destination, cabinKey) {
    const entries = hotpickCandidates(origin, destination, cabinKey);
    if (!entries.length) return null;

    const today = todayISO();
    const active = entries.filter(entry => {
      return !(entry.period_end && entry.period_end < today) &&
        !(entry.purchase_end && entry.purchase_end < today);
    });
    const pool = active.length ? active : entries;
    const item = pool.reduce((best, entry) => (entry.discount_oneway > (best.discount_oneway || 0) ? entry : best), pool[0]);

    return {
      event: item.event || "hotpick",
      discount_oneway: item.discount_oneway,
      discount_round: item.discount_round,
      flights: item.flights || [],
      all_flights: Boolean(item.all_flights),
      period_start: item.period_start,
      period_end: item.period_end,
      period_label: `${item.period_start} ~ ${item.period_end}`,
      purchase_start: item.purchase_start || null,
      purchase_end: item.purchase_end || null,
      excluded: entryExcluded(item).map(range => range.label || `${range.start}~${range.end}`),
      ended: hotpickEnded(item)
    };
  }

  function hotpickRegions() {
    return (state.hotpick && Array.isArray(state.hotpick.regions)) ? state.hotpick.regions : [];
  }

  function hotpickRegionsAll() {
    return hotpickRegions();
  }

  /** 일반 핫픽·스페셜 이벤트의 노선을 등급 기준으로 펼쳐 준다(계산기·표 공통). */
  function hotpickRouteList(cabinKey) {
    const cabin = cabinKey ? String(cabinKey).toLowerCase() : null;
    const out = [];

    for (const region of hotpickRegions()) {
      for (const group of region.cabins || []) {
        if (cabin && group.cabin !== cabin) continue;
        for (const route of group.routes || []) {
          out.push({
            ...route,
            cabin: group.cabin,
            region: region.key,
            regionLabel: region.label,
            chartRegion: region.chart_region || null,
            event: "hotpick",
            eventTitle: "보너스 핫픽",
            period_end: route.period ? route.period.end : null
          });
        }
      }
    }

    for (const event of hotpickSpecialEvents()) {
      for (const route of event.routes || []) {
        if (cabin && route.cabin !== cabin) continue;
        out.push({ ...route, event: event.id, eventTitle: event.title || event.id });
      }
    }

    return out;
  }

  function hotpickSpecialEvents() {
    const list = state.hotpick && Array.isArray(state.hotpick.special_events) ? state.hotpick.special_events : [];
    return list.map(event => ({
      ...event,
      routes: (event.regions || []).flatMap(region => (region.routes || []).map(route => ({
        ...route,
        region: region.key,
        regionLabel: region.label
      })))
    }));
  }

  function hotpickMeta() {
    const data = state.hotpick || {};
    return {
      source: data.source || null,
      purchase: data.purchase_period || null,
      window: data.departure_window || null,
      notes: data.notes || [],
      domestic: data.domestic || null,
      counts: data.counts || null,
      specialEvents: data.special_events || [],
      today: todayISO()
    };
  }

  function peakRule() {
    return state.peak ? state.peak.rule || "" : "";
  }

  function peakNote() {
    return state.peak ? state.peak.note || "" : "";
  }

  /** 오늘 이후 다가오는 성수기 구간(최대 count개) */
  function upcomingPeak(origin, fromISO, count = 3) {
    const start = dateParts(fromISO || new Date().toISOString().slice(0, 10));
    if (!start) return [];

    const table = peakPeriods(origin).periods;
    const result = [];

    for (const year of Object.keys(table).sort()) {
      for (const month of Object.keys(table[year]).sort((a, b) => Number(a) - Number(b))) {
        for (const range of table[year][month] || []) {
          const [a, b] = String(range).split("~");
          const startISO = `${year}-${a}`;
          const endISO = `${year}-${b}`;
          if (endISO < (fromISO || "").slice(0, 10)) continue;
          if (startISO < (fromISO || "").slice(0, 10) && endISO >= (fromISO || "").slice(0, 10)) {
            result.push({ start: (fromISO || "").slice(0, 10), end: endISO, ongoing: true });
          } else {
            result.push({ start: startISO, end: endISO, ongoing: false });
          }
        }
      }
    }

    return result.sort((a, b) => a.start.localeCompare(b.start)).slice(0, count);
  }

  const api = {
    load,
    ready: load,
    airport,
    airports: allAirports,
    search,
    hasLive,
    setLiveRoutes,
    route,
    miles,
    hotpickAt,
    hotpickFor,
    hotpickMiles,
    hotpickExcluded,
    hotpickRegions,
    hotpickRegionsAll,
    hotpickSpecialEvents,
    hotpickRouteList,
    hotpickEnded,
    hotpickMeta,
    todayISO,
    seasonOf,
    isPeak,
    peakKey,
    regionTable,
    routes,
    pendingRoutes,
    peakPeriods,
    peakPeriodsAll,
    peakRule,
    peakNote,
    upcomingPeak,
    CABIN_LETTER
  };

  /* app.js 가 먼저 로드되므로 Air 에 붙인다. */
  if (window.Air) window.Air.award = api;
  window.AirAward = api;
})();
