/* Shared month grid and date detail for 마일지도. */
(() => {
  "use strict";

  function dayState(dayRows) {
    if (!dayRows.length) return "nodata";
    if (dayRows.some(row => row.status === "available")) return "available";
    return "unavailable";
  }

  function grid({ month, rows: monthRows, origin, meta, selectedDate, onSelect }) {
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

    const today = Air.todayKst();
    const seasonOrigin = origin || "ICN";

    for (let day = 1; day <= days; day++) {
      const date = `${month}-${String(day).padStart(2, "0")}`;
      const dayRows = monthRows.filter(row => row.date === date);
      const status = dayState(dayRows);
      const season = Air.award ? Air.award.seasonOf(date, seasonOrigin) : { peak: false, label: "" };

      const availableCabins = Air.CABINS.filter(cabin =>
        dayRows.some(row => row.status === "available" && row.cabinKey === cabin.key)
      );

      const hasNew = dayRows.some(row => row.isNew);
      const stale = meta && dayRows.length &&
        dayRows.every(row => row.status === "unavailable") &&
        dayRows.some(row => Air.isStaleRow(row, meta.generatedAt));

      const cell = Air.el("button", {
        type: "button",
        class: [
          "calendar-day",
          `is-${status}`,
          season.peak ? "is-peak" : "",
          date === today ? "is-today" : "",
          stale ? "is-stale" : ""
        ].filter(Boolean).join(" "),
        role: "gridcell",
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
      if (hasNew) {
        marks.append(Air.el("span", { class: "badge badge--new", style: "font-size:9.5px;padding:1px 4px", text: "NEW" }));
      }
      cell.append(marks);

      cell.append(Air.el("span", {
        class: "calendar-day__state",
        text: status === "available" ? `${availableCabins.length}개 등급` :
          status === "nodata" ? "" :
          stale ? "없음·오래됨" : "없음"
      }));

      if (season.peak) cell.append(Air.el("span", { class: "calendar-day__peak", text: "성수기" }));

      cell.setAttribute("aria-label",
        `${date} ${season.peak ? "성수기 " : "평수기 "}${status === "available" ? availableCabins.map(cabin => cabin.name).join(", ") + " 좌석 표시" :
          status === "nodata" ? "좌석 정보 없음" : "좌석 표시 없음"}`);

      cell.addEventListener("click", () => {
        onSelect(selectedDate === date ? "" : date);
      });

      grid.append(cell);
    }

    const legend = Air.el("div", { class: "calendar-legend" }, [
      legendItem("is-available", "좌석 있음"),
      legendItem("is-unavailable", "좌석 없음"),
      legendItem("is-peak", "성수기 기간"),
      ...Air.CABINS.map(cabin => Air.el("span", null, [
        Air.el("span", { class: `calendar-day__mark ${cabin.cls}`, text: cabin.letter }),
        cabin.name
      ]))
    ]);

    return Air.el("div", null, [grid, legend, Air.el("p", { class: "air-map-note", text:
        "달력에는 조회된 좌석 기록만 표시합니다. 회색 날짜는 예약 가능한 보너스 좌석이 없는 날이고, 표시가 없는 날은 그날의 조회 기록이 없는 날입니다. 성수기 표시는 대한민국 출발 기준 공식 성수기 기간입니다." })]);
  }

  function legendItem(cls, label) {
    const color = cls === "is-available" ? "#bfe8cf" :
      cls === "is-unavailable" ? "#e2e8f0" :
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
      Air.el("h2", { style: "font-size:17px;margin:0", text: `${year}년 ${monthNumber}월 예약 가능 티켓 (${availableRows.length}건)` }),
      Air.el("span", { class: "air-inline-note", text: "날짜순 · 달력 날짜를 누르면 해당일 상세로 봅니다" })
    ]));

    if (!availableRows.length) {
      panel.append(Air.el("p", { class: "air-inline-note", text:
        "이 달에는 예약 가능한 보너스 좌석이 없습니다." }));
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

  function detail(date, monthRows, { origin, meta, onSelect }) {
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
        "이 날짜는 확인된 좌석 기록이 없습니다." }));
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

  Air.monthCalendar = { grid, monthTicketList, detail };
})();
