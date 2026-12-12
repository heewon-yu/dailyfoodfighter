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
    rows: [],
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
    if (location.hash === "#air-calendar-slot" && state.origin && state.destination && state.month) {
      state.savedScope = scopeKey(state.month);
    }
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

  function availableMonths() {
    // 미조회만 있는 달은 달력 선택지에 넣지 않는다.
    return [...new Set(filteredRows().map(row => row.month))].sort();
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
      type: "button",
      class: "air-btn air-btn--ghost air-btn--sm",
      text: "⇄ 방향 바꾸기"
    });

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

    return Air.el("div", { class: "air-panel", style: "margin-bottom:16px" }, [
      Air.el("div", { class: "air-filters", style: "grid-template-columns:repeat(auto-fit,minmax(190px,1fr))" }, [
        Air.el("div", { class: "air-field" }, [
          Air.el("label", { for: "air-cal-origin-input", text: "출발 공항" }),
          Air.el("div", { class: "air-combo", id: "air-cal-origin-combo" }, [
            Air.el("input", {
              class: "air-input air-combo__input", id: "air-cal-origin-input", type: "search",
              placeholder: "도시·공항명·코드", autocomplete: "off", spellcheck: "false"
            })
          ])
        ]),
        Air.el("div", { class: "air-field" }, [
          Air.el("label", { for: "air-cal-destination-input", text: "도착 공항" }),
          Air.el("div", { class: "air-combo", id: "air-cal-destination-combo" }, [
            Air.el("input", {
              class: "air-input air-combo__input", id: "air-cal-destination-input", type: "search",
              placeholder: "도시·공항명·코드", autocomplete: "off", spellcheck: "false"
            })
          ])
        ]),
        Air.el("div", { class: "air-field" }, [
          Air.el("label", { for: "air-cal-cabin", text: "좌석 등급" }),
          cabinSelect
        ]),
        Air.el("div", { class: "air-field" }, [
          Air.el("label", { for: "air-cal-month", text: "출발월" }),
          monthSelect
        ])
      ]),
      Air.el("div", { class: "air-actions" }, [submitBtn, swap])
    ]);
  }

  function markDirty() {
    const btn = $("air-cal-submit");
    if (btn) btn.textContent = "달력 조회 (변경 적용)";
  }

  function clearDirty() {
    const btn = $("air-cal-submit");
    if (btn) btn.textContent = "달력 조회";
  }

  function mountControls() {
    const root = $("air-calendar-view");

    root.append(controls());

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
      rows: state.rows,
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
      }
    });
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

    if (!month) {
      return Air.emptyState("달력으로 표시할 기록이 없습니다", "잠시 후 새로고침해 주세요.");
    }

    // 전체 기간 선택은 유지하고 실제 달력은 한 달만 표시한다.
    state.previewMonth = month;

    // 선택한 등급에 확인된 기록이 하나도 없으면(예: 일등석 F가 전부 미조회) 달력 대신 안내를 낸다.
    if (!filteredRows().some(row => row.month === month)) {
      return Air.emptyState("확인된 좌석 기록이 없습니다",
        "이 등급은 공개 달력에 확인된 좌석 기록이 없습니다. 등급을 프레스티지(P)로 바꾸거나 다른 달을 선택해 주세요.");
    }

    const [year, monthNumber] = month.split("-").map(Number);
    const index = months.indexOf(month);

    const prev = Air.el("button", { type: "button", "aria-label": "이전 달", text: "‹" });
    const next = Air.el("button", { type: "button", "aria-label": "다음 달", text: "›" });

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
          `${Air.airportShort(state.origin)} ${state.origin} → ${Air.airportShort(state.destination)} ${state.destination}` })
      ]),
      Air.el("div", { class: "calendar-nav" }, [
        prev,
        Air.el("strong", { text: `${months.length}개 조회 월` }),
        next
      ])
    ]);

    const monthRows = filteredRows().filter(row => row.month === month);
    const options = {
      month, rows: monthRows, origin: state.origin, meta: state.meta, selectedDate: state.selectedDate,
      onSelect(date) {
        state.selectedDate = date;
        renderCalendarOnly();
      }
    };

    return Air.el("div", null, [
      Air.refreshBar({ origin: state.origin, destination: state.destination,
        month, rows: state.rows, auto: scopeKey(month) !== state.savedScope }) || null,
      head,
      Air.monthCalendar.grid(options),
      state.selectedDate ? Air.monthCalendar.detail(state.selectedDate, monthRows, options) :
        Air.monthCalendar.monthTicketList(month, monthRows, options)
    ]);
  }

  function syncMonthSelect() {
    if (!monthSelect) return;
    const todayMonth = Air.todayKst().slice(0, 7);
    // 지도는 모든 출국편을 비교하므로 월 선택지도 전체 수집 월을 제공한다.
    const months = [...new Set(state.rows.map(row => row.month).filter(m => m >= todayMonth))].sort();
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
    slot.replaceChildren(calendar());
    syncMonthSelect();
    syncUrl();
    if (state.mapPanel) state.mapPanel.refresh();
    window.scrollTo({ top: y });
  }

  function render() {
    if (!state.mounted) mountControls();
    renderCalendarOnly();
  }

  async function init() {
    Air.mountChrome();
    readUrl();

    try {
      const payload = await Air.data({});
      state.rows = payload.rows;
      state.meta = await Air.manifestMeta();

      const live = new Set();
      for (const route of state.meta.collectionRoutes || []) {
        for (const code of String(route).split("-")) {
          if (/^[A-Z]{3}$/.test(code)) live.add(code);
        }
      }
      if (live.size && Air.award && Air.award.setLiveRoutes) Air.award.setLiveRoutes([...live]);
    } catch (error) {
      $("air-calendar-view").replaceChildren(Air.emptyState(
        "좌석 데이터를 불러오지 못했습니다",
        "잠시 후 새로고침해 주세요."
      ));
      return;
    }

    try {
      await Air.airports();
    } catch {
      /* 공항 사전이 없어도 기존 조건으로 달력은 그린다. */
    }

    /* URL에 특정 월이 없으면 지도는 미래 전체 기간을 유지한다. */

    mountMap();
    render();

    if (state.savedScope) {
      requestAnimationFrame(() => {
        const headerHeight = document.querySelector(".air-header")?.getBoundingClientRect().height || 0;
        slot.style.scrollMarginTop = `${Math.ceil(headerHeight) + 12}px`;
        slot.scrollIntoView({ block: "start", behavior: "instant" });
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
