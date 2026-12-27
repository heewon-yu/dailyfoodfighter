/* 마일지도 AIR — 달력/지도 뷰 (/air/calendar/)
   상단의 접기/펼치기 노선 지도에서 노선을 고르면, 아래 달력이 그 노선으로 즉시 바뀐다.
   날짜 칸에 좌석 표식(P·F)과 성수기 여부를 함께 보여준다.
   공제 마일은 대한항공 공식 공제표 + 성수기 규칙으로 계산한다. */
(() => {
  "use strict";

  const $ = id => document.getElementById(id);

  const state = {
    origin: "",
    destination: "",
    cabin: "",
    month: "",
    previewMonth: "",
    selectedDate: "",
    savedScope: "",
    savedOnly: false,
    rowsPair: "",
    rows: [],
    referenceItems: [],
    meta: null,
    mounted: false,
    mapPanel: null
  };

  let comboOrigin;
  let comboDestination;
  let monthSelect;
  let slot;

  function scopeKey(month) {
    return `${state.origin}-${state.destination}-${month}`;
  }

  function readUrl() {
    const params = Air.params();
    state.origin = (params.get("origin") || "").toUpperCase();
    state.destination = (params.get("destination") || "").toUpperCase();
    state.cabin = params.get("cabin") || "";
    const monthParam = params.get("month") || "";
    const todayMonth = Air.todayKst().slice(0, 7);
    state.month = /^\d{4}-\d{2}$/.test(monthParam) && monthParam >= todayMonth ? monthParam : "";
    state.selectedDate = "";
    state.savedOnly = location.hash === "#air-calendar-slot" && Boolean(state.origin && state.destination);
  }

  function syncUrl() {
    Air.setParams({
      origin: state.origin,
      destination: state.destination,
      cabin: state.cabin,
      month: state.month
    });
  }

  function filteredRows() {
    return state.rows.filter(row => {
      if (state.origin && row.origin !== state.origin) return false;
      if (state.destination && row.destination !== state.destination) return false;
      if (state.cabin && row.cabinKey !== state.cabin) return false;
      // 미조회(unknown)는 달력에 아예 표시하지 않는다(유희원 님 지시, 2026-11-26).
      if (row.status === "unknown") return false;
      return true;
    });
  }

  function referenceRows(month, origin = state.origin, destination = state.destination) {
    const items = window.AirExternalReference.eligible(state.referenceItems, state.rows, {
      origin, destination, cabin: state.cabin, today: Air.todayKst()
    });
    return month ? items.filter(r => r.month === month) : items;
  }

  // UI counts only: keep the canonical source rows unchanged and never feed these to refresh/NEW.
  function countRows(month) {
    const auxiliary = [...referenceRows(month), ...referenceRows(month,state.destination,state.origin)];
    return state.rows.concat(auxiliary.map(r=>({origin:r.origin,destination:r.destination,
      date:r.departure_date,month:r.month,cabinKey:r.cabin,status:"available"})));
  }

  function availableMonths() {
    return [...new Set([...filteredRows().map(row => row.month), ...referenceRows().map(row => row.month)])].sort();
  }

  function referencePanel(rows) {
    const selected = state.selectedDate ? rows.filter(r => r.departure_date === state.selectedDate) : rows;
    if (!selected.length) return null;
    const panel = Air.el("section", {class:"air-card", style:"margin-top:16px;border:1px dashed #b98a48"});
    panel.append(Air.el("h2", {style:"font-size:17px", text:"이전 조회 좌석"}),
      Air.el("p", {class:"air-inline-note",text:"이전 조회 데이터입니다. 실시간 좌석이 아니며 예약 전 대한항공에서 다시 확인해 주세요."}));
    for (const row of selected.slice().sort((a,b)=>a.departure_date.localeCompare(b.departure_date)||a.cabin.localeCompare(b.cabin))) {
      panel.append(Air.el("div", {style:"padding:8px 0;border-bottom:1px solid #eef2f7;display:flex;flex-wrap:wrap;gap:8px;align-items:center"}, [
        Air.el("strong", {text:Air.fmtDate(row.departure_date)}), Air.cabinChip(row.cabin),
        Air.el("span", {class:"air-inline-note",text:`조회 기준 ${Air.fmtDateTime(row.observed_at)}`})
      ]));
    }
    return panel;
  }

  function controls() {
    const cabinEntries = Air.CABINS.map(cabin => ({
      value: cabin.key, label: `${cabin.letter} · ${cabin.name}`
    }));

    const cabinSelect = Air.el("select", { class: "air-select", id: "air-cal-cabin" });
    cabinSelect.append(new Option("전체 등급", ""));
    for (const entry of cabinEntries) cabinSelect.append(new Option(entry.label, entry.value));
    cabinSelect.value = state.cabin;
    cabinSelect.addEventListener("change", () => {
      state.cabin = cabinSelect.value;
      state.previewMonth = "";
      clearDirty();
      render();
    });

    monthSelect = Air.el("select", { class: "air-select", id: "air-cal-month" });
    monthSelect.addEventListener("change", () => {
      state.month = monthSelect.value;
      state.previewMonth = "";
      state.selectedDate = "";
      clearDirty();
      render();
    });

    const submitBtn = Air.el("button", {
      type: "button",
      class: "air-btn air-btn--sm",
      id: "air-cal-submit",
      text: "달력 조회"
    });
    submitBtn.addEventListener("click", () => {
      if (!state.origin) {
        $("air-cal-origin-input").focus();
      } else if (!state.destination) {
        $("air-cal-destination-input").focus();
      }
      state.savedScope = "";
      clearDirty();
      render();
    });

    const swap = Air.el("button", {
      type: "button", class: "air-swap", id: "air-cal-swap",
      "aria-label": "출발 공항과 도착 공항 바꾸기", title: "출발·도착 공항 바꾸기"
    }, [Air.el("span", { "aria-hidden": "true", text: "⇄" })]);

    swap.addEventListener("click", () => {
      const origin = state.origin;
      state.origin = state.destination;
      state.destination = origin;
      state.previewMonth = "";
      comboOrigin.setValue(state.origin);
      comboDestination.setValue(state.destination);
      state.selectedDate = "";
      render();
    });

    return Air.el("div", { class: "air-panel air-panel--quick", style: "margin-bottom:12px" }, [
      Air.el("div", { class: "air-filters air-quick air-quick--calendar" }, [
        Air.el("div", { class: "air-field air-field--origin" }, [
          Air.el("label", { for: "air-cal-origin-input", text: "출발 공항" }),
          Air.el("div", { class: "air-combo", id: "air-cal-origin-combo" }, [
            Air.el("input", {
              class: "air-input air-combo__input", id: "air-cal-origin-input", type: "search",
              placeholder: "도시·공항명·코드", autocomplete: "off", spellcheck: "false"
            })
          ])
        ]),
        Air.el("div", { class: "air-field air-field--swap" }, [swap]),
        Air.el("div", { class: "air-field air-field--destination" }, [
          Air.el("label", { for: "air-cal-destination-input", text: "도착 공항" }),
          Air.el("div", { class: "air-combo", id: "air-cal-destination-combo" }, [
            Air.el("input", {
              class: "air-input air-combo__input", id: "air-cal-destination-input", type: "search",
              placeholder: "도시·공항명·코드", autocomplete: "off", spellcheck: "false"
            })
          ])
        ]),
        Air.el("div", { class: "air-field air-field--month" }, [
          Air.el("label", { for: "air-cal-month", text: "출발월" }),
          monthSelect
        ]),
        Air.el("div", { class: "air-field air-field--cabin" }, [
          Air.el("label", { for: "air-cal-cabin", text: "좌석 등급" }),
          cabinSelect
        ])
      ]),
      Air.el("div", { class: "air-actions" }, [submitBtn])
    ]);
  }

  function markDirty() {
    const btn = $("air-cal-submit");
    if (btn) btn.textContent = "변경 조건으로 달력 조회";
  }

  function clearDirty() {
    const btn = $("air-cal-submit");
    if (btn) btn.textContent = "달력 조회";
  }

  function mountControls() {
    const root = $("air-calendar-view");

    root.replaceChildren(controls());

    comboOrigin = Air.airportCombo($("air-cal-origin-combo"), {
      value: state.origin,
      placeholder: "도시·공항명·코드",
      onSelect: value => {
        state.origin = value;
        state.previewMonth = "";
        state.selectedDate = "";
        markDirty();
      }
    });

    comboDestination = Air.airportCombo($("air-cal-destination-combo"), {
      value: state.destination,
      placeholder: "도시·공항명·코드",
      onSelect: value => {
        state.destination = value;
        state.previewMonth = "";
        state.selectedDate = "";
        markDirty();
      }
    });

    slot = Air.el("div", { id: "air-calendar-slot" });
    root.append(slot);
    state.mounted = true;
  }

  function mountMap() {
    const host = $("air-route-map");
    if (!host || !Air.mapPanel || typeof Air.mapPanel.mount !== "function") return;

    state.mapPanel = Air.mapPanel.mount(host, {
      loadRows: () => Air.data({}).then(payload => payload.rows),
      collectionRoutes: state.meta?.collectionRoutes || [],
      getSelection: () => ({ origin: state.origin, destination: state.destination, month: state.month, cabin: state.cabin }),
      onSelect: route => {
        if (!route || !["ICN", "GMP"].includes(route.origin) || !route.destination) return;
        state.origin = route.origin;
        state.destination = route.destination;
        state.month = route.month || "";
        state.previewMonth = route.previewMonth || "";
        state.selectedDate = "";
        clearDirty();
        if (comboOrigin) comboOrigin.setValue(state.origin);
        if (comboDestination) comboDestination.setValue(state.destination);
        render();
        scrollToSlot();
      }
    });
  }

  function scrollToSlot() {
    const headerHeight = document.querySelector(".air-header")?.getBoundingClientRect().height || 0;
    slot.style.scrollMarginTop = `${Math.ceil(headerHeight) + 12}px`;
    slot.scrollIntoView({ block: "start", behavior: "instant" });
  }

  /* 저장된 데이터를 훑어보는 이동. 새 조회 요청은 [달력 조회]를 눌렀을 때만 보낸다. */
  function browse({ origin = state.origin, destination = state.destination, month }) {
    state.origin = origin;
    state.destination = destination;
    state.month = month;
    state.previewMonth = "";
    state.selectedDate = "";
    state.savedOnly = true;
    comboOrigin.setValue(origin);
    comboDestination.setValue(destination);
    clearDirty();
    render();
  }

  /* 어느 달에 좌석이 있는지 한눈에. 0일은 '없음', 조회 기록이 없으면 '미조회'로 구분한다. */
  function monthStrip(current) {
    const displayRows = countRows();
    const buttons = collectedMonths().map(month => {
      const days = Air.seatDays(displayRows, { origin: state.origin, destination: state.destination, month, cabin: state.cabin });
      const text = !days.known ? "미조회" : days.available ? `${days.available}일` : "없음";
      const button = Air.el("button", {
        type: "button",
        class: !days.known ? "is-unknown" : days.available ? "is-open" : "is-none",
        "aria-pressed": String(month === current),
        "aria-label": `${Air.fmtMonth(month)}, ${days.available ? "좌석 있는 날 " + text : days.known ? "좌석 없음" : text}`,
        dataset: { focusKey: `month:${month}` }
      }, [
        Air.el("b", { text: `${month.slice(2, 4)}.${Number(month.slice(5))}` }),
        Air.el("span", { text })
      ]);
      button.addEventListener("click", () => browse({ month }));
      return button;
    });

    return Air.el("div", { class: "calendar-months", role: "group", "aria-label": "월별 좌석 있는 날짜 수" }, buttons);
  }

  function searchHref(month) {
    const query = new URLSearchParams({ origin: state.origin, destination: state.destination, month });
    if (state.cabin) query.set("cabin", state.cabin);
    return `${Air.ROOT}?${query}`;
  }

  function unknownMonth(month) {
    return Air.emptyState(`${Air.fmtMonth(month)}은 미조회입니다`,
      "선택한 등급으로 확인된 기록이 없습니다. 좌석 없음과는 다릅니다. 다른 달·등급을 고르거나 검색 화면에서 새 조회를 요청해 주세요.", [
        Air.el("a", { class: "air-btn air-btn--sm", href: searchHref(month), text: "검색 화면에서 조회 요청" }),
        Air.el("a", { class: "air-btn air-btn--ghost air-btn--sm", href: Air.KE_AWARD_URL,
          target: "_blank", rel: "noopener noreferrer", text: "대한항공 공식 조회 ↗" })
      ]);
  }

  function calendar() {
    if (!state.origin || !state.destination) {
      return Air.emptyState(
        "출발 공항과 도착 공항을 모두 선택해 주세요",
        "두 공항을 고른 뒤 [달력 조회] 버튼을 누르거나, 위 노선 지도에서 노선을 직접 선택하면 달력이 열립니다."
      );
    }

    const months = availableMonths();
    const todayMonth = Air.todayKst().slice(0, 7);
    const month = state.month || (months.includes(state.previewMonth) ? state.previewMonth : "") || months.find(m => m >= todayMonth);

    const tabs = Air.directionTabs({
      origin: state.origin, destination: state.destination, month, cabin: state.cabin, rows: countRows(month),
      onSelect: (origin, destination) => browse({ origin, destination, month: state.month || month })
    });

    if (!month) {
      return Air.el("div", null, [tabs, Air.emptyState("달력으로 표시할 기록이 없습니다",
        "이 노선은 선택한 등급으로 조회된 달이 없습니다. 좌석 없음과는 다릅니다. 등급이나 노선을 바꿔 보세요.")]);
    }

    /* 결과 가까이에서 온 화면(링크·월 띠·방향 탭)은 저장된 결과만 보여 준다. */
    if (state.savedOnly) state.savedScope = scopeKey(month);
    state.savedOnly = false;

    // 전체 기간 선택은 유지하고 실제 달력은 한 달만 표시한다.
    state.previewMonth = month;

    // 선택한 등급에 확인된 기록이 하나도 없으면(예: 일등석 F가 전부 미조회) 달력 대신 안내를 낸다.
    const references = referenceRows(month);
    if (!filteredRows().some(row => row.month === month) && !references.length) {
      return Air.el("div", null, [tabs, monthStrip(month), unknownMonth(month)]);
    }

    const [year, monthNumber] = month.split("-").map(Number);
    const index = months.indexOf(month);

    const prev = Air.el("button", { type: "button", "aria-label": "이전 달", dataset: { focusKey: "nav:prev" }, text: "‹" });
    const next = Air.el("button", { type: "button", "aria-label": "다음 달", dataset: { focusKey: "nav:next" }, text: "›" });

    prev.disabled = index <= 0;
    next.disabled = index >= months.length - 1 || index < 0;

    prev.addEventListener("click", () => {
      state.month = months[Math.max(0, index - 1)];
      state.selectedDate = "";
      render();
    });

    next.addEventListener("click", () => {
      state.month = months[Math.min(months.length - 1, index + 1)];
      state.selectedDate = "";
      render();
    });

    const head = Air.el("div", { class: "calendar-head" }, [
      Air.el("div", null, [
        Air.el("h2", { text: `${year}년 ${monthNumber}월` }),
        Air.el("p", { class: "air-results-summary", text:
          `${Air.airportShort(state.origin)} ${state.origin} → ${Air.airportShort(state.destination)} ${state.destination} · ${state.cabin ? Air.CABIN_BY_KEY.get(state.cabin)?.name || "" : "전체 등급"}` })
      ]),
      Air.el("div", { class: "calendar-nav" }, [prev, next])
    ]);

    const monthRows = filteredRows().filter(row => row.month === month);
    const options = {
      month, rows: monthRows, referenceRows: references, origin: state.origin, destination: state.destination, meta: state.meta, selectedDate: state.selectedDate,
      onSelect(date) {
        state.selectedDate = date;
        renderCalendarOnly();
        if (date) slot.querySelector(".air-card")?.scrollIntoView({ block: "nearest", behavior: "instant" });
      }
    };

    return Air.el("div", null, [
      tabs,
      monthStrip(month),
      Air.refreshBar({ origin: state.origin, destination: state.destination,
        month, rows: state.rows, auto: monthRows.length > 0 && scopeKey(month) !== state.savedScope,
        idleNote: scopeKey(month) === state.savedScope ? "저장된 결과입니다. ‘달력 조회’를 누르면 최신 확인을 요청합니다" : "" }) || null,
      head,
      Air.monthCalendar.grid(options),
      referencePanel(references),
      monthRows.length && (!references.some(r => !state.selectedDate || r.departure_date === state.selectedDate) || monthRows.some(r => r.status === "available" && (!state.selectedDate || r.date === state.selectedDate))) ? (state.selectedDate ? Air.monthCalendar.detail(state.selectedDate, monthRows, options) :
        Air.monthCalendar.monthTicketList(month, monthRows, options)) : !references.length ? unknownMonth(month) : null
    ]);
  }

  function collectedMonths() {
    return state.meta?.months || [];
  }

  function syncMonthSelect() {
    if (!monthSelect) return;
    // 지도는 모든 출국편을 비교하므로 월 선택지도 전체 수집 월을 제공한다.
    const months = collectedMonths();
    monthSelect.replaceChildren(new Option("전체 기간", ""));
    monthSelect.disabled = false;
    for (const m of months) {
      const [y, mm] = m.split("-");
      monthSelect.append(new Option(`${y}년 ${Number(mm)}월`, m));
    }
    if (state.month && !months.includes(state.month)) {
      monthSelect.append(new Option(`${state.month} (조회 기록 없음)`, state.month));
    }
    monthSelect.value = state.month;
  }

  function renderCalendarOnly() {
    if (!slot) return;
    const y = window.scrollY;
    const focusKey = slot.contains(document.activeElement) ? document.activeElement.dataset.focusKey : "";
    slot.replaceChildren(calendar());
    syncMonthSelect();
    syncUrl();
    if (state.mapPanel) state.mapPanel.refresh();
    window.scrollTo({ top: y });
    /* 달력을 다시 그려도 키보드 위치를 잃지 않는다. */
    if (focusKey) slot.querySelector(`[data-focus-key="${focusKey}"]`)?.focus({ preventScroll: true });
  }

  function render() {
    if (!state.mounted) mountControls();
    const key = pairKey();
    if (key === state.rowsPair) {
      renderCalendarOnly();
      return Promise.resolve();
    }
    return loadPair(key);
  }

  function pairKey() {
    return state.origin && state.destination ? [state.origin, state.destination].sort().join("-") : "";
  }

  /* 고른 노선의 양방향만 읽는다. 전체 노선은 지도를 펼칠 때만 필요하다. */
  function pairRows() {
    return Air.data({ route: { origin: state.origin, destination: state.destination, both: true } });
  }

  async function loadPair(key) {
    state.rowsPair = "";
    state.rows = [];
    if (key) {
      slot.replaceChildren(Air.el("p", { class: "air-loading", role: "status", text: "저장된 좌석 달력을 불러오는 중" }));
      syncUrl();
      try {
        const payload = await pairRows();
        if (pairKey() !== key) return;
        state.rows = payload.rows;
      } catch {
        if (pairKey() === key) slot.replaceChildren(Air.loadFailedState());
        return;
      }
    }
    state.rowsPair = key;
    renderCalendarOnly();
  }

  async function init() {
    Air.mountChrome();
    readUrl();
    $("air-calendar-view").replaceChildren(Air.el("p", { class: "air-loading", role: "status", text: "저장된 좌석 달력을 불러오는 중" }));

    try {
      /* 서로 기다릴 필요가 없는 요청은 함께 시작한다. */
      const key = pairKey();
      const [payload, meta, refs] = await Promise.all([
        key ? pairRows() : { rows: [] },
        Air.manifestMeta(),
        window.AirExternalReference.load(),
        Air.airports().catch(() => { /* 공항 사전이 없어도 달력은 그린다 */ })
      ]);
      state.rows = payload.rows;
      state.rowsPair = key;
      state.meta = meta;
      state.referenceItems = refs;

      const live = new Set();
      for (const route of state.meta.collectionRoutes || []) {
        for (const code of String(route).split("-")) {
          if (/^[A-Z]{3}$/.test(code)) live.add(code);
        }
      }
      if (live.size && Air.award && Air.award.setLiveRoutes) Air.award.setLiveRoutes([...live]);
    } catch (error) {
      $("air-calendar-view").replaceChildren(Air.loadFailedState());
      return;
    }

    /* URL에 특정 월이 없으면 지도는 미래 전체 기간을 유지한다. */

    mountMap();
    render();

    if (state.savedScope) requestAnimationFrame(scrollToSlot);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
