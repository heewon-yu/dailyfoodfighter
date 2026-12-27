/* Shared month grid and date detail for 마일지도. */
(() => {
  "use strict";

  function dayState(dayRows) {
    if (!dayRows.length) return "nodata";
    if (dayRows.some(row => row.status === "available")) return "available";
    return "unavailable";
  }

  function grid({ month, rows: monthRows, referenceRows = [], origin, meta, selectedDate, onSelect, cabinKey }) {
    const [year, monthNumber] = month.split("-").map(Number);
    const grid = Air.el("div", { class: "calendar-grid", role: "grid", "aria-label": `${year}년 ${monthNumber}월 좌석 달력` });

    ["일", "월", "화", "수", "목", "금", "토"].forEach((weekday, position) => {
      grid.append(Air.el("div", {
        class: `calendar-weekday${position === 0 ? " is-sun" : position === 6 ? " is-sat" : ""}`,
        role: "columnheader",
        text: weekday
      }));
    });

    const offset = new Date(year, monthNumber - 1, 1).getDay();
    const days = new Date(year, monthNumber, 0).getDate();

    for (let i = 0; i < offset; i++) {
      grid.append(Air.el("div", { class: "calendar-day is-blank", "aria-hidden": "true" }));
    }

    /* 달 전체가 오래됐으면 위 조회 시각으로 충분하다. 최근·이전 결과가 섞인 달만 칸을 구분한다. */
    const isStale = row => Boolean(meta && Air.isStaleRow(row, meta.generatedAt));
    const mixedAge = monthRows.some(isStale) && !monthRows.every(isStale);
    const today = Air.todayKst();
    const seasonOrigin = origin || "ICN";
    const cabins = cabinKey ? Air.CABINS.filter(cabin => cabin.key === cabinKey) : Air.CABINS;

    for (let day = 1; day <= days; day++) {
      const date = `${month}-${String(day).padStart(2, "0")}`;
      const dayRows = monthRows.filter(row => row.date === date);
      const status = dayState(dayRows);
      const refs = referenceRows.filter(row => row.departure_date === date);
      const season = Air.award ? Air.award.seasonOf(date, seasonOrigin) : { peak: false, label: "" };

      const availableCabins = cabins.filter(cabin =>
        dayRows.some(row => row.status === "available" && row.cabinKey === cabin.key)
      );

      const hasNew = dayRows.some(row => row.isNew);
      const stale = dayRows.some(isStale);

      const cell = Air.el("button", {
        type: "button",
        class: [
          "calendar-day",
          `is-${refs.length ? "available" : status}`,
          season.peak ? "is-peak" : "",
          date === today ? "is-today" : "",
          stale && mixedAge ? "is-stale" : ""
        ].filter(Boolean).join(" "),
        role: "gridcell",
        dataset: { focusKey: `day:${date}` },
        "aria-pressed": String(selectedDate === date)
      });

      cell.append(Air.el("strong", { text: String(day) }));

      const marks = Air.el("div", { class: "calendar-day__marks" });
      for (const cabin of availableCabins) {
        marks.append(Air.el("span", {
          class: `calendar-day__mark ${cabin.cls}`,
          text: cabin.letter,
          title: `${cabin.name} 좌석 표시`
        }));
      }
      for (const row of refs) {
        const letter = row.cabin === "first" ? "F" : "P";
        marks.append(Air.el("span", {class:"calendar-day__mark",style:"color:#754b08;background:#fff5da;border:1px dashed #b98a48",text:letter, title:`이전 조회 결과 · ${Air.fmtDateTime(row.observed_at)}`}));
      }
      if (hasNew) {
        marks.append(Air.el("span", { class: "badge badge--new", style: "font-size:9.5px;padding:1px 4px", text: "NEW" }));
      }
      cell.append(marks);

      cell.append(Air.el("span", {
        class: "calendar-day__state",
        text: status === "available" ? "있음" : refs.length ? "이전 조회" : status === "nodata" ? "" : "없음"
      }));

      if (season.peak) cell.append(Air.el("span", { class: "calendar-day__peak", text: "성수기" }));

      cell.setAttribute("aria-label",
        `${date} ${season.peak ? "성수기 " : "평수기 "}${status === "available" ? availableCabins.map(cabin => cabin.name).join(", ") + " 좌석 표시" :
          refs.length ? "이전 조회 좌석" : status === "nodata" ? "미조회" : "좌석 없음"}${stale ? ", 이전 조회 결과" : ""}${refs.length && status === "available" ? ", 이전 조회 좌석 포함" : ""}`);

      cell.addEventListener("click", () => {
        onSelect(selectedDate === date ? "" : date);
      });

      grid.append(cell);
    }

    const legend = Air.el("div", { class: "calendar-legend" }, [
      legendItem("is-available", "좌석 있음"),
      legendItem("is-unavailable", "좌석 없음"),
      legendItem("is-nodata", "빈칸 = 미조회"),
      ...(mixedAge ? [legendItem("is-stale", `이전 조회 결과(${Air.FRESH_HOURS}시간 지남)`)] : []),
      legendItem("is-peak", "성수기 기간"),
      ...(referenceRows.length ? [Air.el("span", {text:"금색 점선 P/F = 이전 조회 결과"})] : []),
      ...cabins.map(cabin => Air.el("span", null, [
        Air.el("span", { class: `calendar-day__mark ${cabin.cls}`, text: cabin.letter }),
        cabin.name
      ]))
    ]);

    return Air.el("div", null, [grid, legend, Air.el("p", { class: "air-map-note", text: cabinKey === "first"
        ? "최근 조회한 일등석만 표시합니다. 빈칸은 최근 확인 기록이 없다는 뜻입니다."
        : "조회 시점의 표식이라 예약 전 대한항공에서 최종 확인해 주세요. 성수기는 대한민국 출발 기준입니다." })]);
  }

  function legendItem(cls, label) {
    const color = cls === "is-available" ? "#bfe8cf" :
      cls === "is-unavailable" ? "#e2e8f0" :
      cls === "is-nodata" ? "#ffffff" :
      cls === "is-stale" ? "#fff;border-color:#e0a94a" :
      cls === "is-peak" ? "#fda4af" : "#f6e3c4";

    return Air.el("span", null, [
      Air.el("i", { style: `background:${color}` }),
      label
    ]);
  }

  function monthTicketList(month, monthRows, { origin, meta }) {
    const [year, monthNumber] = month.split("-").map(Number);
    const availableRows = monthRows
      .filter(row => row.status === "available")
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || a.origin.localeCompare(b.origin) || a.destination.localeCompare(b.destination) || a.cabin.letter.localeCompare(b.cabin.letter));

    const panel = Air.el("section", { class: "air-card", style: "margin-top:16px" });
    panel.append(Air.el("div", { style: "display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px" }, [
      Air.el("h2", { style: "font-size:17px;margin:0", text: `${year}년 ${monthNumber}월 좌석 있는 날짜 (${availableRows.length}건)` }),
      Air.el("span", { class: "air-inline-note", text: "달력 날짜를 누르면 그날만 봅니다" })
    ]));

    if (!availableRows.length) {
      panel.append(Air.el("p", { class: "air-inline-note", text:
        `조회된 ${new Set(monthRows.map(row => row.date)).size}일 모두 보너스 좌석 표시가 없었습니다. 위 월 목록에서 좌석이 있는 달을 고르거나 가는 편·오는 편을 바꿔 보세요.` }));
      return panel;
    }

    const byDate = new Map();
    for (const row of availableRows) {
      if (!byDate.has(row.date)) byDate.set(row.date, []);
      byDate.get(row.date).push(row);
    }

    for (const [date, entries] of byDate) {
      const season = Air.award ? Air.award.seasonOf(date, origin || "ICN") : null;
      const dayBox = Air.el("div", { style: "padding:10px 0;border-bottom:1px solid #eef2f7" }, [
        Air.el("div", { style: "display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap" }, [
          Air.el("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap" }, [
            Air.el("strong", { style: "color:#0f2340", text: Air.fmtDate(date) }),
            season ? Air.seasonBadge(origin || "ICN", date) : null
          ])
        ])
      ]);

      for (const row of entries) {
        const price = Air.priceOf(row);
        const hotpick = Air.hotpickNote(row);
        dayBox.append(Air.el("div", { class: "calendar-detail-row" }, [
          Air.el("span", { style: "font-weight:700;color:#1e293b", text: `${Air.airportShort(row.origin)} ${row.origin} → ${Air.airportShort(row.destination)} ${row.destination}` }),
          Air.cabinChip(row.cabinKey),
          Air.statusBadge(row, meta),
          Air.el("span", { class: "calendar-detail-row__miles", text:
            price.kind === "official"
              ? `${price.season.label} ${Air.milesText(price.miles)}`
              : "공제 구간 확인 중" }),
          Air.hotpickBadge(row),
          hotpick,
          Air.liveSeatLink(row)
        ]));
      }

      panel.append(dayBox);
    }

    panel.append(Air.el("p", { class: "air-inline-note", style: "margin-top:10px", text:
      "공제 마일은 대한항공 공식 공제표의 편도 기준이며, 세금·유류할증료는 별도입니다." }));

    return panel;
  }

  function detail(date, monthRows, { origin, destination, meta, onSelect }) {
    const panelOrigin = origin;
    const rows = monthRows.filter(row => row.date === date);
    const panel = Air.el("section", { class: "air-card", style: "margin-top:16px" });
    const season = Air.award ? Air.award.seasonOf(date, origin || "ICN") : null;

    const resetBtn = Air.el("button", {
      type: "button",
      class: "air-btn air-btn--ghost air-btn--sm",
      text: "이 달 전체 보기"
    });
    resetBtn.addEventListener("click", () => {
      onSelect("");
    });

    panel.append(Air.el("div", { style: "display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px" }, [
      Air.el("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap" }, [
        Air.el("h2", { style: "font-size:17px;margin:0", text: `${Air.fmtDate(date)} 상세` }),
        season ? Air.seasonBadge(origin || "ICN", date) : null
      ]),
      resetBtn
    ]));

    if (!rows.length) {
      panel.append(Air.el("p", { class: "air-inline-note", text:
        "미조회 — 이 날짜는 확인된 좌석 기록이 없습니다. 좌석 없음과 다릅니다." }));
      const live = Air.liveSeatUrl?.({ origin: panelOrigin, destination, date });
      if (live) panel.append(Air.el("a", { class: "flight-card__link", href: live,
        target: "_blank", rel: "noopener noreferrer", text: "대한항공에서 이 날짜 확인 ↗" }));
      return panel;
    }

    const byRoute = new Map();

    for (const row of rows) {
      const key = `${row.origin}-${row.destination}`;
      if (!byRoute.has(key)) byRoute.set(key, []);
      byRoute.get(key).push(row);
    }

    for (const [key, entries] of byRoute) {
      const [origin, destination] = key.split("-");

      const routeBox = Air.el("div", { style: "padding:10px 0;border-bottom:1px solid #eef2f7" }, [
        Air.el("div", { style: "display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap" }, [
          Air.el("a", {
            href: Air.ROOT + "route/?" + new URLSearchParams({
              origin, destination, month: entries[0].month
            }).toString(),
            style: "font-weight:800;color:#0f2340;text-decoration:none",
            text: `${Air.airportShort(origin)} ${origin} → ${Air.airportShort(destination)} ${destination}`
          }),
          Air.liveSeatLink({ origin, destination, date })
        ])
      ]);

      for (const row of entries.slice().sort((a, b) => a.cabin.letter.localeCompare(b.cabin.letter))) {
        const price = Air.priceOf(row);
        const hotpick = Air.hotpickNote(row);
        routeBox.append(Air.el("div", { class: "calendar-detail-row" }, [
          Air.cabinChip(row.cabinKey),
          Air.statusBadge(row, meta),
          Air.el("span", { class: "calendar-detail-row__miles", text:
            price.kind === "official"
              ? `${price.season.label} ${Air.milesText(price.miles)}`
              : "공제 구간 확인 중" }),
          Air.hotpickBadge(row),
          hotpick
        ]));
      }

      panel.append(routeBox);
    }

    panel.append(Air.el("p", { class: "air-inline-note", style: "margin-top:10px", text:
      "공제 마일은 대한항공 공식 공제표의 편도 기준이며, 세금·유류할증료는 별도입니다." }));

    return panel;
  }

  let monthDialog;
  let openRequest = 0;

  function calendarDialog() {
    if (monthDialog) return monthDialog;
    const title = Air.el("h2", { id: "today-month-title" });
    const route = Air.el("p", { class: "air-results-summary" });
    const close = Air.el("button", { type: "button", class: "air-btn air-btn--ghost air-btn--sm", text: "닫기", autofocus: true });
    const body = Air.el("div", { class: "air-today-month__body" });
    const dialog = Air.el("dialog", { class: "air-today-month", "aria-labelledby": title.id }, [
      Air.el("div", { class: "air-today-month__head" }, [Air.el("div", null, [title, route]), close]),
      body
    ]);
    close.addEventListener("click", () => dialog.close());
    document.body.append(dialog);
    monthDialog = { dialog, title, route, body };
    return monthDialog;
  }

  async function openMonth(row, { filter, emptyText, cabinKey } = {}) {
    const { dialog, title, route, body } = calendarDialog();
    const request = ++openRequest;
    title.textContent = Air.fmtMonth(row.month) + " 좌석 달력";
    route.textContent = `${Air.airportShort(row.origin)} ${row.origin} → ${Air.airportShort(row.destination)} ${row.destination}`;
    body.replaceChildren(Air.el("p", { class: "air-loading", role: "status", text: "저장된 월별 좌석을 불러오는 중입니다." }));
    body.setAttribute("aria-busy", "true");
    if (!dialog.open) dialog.showModal();
    body.scrollTop = 0;

    try {
      const [{ rows, source }] = await Promise.all([Air.savedMonth(row), Air.award?.ready()]);
      if (request !== openRequest || !dialog.open) return;

      const observed = rows.filter(seat => seat.status !== "unknown" && (!filter || filter(seat)));
      const generatedAt = (filter ? observed : rows).flatMap(seat => [seat.collectedAt, seat.sourceUpdatedAt])
        .filter(stamp => Number.isFinite(Date.parse(stamp))).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      const summary = Air.el("p", { class: "air-inline-note", text: generatedAt
        ? `${source === "static" ? "공개 스냅샷 · " : ""}마지막 기록 ${Air.fmtDateTime(generatedAt)}`
        : emptyText || "확인된 좌석 기록이 없는 날짜는 빈칸으로 표시합니다." });
      let selectedDate = "";
      function render() {
        const options = {
          month: row.month, origin: row.origin, rows: observed, meta: { generatedAt }, selectedDate, cabinKey,
          onSelect(date) {
            const active = document.activeElement;
            const gridcell = active?.getAttribute("role") === "gridcell";
            const label = gridcell ? active.getAttribute("aria-label") : null;
            renderDate(date, label);
          }
        };
        body.replaceChildren(summary, Air.monthCalendar.grid(options),
          ...(selectedDate ? [Air.monthCalendar.detail(selectedDate, observed, options)] : []));
      }
      function renderDate(date, focusLabel) {
        selectedDate = date;
        const scrollTop = body.scrollTop;
        render();
        body.scrollTop = scrollTop;
        const target = Array.from(body.querySelectorAll('[role="gridcell"]')).find(cell =>
          focusLabel ? cell.getAttribute("aria-label") === focusLabel : cell.getAttribute("aria-pressed") === "true");
        target?.focus({ preventScroll: true });
      }
      render();
    } catch {
      if (request !== openRequest || !dialog.open) return;
      const retry = Air.el("button", { class: "air-btn air-btn--ghost", type: "button", text: "다시 불러오기" });
      retry.addEventListener("click", () => openMonth(row, { filter, emptyText, cabinKey }));
      body.replaceChildren(Air.el("p", { role: "status", text: "저장된 월별 좌석을 불러오지 못했어요." }), retry);
    } finally {
      if (request === openRequest) body.setAttribute("aria-busy", "false");
    }
  }

  function monthButton(row, options) {
    const button = Air.el("button", {
      class: "flight-card__link air-today-month-trigger", type: "button",
      text: "월 전체 보기", "aria-haspopup": "dialog"
    });
    button.addEventListener("click", () => openMonth(row, options));
    return button;
  }

  Air.monthCalendar = { grid, monthTicketList, detail, monthButton };
})();
