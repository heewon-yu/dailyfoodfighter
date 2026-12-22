/* 마일지도 AIR — 노선 지도 패널
   /air/calendar/ (`달력/지도`) 상단에서 쓰는 접기/펼치기 지도 패널이다.
   좌석 표시가 확인된 노선을 지도에 그리고, 노선·공항을 클릭하면
   같은 페이지 아래 달력의 출발지·도착지가 그 노선으로 바뀐다.
   (/air/map/ 은 /air/calendar/ 로 이동하므로 이 파일은 달력/지도 페이지에서만 쓰인다.) */
(() => {
  "use strict";

  const LEAFLET_CSS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
  const LEAFLET_JS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";

  const SELECTED_COLOR = "#0f2340";
  const ORIGINS = new Set(["ICN", "GMP"]);

  let leafletPromise = null;

  function loadLeaflet() {
    if (window.L) return Promise.resolve();

    if (leafletPromise) return leafletPromise;

    leafletPromise = new Promise((resolve, reject) => {
      if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
        document.head.append(Air.el("link", { rel: "stylesheet", href: LEAFLET_CSS }));
      }

      const script = Air.el("script", { src: LEAFLET_JS });
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        leafletPromise = null;
        reject(new Error("LEAFLET_LOAD_FAILED"));
      };
      document.head.append(script);
    });

    return leafletPromise;
  }

  /** 공항 좌표 사전 (award.js 의 공항 목록) */
  function coordinates() {
    const map = new Map();
    const award = window.Air && Air.award;
    const entries = award && typeof award.airports === "function" ? award.airports() : [];

    for (const entry of entries) {
      if (Number.isFinite(entry.lat) && Number.isFinite(entry.lon)) {
        map.set(entry.code, [entry.lat, entry.lon]);
      }
    }

    return map;
  }

  /** 전체 미래 기간 또는 선택 월의 한국 출발편만 집계한다. */
  function summarize(rows, month, cabin, collectionRoutes) {
    const routes = new Map();
    const today = Air.todayKst();
    function ensure(origin, destination) {
      if (!ORIGINS.has(origin) || !/^[A-Z]{3}$/.test(destination) || ORIGINS.has(destination)) return null;
      const key = origin + "-" + destination;
      if (!routes.has(key)) routes.set(key, {
        origin, destination, month, dates: [], checked: false, hasFirst: false, checkedMonths: new Set()
      });
      return routes.get(key);
    }
    for (const key of collectionRoutes || []) {
      const match = /^([A-Z]{3})-([A-Z]{3})$/.exec(String(key));
      if (match) ensure(match[1], match[2]);
    }
    for (const row of rows) {
      const route = ensure(row.origin, row.destination);
      if (!route || row.date < today || (month && row.month !== month) || (cabin && row.cabinKey !== cabin)) continue;
      if (row.status === "available" || row.status === "unavailable") {
        route.checked = true;
        route.checkedMonths.add(row.month);
      }
      if (row.status !== "available") continue;
      const existing = route.dates.find(entry => entry.date === row.date);
      if (existing) {
        if (!existing.letters.includes(row.cabin.letter)) existing.letters.push(row.cabin.letter);
      } else {
        route.dates.push({ date: row.date, letters: [row.cabin.letter] });
      }
      if (row.cabin.letter === "F") route.hasFirst = true;
    }
    for (const route of routes.values()) {
      route.dates.sort((a, b) => a.date.localeCompare(b.date));
      for (const entry of route.dates) entry.letters.sort();
      const first = route.dates.find(entry => entry.letters.includes("F")) || route.dates[0];
      route.previewMonth = month || (first && first.date.slice(0, 7)) || [...route.checkedMonths].sort()[0] || today.slice(0, 7);
    }
    return routes;
  }

  function routeColor(route) {
    return route.dates.length ? (route.hasFirst ? "#e11d48" : "#3478bc") :
      route.checked ? "#9ca3af" : "#d1a34d";
  }

  function routeRank(route) {
    return route.hasFirst ? 3 : route.dates.length ? 2 : route.checked ? 1 : 0;
  }

  function popupContent(route) {
    const wrapper = Air.el("div", { class: "air-map-popup" });

    wrapper.append(Air.el("strong", {
      text: `${Air.airportShort(route.origin)} → ${Air.airportShort(route.destination)}`
    }));

    wrapper.append(Air.el("div", {
      class: "air-map-popup__meta",
      text: `${route.origin} → ${route.destination} · ${route.dates.length ? `좌석 표시 ${route.dates.length}일${route.hasFirst ? ` (일등석 ${route.dates.filter(entry => entry.letters.includes("F")).length}일)` : ""}` : route.checked ? "조회된 좌석 표시 없음" : "미조회"}`
    }));

    const list = Air.el("ul");

    const previewDates = route.hasFirst ? [...route.dates].sort((a, b) => Number(b.letters.includes("F")) - Number(a.letters.includes("F")) || a.date.localeCompare(b.date)) : route.dates;
    for (const entry of previewDates.slice(0, 6)) {
      const season = Air.award ? Air.award.seasonOf(entry.date, route.origin) : null;
      list.append(Air.el("li", {
        text: `${Air.fmtDate(entry.date)} · ${entry.letters.join(" ")}${season && season.peak ? " · 성수기" : ""}`
      }));
    }

    if (route.dates.length > 6) {
      list.append(Air.el("li", { text: `외 ${route.dates.length - 6}일` }));
    }

    wrapper.append(list);

    wrapper.append(Air.el("a", {
      href: Air.ROOT + "route/?" + new URLSearchParams({
        origin: route.origin,
        destination: route.destination,
        month: route.previewMonth || ""
      }).toString(),
      text: "노선 상세 보기 →"
    }));

    return wrapper;
  }

  /**
   * 지도 패널을 host 안에 그린다.
   * @param {HTMLElement} host 패널을 붙일 컨테이너
   * @param {Object} options
   *   loadRows: () => Promise<전체 행 배열> — 지도를 펼칠 때 한 번 부른다
   *   getSelection: () => ({origin, destination, month, cabin}) — 현재 달력의 선택 노선
   *   onSelect: (route) => void — 지도에서 노선을 골랐을 때
   *   collapsed: 처음부터 접어 둘지
   */
  function mount(host, options) {
    const opts = options || {};
    let rows = [];

    let map = null;
    let layer = null;
    let coords = new Map();
    let layers = new Map();
    let groups = new Map();
    let fittedOnce = false;
    let started = false;
    let renderVersion = 0;
    let summary = null;
    let drawnScope = "";

    const bodyId = "air-map-body";

    const toggle = Air.el("button", {
      type: "button",
      class: "air-btn air-btn--ghost air-btn--sm air-map-card__toggle",
      "aria-expanded": "true",
      "aria-controls": bodyId,
      text: "지도 접기"
    });

    const head = Air.el("div", { class: "air-map-card__head" }, [
      Air.el("div", { class: "air-map-card__title" }, [
        Air.el("h2", { id: "air-map-title", text: "노선 지도" }),
        Air.el("p", {
          text: "인천·김포 출발 직항 노선 · 지도에서 고르면 위 달력이 바뀝니다"
        })
      ]),
      toggle
    ]);

    const status = Air.el("p", { class: "air-map-note", id: "air-map-status", text: "지도를 준비하는 중입니다." });

    const legend = Air.el("div", { class: "air-legend" }, [
      Air.el("span", null, [Air.el("i", { style: "background:#3478bc" }), "프레스티지 좌석 있음"]),
      Air.el("span", null, [Air.el("i", { style: "background:#e11d48" }), "일등석 좌석 포함"]),
      Air.el("span", null, [Air.el("i", { style: "background:#9ca3af" }), "조회된 좌석 없음"]),
      Air.el("span", null, [Air.el("i", { style: "background:#d1a34d" }), "미조회"])
    ]);

    const mapEl = Air.el("div", {
      id: "air-map",
      role: "application",
      "aria-label": "보너스 좌석 노선 지도"
    });

    const shell = Air.el("div", { class: "air-map-shell", id: "air-map-shell" }, [mapEl]);
    const body = Air.el("div", { class: "air-map-card__body", id: bodyId }, [shell, status, legend]);

    const panel = Air.el("section", { class: "air-map-card", "aria-labelledby": "air-map-title" }, [head, body]);

    host.append(panel);

    function selection() {
      return typeof opts.getSelection === "function" ? (opts.getSelection() || {}) : {};
    }

    function scopeKey() {
      const current = selection();
      return `${current.month || ""}|${current.cabin || ""}`;
    }

    function renderStatus() {
      if (!summary || !summary.total) {
        status.textContent = "지금은 좌석 표시가 확인된 노선이 없습니다. 위 달력에서 출발지·도착지를 직접 골라 주세요.";
        return;
      }

      const current = selection();
      const selected = ORIGINS.has(current.origin) && current.destination
        ? ` · 지금 보고 있는 노선 ${Air.airportShort(current.origin)} ${current.origin} → ${Air.airportShort(current.destination)} ${current.destination}`
        : "";
      const missing = summary.missing ? ` · 좌표 미등록 ${summary.missing}개` : "";

      status.textContent = `좌석 표시 노선 ${summary.available}개 / ${summary.shown}개 · ${current.month || "전체 기간"}${missing}${selected}`;
    }

    /** 지금 달력이 보고 있는 노선을 지도에서 강조한다. */
    function paintSelection() {
      const current = selection();

      for (const entry of layers.values()) {
        const isSelected = current.origin === entry.route.origin &&
          current.destination === entry.route.destination;

        entry.line.setStyle({
          color: isSelected ? SELECTED_COLOR : entry.color,
          weight: isSelected ? 4.5 : 2,
          opacity: isSelected ? .95 : .72,
          dashArray: isSelected ? "" : "5 5"
        });


      }

      for (const group of groups.values()) {
        const isSelected = group.routes.some(route => current.origin === route.origin && current.destination === route.destination);
        group.marker.setStyle({ radius: isSelected ? 9 : 7, weight: isSelected ? 3 : 2 });
        if (isSelected && typeof group.marker.bringToFront === "function") group.marker.bringToFront();
      }
      renderStatus();
    }

    function focusRoute(route) {
      if (!map) return;

      const from = coords.get(route.origin);
      const to = coords.get(route.destination);
      if (!from || !to) return;

      map.fitBounds([from, to], { padding: [40, 40], maxZoom: 5 });
    }

    function select(route) {
      if (typeof opts.onSelect === "function") opts.onSelect(route);
      paintSelection();
      focusRoute(route);
    }

    function draw() {
      if (!map || !layer) return;

      const token = ++renderVersion;
      const current = selection();
      const routes = summarize(rows, current.month, current.cabin, opts.collectionRoutes);
      drawnScope = scopeKey();

      if (token !== renderVersion) return;

      layer.clearLayers();
      layers = new Map();

      const bounds = [];
      groups = new Map();
      let missing = 0;

      for (const route of routes.values()) {
        const from = coords.get(route.origin);
        const to = coords.get(route.destination);

        if (!from || !to) { missing++; continue; }

        const color = routeColor(route);
        const line = L.polyline([from, to], {
          color, weight: 2, opacity: .72, dashArray: "5 5"
        }).addTo(layer);
        line.on("click", () => select(route));
        layers.set(`${route.origin}-${route.destination}`, { line, route, color });
        if (!groups.has(route.destination)) groups.set(route.destination, { to, routes: [] });
        groups.get(route.destination).routes.push(route);
        bounds.push(from, to);
      }

      // 출발 마커는 그리지 않는다. 공항별 하나의 도착 마커만 사용한다.
      for (const group of groups.values()) {
        const ranked = [...group.routes].sort((a, b) =>
          routeRank(b) - routeRank(a) || a.origin.localeCompare(b.origin));
        const preferred = ranked[0];
        const marker = L.circleMarker(group.to, {
          radius: 7, color: "#fff", weight: 2, fillColor: routeColor(preferred), fillOpacity: 1
        }).addTo(layer);
        group.marker = marker;
        if (ranked.length === 1) {
          marker.bindPopup(popupContent(preferred));
          marker.on("click", () => select(preferred));
        } else {
          const wrapper = Air.el("div", { class: "air-map-popup" });
          for (const route of ranked) {
            const detail = popupContent(route);
            const button = Air.el("button", {
              type: "button", class: "air-btn air-btn--ghost air-btn--sm",
              text: `${Air.airportShort(route.origin)} → ${Air.airportShort(route.destination)} 선택`
            });
            button.addEventListener("click", () => select(route));
            wrapper.append(button, detail);
          }
          marker.bindPopup(wrapper);
          marker.on("click", () => {
            const current = selection();
            select(ranked.find(route => route.origin === current.origin) || preferred);
          });
        }
      }

      if (bounds.length && !fittedOnce) {
        /* 넓은 화면은 노선 전체가 들어오도록 맞추고,
           좁은 화면은 이 서비스의 출발 거점(인천) 중심 개요로 둔다. */
        if (map.getSize().x >= 720) {
          map.fitBounds(bounds, { padding: [30, 30], maxZoom: 5 });
        } else {
          map.setView(coords.get("ICN") || bounds[0], 2);
        }
        fittedOnce = true;
      }

      summary = {
        total: routes.size,
        shown: routes.size - missing,
        available: [...layers.values()].filter(entry => entry.route.dates.length).length,
        missing
      };

      paintSelection();
    }

    async function start() {
      if (started) return;
      started = true;

      try {
        [rows] = await Promise.all([
          opts.loadRows(),
          loadLeaflet(),
          window.Air && Air.airports ? Air.airports() : Promise.resolve()
        ]);

        coords = coordinates();

        if (!map) {
          map = L.map("air-map", { minZoom: 1, maxZoom: 9, worldCopyJump: true })
            .setView([30, 110], 2);

          L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          }).addTo(map);

          layer = L.layerGroup().addTo(map);
        }

        map.invalidateSize();
        draw();
      } catch (error) {
        started = false;
        status.textContent = "지도를 불러오지 못했습니다. 지도 없이 위 달력에서 출발지·도착지를 직접 고를 수 있습니다.";
      }
    }

    function setCollapsed(collapsed) {
      body.hidden = collapsed;
      toggle.textContent = collapsed ? "지도 펼치기" : "지도 접기";
      toggle.setAttribute("aria-expanded", String(!collapsed));

      if (collapsed) return;

      if (!started) start();
      else if (map) setTimeout(() => map.invalidateSize(), 60);
    }

    toggle.addEventListener("click", () => setCollapsed(!body.hidden));

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          observer.disconnect();
          if (!body.hidden) start();
        }
      }, { rootMargin: "200px" });

      observer.observe(shell);
    } else if (!body.hidden) {
      start();
    }

    setCollapsed(opts.collapsed !== false);

    return {
      refresh() { if (scopeKey() !== drawnScope) draw(); else paintSelection(); },
      paintSelection,
      setCollapsed,
      focusRoute
    };
  }

  Air.mapPanel = { mount };
})();
