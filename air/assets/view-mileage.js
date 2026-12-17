/* 마일지도 AIR — 공제표 안내 (/air/mileage/)
   대한항공 공식 보너스 공제표(권역·등급별 평수기/성수기)와
   2026~2027 성수기 날짜를 편도·왕복으로 나눠 한 화면에 보여준다. */
(() => {
  "use strict";

  const $ = id => document.getElementById(id);

  const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);

  function fmtRange(range) {
    const [start, end] = String(range).split("~");
    const fmt = value => {
      const [month, day] = String(value).split("-");
      return `${Number(month)}/${Number(day)}`;
    };
    if (!start) return "";
    if (!end || end === start) return fmt(start);
    return `${fmt(start)}~${fmt(end)}`;
  }

  function fmtMiles(value) {
    return Number.isInteger(value) ? new Intl.NumberFormat("ko-KR").format(value) : "—";
  }

  /* ------------------------------------------------------ 권역별 공제표 */

  function cabinTable(regionRows, cabin) {
    const rows = regionRows.map(region => {
      const values = region.miles[cabin.letter];
      const all = [...new Set(region.destinations || [])]
        .map(code => Air.airport(code))
        .filter(Boolean);

      return {
        label: region.label,
        destinations: all.slice(0, 3).map(entry => entry.name).join(" · ") +
          (all.length > 3 ? ` 외 ${all.length - 3}곳` : ""),
        offpeakOne: values[0],
        peakOne: values[1],
        offpeakRound: values[0] * 2,
        peakRound: values[1] * 2
      };
    });

    const head = Air.el("thead", null, [
      Air.el("tr", null, [
        Air.el("th", { scope: "col", rowspan: "2", class: "chart-th-region", text: "권역" }),
        Air.el("th", { scope: "colgroup", colspan: "2", class: "chart-th-group", text: "평수기" }),
        Air.el("th", { scope: "colgroup", colspan: "2", class: "chart-th-group is-peak", text: "성수기" })
      ]),
      Air.el("tr", null, [
        Air.el("th", { scope: "col", class: "num", text: "편도" }),
        Air.el("th", { scope: "col", class: "num", text: "왕복" }),
        Air.el("th", { scope: "col", class: "num", text: "편도" }),
        Air.el("th", { scope: "col", class: "num", text: "왕복" })
      ])
    ]);

    const body = Air.el("tbody", null, rows.map(row =>
      Air.el("tr", null, [
        Air.el("th", { scope: "row", class: "chart-cell-region" }, [
          Air.el("span", { class: "chart-region", text: row.label }),
          Air.el("small", { class: "chart-region__dest", text: row.destinations })
        ]),
        Air.el("td", { class: "num", text: fmtMiles(row.offpeakOne) }),
        Air.el("td", { class: "num", text: fmtMiles(row.offpeakRound) }),
        Air.el("td", { class: "num is-peak", text: fmtMiles(row.peakOne) }),
        Air.el("td", { class: "num is-peak", text: fmtMiles(row.peakRound) })
      ])
    ));

    const cards = Air.el("div", { class: "chart-cards" }, rows.map(row =>
      Air.el("article", { class: "chart-card" }, [
        Air.el("div", { class: "chart-card__head" }, [
          Air.el("strong", { text: row.label }),
          Air.el("small", { text: row.destinations })
        ]),
        Air.el("div", { class: "chart-card__grid" }, [
          Air.el("div", { class: "chart-card__cell" }, [
            Air.el("span", { text: "평수기 편도" }),
            Air.el("b", { text: fmtMiles(row.offpeakOne) })
          ]),
          Air.el("div", { class: "chart-card__cell" }, [
            Air.el("span", { text: "평수기 왕복" }),
            Air.el("b", { text: fmtMiles(row.offpeakRound) })
          ]),
          Air.el("div", { class: "chart-card__cell is-peak" }, [
            Air.el("span", { text: "성수기 편도" }),
            Air.el("b", { text: fmtMiles(row.peakOne) })
          ]),
          Air.el("div", { class: "chart-card__cell is-peak" }, [
            Air.el("span", { text: "성수기 왕복" }),
            Air.el("b", { text: fmtMiles(row.peakRound) })
          ])
        ])
      ])
    ));

    return Air.el("div", { class: "chart-compact" }, [
      Air.el("div", { class: "air-table-wrap chart-table chart-table--compact" }, [
        Air.el("table", { class: "air-table air-table--chart chart-table--regions" }, [head, body])
      ]),
      cards
    ]);
  }

  function chartSection() {
    const regions = Air.award ? Air.award.regionTable() : [];
    const pending = Air.award ? Air.award.pendingRoutes() : [];

    const root = Air.el("div");

    root.append(Air.el("div", { class: "air-notice air-notice--info", style: "margin-bottom:16px" }, [
      Air.el("span", { class: "air-notice__icon", text: "ℹ" }),
      Air.el("div", null, [
        Air.el("strong", { text: "대한항공 공식 보너스 공제표를 그대로 옮겼습니다. " }),
        "모든 값은 마일 단위이며, 왕복은 편도 공제 마일의 2배로 계산합니다. 세금·유류할증료는 별도입니다. ",
        "프레스티지석·일등석만 표시합니다(일반석·프리미엄석 제외)."
      ])
    ]));

    for (const cabin of Air.CABINS) {
      root.append(Air.el("section", { class: "air-section chart-block" }, [
        Air.el("div", { class: "chart-block__head" }, [
          Air.el("h2", null, [Air.cabinChip(cabin.key), Air.el("span", { text: cabin.name })]),
          Air.el("span", { class: "air-count", text: "대한항공 SKYPASS · 국제선 · 단위 마일" })
        ]),
        cabinTable(regions, cabin)
      ]));
    }

    if (pending.length) {
      root.append(Air.el("p", { class: "air-map-note", text:
        `· ${pending.map(item => `${item.name}(${item.code})`).join(", ")} 노선은 대한항공 공식 공제표에 구간 값이 아직 표기되어 있지 않아 표에서 제외했습니다.` }));
    }

    const notes = Air.el("div", { class: "air-prose", style: "margin-top:10px" }, [
      Air.el("ul", null, [
        Air.el("li", { text: "유럽과 중동은 대한항공 공제 구간이 같아 한 줄로 묶었습니다." }),
        Air.el("li", { text: "북미·대양주는 같은 공제 구간 값을 적용합니다." }),
        Air.el("li", { text: "성수기·평수기 구분은 대한항공 공식 성수기 기간표를 기준으로 탑승일로 판별합니다." }),
        Air.el("li", { text: "노선별 정확한 금액은 검색·달력·노선 화면에서 날짜를 고르면 자동 계산됩니다." })
      ])
    ]);

    root.append(notes);

    return root;
  }

  /* --------------------------------------------------------- 성수기 표 */

  function peakMonthCell(year, month, periods) {
    const yearTable = periods[year];
    if (!yearTable) return Air.el("td", { class: "peak-cell cell-muted", text: "—" });

    const ranges = yearTable[String(month)] || [];
    if (!ranges.length) {
      return Air.el("td", { class: "cell-muted", text:
        year === "2027" && month === 12 && periods === Air.award.peakPeriodsAll()["국제선_미주출발외"]
          ? "미공지" : "성수기 없음" });
    }

    return Air.el("td", { class: "peak-cell" }, ranges.map(range =>
      Air.el("span", { class: "peak-range", text: fmtRange(range) })
    ));
  }

  function peakTable(key, title, description) {
    const periods = Air.award ? Air.award.peakPeriodsAll()[key] || {} : {};
    const years = Object.keys(periods).sort();

    const head = Air.el("thead", null, [
      Air.el("tr", null, [
        Air.el("th", { scope: "col", text: "월" }),
        ...years.map(year => Air.el("th", { scope: "col", text: `${year}년` }))
      ])
    ]);

    const body = Air.el("tbody", null, MONTHS.map(month =>
      Air.el("tr", null, [
        Air.el("th", { scope: "row", text: `${month}월` }),
        ...years.map(year => peakMonthCell(year, month, periods))
      ])
    ));

    return Air.el("section", { class: "air-section" }, [
      Air.el("h2", { text: title }),
      description ? Air.el("p", { class: "air-inline-note", style: "margin-bottom:8px", text: description }) : null,
      Air.el("div", { class: "air-table-wrap chart-table" }, [
        Air.el("table", { class: "air-table air-table--peak" }, [head, body])
      ])
    ]);
  }


  function routePeakPeriods(origin, year) {
    const { key, periods } = Air.award.peakPeriods(origin);
    const months = periods[year];
    if (!months) return { label: "공식 일정 미확인", ranges: [] };

    const ranges = Object.values(months).flat().map(range => {
      const [start, end] = String(range).split("~");
      return { start: year + "-" + start, end: year + "-" + (end || start) };
    }).sort((a, b) => a.start.localeCompare(b.start));
    const joined = [];
    for (const range of ranges) {
      const previous = joined[joined.length - 1];
      const nextDay = previous && new Date(Date.parse(previous.end + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
      if (previous && range.start <= nextDay) {
        if (range.end > previous.end) previous.end = range.end;
      } else {
        joined.push({ ...range });
      }
    }
    return {
      label: key === "국제선_미주출발" ? "미주 출발" : "미주 출발 외",
      ranges: joined.map(range => fmtRange(range.start.slice(5) + "~" + range.end.slice(5))),
      decemberPending: key === "국제선_미주출발외" && year === "2027" && (months["12"] || []).length === 0
    };
  }

  function routePeakCell(period, same) {
    return Air.el("td", same ? { colspan: "2" } : null, [
      Air.el("span", { class: "route-peak__rule", text: same ? "가는 편·오는 편 동일" : period.label }),
      Air.el("div", { class: "route-peak__dates" }, period.ranges.length
        ? period.ranges.map(range => Air.el("span", { class: "route-peak__date", text: range }))
        : [Air.el("span", { text: period.label === "공식 일정 미확인" ? "—" : "해당 연도 공개 기간 없음" })]),
      period.decemberPending ? Air.el("span", { class: "route-peak__pending", text: "12월 미공지" }) : null
    ]);
  }

  function routePeakSection(airports) {
    const routes = Air.award.routes().filter(route => airports.has(route.origin) && airports.has(route.destination));
    const periods = Air.award.peakPeriodsAll();
    const years = [...new Set(["국제선_미주출발외", "국제선_미주출발"].flatMap(key => Object.keys(periods[key] || {})))].sort().reverse();
    const title = Air.el("h2", { text: "전 노선 성수기 기간" });
    if (!routes.length || !years.length) {
      return Air.el("section", { class: "air-section" }, [title, Air.el("p", { text: "노선 또는 성수기 일정을 불러오지 못했습니다." })]);
    }

    routes.sort((a, b) => a.origin.localeCompare(b.origin) ||
      (airports.get(a.destination).city || airports.get(a.destination).name || a.destination).localeCompare(
        airports.get(b.destination).city || airports.get(b.destination).name || b.destination, "ko"
      ) || a.destination.localeCompare(b.destination));
    const select = Air.el("select", { id: "route-peak-year" }, years.map(year => Air.el("option", { value: year, text: year + "년" })));
    const body = Air.el("tbody");
    const caption = Air.el("caption", { class: "route-peak__caption" });

    function renderYear() {
      const year = select.value || years[0];
      caption.textContent = year + "년 마일지도 국제선 " + routes.length + "개 노선 성수기 (현지 탑승일 기준)";
      const cache = new Map();
      function lookup(code) {
        const key = Air.award.peakKey(code);
        if (!cache.has(key)) cache.set(key, routePeakPeriods(code, year));
        return cache.get(key);
      }
      body.replaceChildren(...routes.map(({ origin, destination }) => {
        const out = lookup(origin);
        const back = lookup(destination);
        const same = out === back;
        const from = airports.get(origin);
        const to = airports.get(destination);
        return Air.el("tr", null, [
          Air.el("th", { scope: "row" }, [
            Air.el("strong", { text: origin + " ↔ " + destination }),
            Air.el("small", { text: (from.city || from.name || origin) + " ↔ " + (to.city || to.name || destination) })
          ]),
          routePeakCell(out, same),
          same ? null : routePeakCell(back, false)
        ]);
      }));
    }

    select.addEventListener("change", renderYear);
    renderYear();
    return Air.el("section", { class: "air-section route-peak" }, [
      title,
      Air.el("p", { class: "air-inline-note", text: "노선 선택 없이 전체 날짜를 비교할 수 있습니다. 가는 편과 오는 편은 각 구간 출발지와 탑승일로 판정합니다." }),
      Air.el("label", { class: "route-peak__year", for: "route-peak-year" }, ["연도", select]),
      Air.el("div", { class: "route-peak__table" }, [
        Air.el("table", { class: "air-table" }, [
          caption,
          Air.el("thead", null, Air.el("tr", null, [
            Air.el("th", { scope: "col", text: "노선" }),
            Air.el("th", { scope: "col", text: "가는 편" }),
            Air.el("th", { scope: "col", text: "오는 편" })
          ])),
          body
        ])
      ])
    ]);
  }

  function initMileageTabs(chart, peak) {
    const buttons = [$("air-mileage-chart-tab"), $("air-mileage-peak-tab")];
    if (buttons.some(button => !button)) return;
    const panels = [chart, peak];
    function selectTab(index, focus) {
      buttons.forEach((button, i) => {
        button.setAttribute("aria-selected", String(i === index));
        button.tabIndex = i === index ? 0 : -1;
        panels[i].hidden = i !== index;
      });
      if (focus) buttons[index].focus();
    }
    buttons.forEach((button, i) => {
      button.addEventListener("click", () => selectTab(i));
      button.addEventListener("keydown", event => {
        let next;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") next = 1 - i;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = 1;
        else return;
        event.preventDefault();
        selectTab(next, true);
      });
    });
    selectTab(location.hash === "#air-mileage-peak" ? 1 : 0);
    $("air-mileage-chart-tabs").hidden = false;
  }


  /* ------------------------------------------------------------- 등급 안내 */

  function cabinGuide() {
    const rows = [
      { key: "business", desc: "프레스티지석(비즈니스) 보너스", note: "검색·공제 계산 대상" },
      { key: "first", desc: "일등석 보너스", note: "검색·공제 계산 대상 · 일등석 표식은 보너스/좌석승급이 통합되어 있을 수 있습니다" }
    ];

    return Air.el("div", { class: "air-table-wrap" }, [
      Air.el("table", { class: "air-table" }, [
        Air.el("thead", null, [
          Air.el("tr", null, [
            Air.el("th", { scope: "col", text: "등급" }),
            Air.el("th", { scope: "col", text: "구분" }),
            Air.el("th", { scope: "col", text: "마일지도 처리" })
          ])
        ]),
        Air.el("tbody", null, rows.map(row => Air.el("tr", null, [
          Air.el("th", { scope: "row" }, [Air.cabinChip(row.key)]),
          Air.el("td", { text: row.desc }),
          Air.el("td", { text: row.note })
        ])))
      ])
    ]);
  }

  /* ------------------------------------------------------ 보너스 핫픽 */

  function hotpickRegionCount(region, cabinKey) {
    const cabin = (region.cabins || []).find(item => item.cabin === cabinKey);
    return cabin ? (cabin.routes || []).length : 0;
  }

  function hotpickSummary(meta) {
    const rows = Air.award ? Air.award.hotpickRegions() : [];

    const head = Air.el("thead", null, [
      Air.el("tr", null, [
        Air.el("th", { scope: "col", class: "chart-th-region", text: "권역" }),
        Air.el("th", { scope: "col", class: "num", text: "할인 편도" }),
        Air.el("th", { scope: "col", class: "num", text: "할인 왕복" }),
        Air.el("th", { scope: "col", class: "num", text: "프레스티지 대상" })
      ])
    ]);

    const body = Air.el("tbody", null, rows.map(region => {
      const business = hotpickRegionCount(region, "business");

      return Air.el("tr", null, [
        Air.el("th", { scope: "row", class: "chart-cell-region" }, [
          Air.el("span", { class: "chart-region", text: region.label })
        ]),
        Air.el("td", { class: "num", text: fmtMiles(region.discount.oneway) }),
        Air.el("td", { class: "num", text: fmtMiles(region.discount.round) }),
        Air.el("td", { class: "num", text: business ? `${business}개 노선` : "대상 없음" })
      ]);
    }));

    return Air.el("div", { class: "chart-compact" }, [
      Air.el("div", { class: "air-table-wrap chart-table chart-table--compact" }, [
        Air.el("table", { class: "air-table air-table--chart" }, [head, body])
      ]),
      Air.el("div", { class: "chart-cards" }, rows.map(region => {
        const business = hotpickRegionCount(region, "business");

        return Air.el("article", { class: "chart-card" }, [
          Air.el("div", { class: "chart-card__head" }, [
            Air.el("strong", { text: region.label }),
            Air.el("small", { text: business
              ? `프레스티지석 ${business}개 노선`
              : "프레스티지 핫픽 대상 노선 없음" })
          ]),
          Air.el("div", { class: "chart-card__grid" }, [
            Air.el("div", { class: "chart-card__cell" }, [
              Air.el("span", { text: "편도 할인" }),
              Air.el("b", { text: `-${fmtMiles(region.discount.oneway)}` })
            ]),
            Air.el("div", { class: "chart-card__cell" }, [
              Air.el("span", { text: "왕복 할인" }),
              Air.el("b", { text: `-${fmtMiles(region.discount.round)}` })
            ])
          ])
        ]);
      }))
    ]);
  }

  function milesPair(route, key) {
    const base = route.base_miles;
    const discounted = route.discounted_miles;
    if (!base || !discounted) return null;
    return { base: base[key], discounted: discounted[key] };
  }

  function pairCell(route, key) {
    const pair = milesPair(route, key);
    if (!pair) return Air.el("td", { class: "num cell-muted", text: "공제표 확인 중" });

    return Air.el("td", { class: "num" }, [
      Air.el("span", { class: "hotpick-base", text: fmtMiles(pair.base) }),
      Air.el("span", { class: "hotpick-arrow", text: "→" }),
      Air.el("b", { class: "hotpick-deal", text: fmtMiles(pair.discounted) })
    ]);
  }

  function periodCell(route) {
    const ended = Air.award && typeof Air.award.hotpickEnded === "function" && Air.award.hotpickEnded(route);

    return Air.el("td", null, [
      Air.el("span", { text: route.period.label }),
      ended
        ? Air.el("span", { class: "badge badge--hotpick-off", title: "이 노선의 출발 기간이 지났습니다. 대한항공 공식 표에는 남아 있습니다.", text: "기간 종료" })
        : null
    ]);
  }

  function routeTable(routes) {
    const head = Air.el("thead", null, [
      Air.el("tr", null, [
        Air.el("th", { scope: "col", text: "구간" }),
        Air.el("th", { scope: "col", text: "대상 편명" }),
        Air.el("th", { scope: "col", text: "출발 기간" }),
        Air.el("th", { scope: "col", class: "num", text: "평수기 편도" }),
        Air.el("th", { scope: "col", class: "num", text: "성수기 편도" })
      ])
    ]);

    const body = Air.el("tbody", null, routes.map(route =>
      Air.el("tr", null, [
        Air.el("th", { scope: "row", text: route.label }),
        Air.el("td", { text: route.all_flights ? "전편" : route.flights.join(", ") }),
        periodCell(route),
        pairCell(route, "offpeak"),
        pairCell(route, "peak")
      ])
    ));

    return Air.el("div", { class: "air-table-wrap chart-table chart-table--compact" }, [
      Air.el("table", { class: "air-table air-table--chart hotpick-table" }, [head, body])
    ]);
  }

  function routeCards(routes) {
    return Air.el("div", { class: "chart-cards" }, routes.map(route => {
      const offpeak = milesPair(route, "offpeak");
      const peak = milesPair(route, "peak");

      return Air.el("article", { class: "chart-card" }, [
        Air.el("div", { class: "chart-card__head" }, [
          Air.el("strong", { text: route.label }),
          Air.el("small", { text: `${route.all_flights ? "전편" : route.flights.join(", ")} · 출발 ${route.period.label}` })
        ]),
        Air.el("div", { class: "chart-card__grid" }, [
          Air.el("div", { class: "chart-card__cell" }, [
            Air.el("span", { text: "평수기 편도" }),
            offpeak
              ? Air.el("b", null, [
                  Air.el("span", { class: "hotpick-base", text: fmtMiles(offpeak.base) }),
                  " → ",
                  Air.el("span", { class: "hotpick-deal", text: fmtMiles(offpeak.discounted) })
                ])
              : Air.el("b", { text: "확인 중" })
          ]),
          Air.el("div", { class: "chart-card__cell is-peak" }, [
            Air.el("span", { text: "성수기 편도" }),
            peak
              ? Air.el("b", null, [
                  Air.el("span", { class: "hotpick-base", text: fmtMiles(peak.base) }),
                  " → ",
                  Air.el("span", { class: "hotpick-deal", text: fmtMiles(peak.discounted) })
                ])
              : Air.el("b", { text: "확인 중" })
          ])
        ])
      ]);
    }));
  }

  /* 스페셜 이벤트 — 대한항공 공식 표는 일반석(X) 전용이다. 프레스티지·일등석 계산에는 넣지 않고
     기간·할인을 참고로만 보여 준다. 노선별 기간이 다르므로 표에 그대로 노출한다. */
  function specialEventBlock(events) {
    return events.map(event => {
      const routes = Array.isArray(event.routes) ? event.routes : [];
      const inScope = routes.filter(route => route.in_scope !== false);
      const outScope = routes.filter(route => route.in_scope === false);

      const purchase = event.purchase_period ? event.purchase_period.label : "";
      const period = event.event_period ? event.event_period.label : "";
      const excluded = (event.excluded || []).map(item => item.label).filter(Boolean).join(", ");

      const head = Air.el("thead", null, [
        Air.el("tr", null, [
          Air.el("th", { scope: "col", text: "구간" }),
          Air.el("th", { scope: "col", text: "권역" }),
          Air.el("th", { scope: "col", text: "출발 기간" }),
          Air.el("th", { scope: "col", class: "num", text: "왕복 공제" }),
          Air.el("th", { scope: "col", text: "구분" })
        ])
      ]);

      const body = Air.el("tbody", null, inScope.map(route => {
        const ended = Air.award && typeof Air.award.hotpickEnded === "function" &&
          Air.award.hotpickEnded({ period: route.period });

        return Air.el("tr", null, [
          Air.el("th", { scope: "row", text: route.label }),
          Air.el("td", { class: "chart-cell-region", text: route.regionLabel || "" }),
          Air.el("td", null, [
            Air.el("span", { text: route.period.label }),
            ended ? Air.el("span", { class: "badge badge--hotpick-off", text: "기간 종료" }) : null
          ]),
          Air.el("td", { class: "num" }, [
            Air.el("span", { class: "hotpick-base", text: fmtMiles(route.base_round) }),
            Air.el("span", { class: "hotpick-arrow", text: "→" }),
            Air.el("b", { class: "hotpick-deal", text: fmtMiles(route.award_round) })
          ]),
          Air.el("td", { text: `스페셜 · 일반석(${route.booking_class || "X"})` })
        ]);
      }));

      const root = Air.el("section", { class: "air-section chart-block hotpick-special" });

      root.append(Air.el("div", { class: "chart-block__head" }, [
        Air.el("h2", null, [
          Air.el("span", { class: "badge badge--hotpick", text: "SPECIAL" }),
          Air.el("span", { text: "보너스 핫픽 스페셜 이벤트 — 일반석(X) 전용" })
        ]),
        Air.el("a", { class: "air-count", href: event.url, target: "_blank", rel: "noopener noreferrer", text: "대한항공 공식 안내 ↗" })
      ]));

      root.append(Air.el("div", { class: "air-notice air-notice--hotpick" }, [
        Air.el("span", { class: "air-notice__icon", text: "i" }),
        Air.el("div", null, [
          Air.el("strong", { text: "이 이벤트는 대한항공 공식 표에 일반석(예약 등급 X)만 있어 프레스티지·일등석 할인은 없습니다. " }),
          `구매 기간 ${purchase}. 이벤트(출발) 기간 ${period}. 성수기 제외 ${excluded || "—"}. `,
          "마일지도는 프레스티지·일등석 전용이라 위 핫픽 표와 계산에는 반영하지 않고 참고로만 안내합니다."
        ])
      ]));

      root.append(Air.el("div", { class: "hotpick-cabin air-table-wrap chart-table chart-table--compact" }, [
        Air.el("table", { class: "air-table air-table--chart hotpick-table" }, [head, body])
      ]));

      if (outScope.length) {
        root.append(Air.el("p", { class: "air-inline-note", text:
          `마일지도 범위(인천·김포 출발 국제선) 밖이라 표시하지 않은 노선: ${outScope.map(route => route.label).join(", ")}` }));
      }

      if (event.scope_note) root.append(Air.el("p", { class: "air-inline-note", text: event.scope_note }));

      return root;
    });
  }

  function hotpickSection() {
    const award = Air.award;
    if (!award || typeof award.hotpickMeta !== "function") return null;

    const meta = award.hotpickMeta();
    const regions = award.hotpickRegions();
    if (!regions.length) return null;

    const purchase = meta.purchase ? meta.purchase.label : "";
    const window = meta.window ? meta.window.label : "";
    const excluded = meta.window && Array.isArray(meta.window.excluded)
      ? meta.window.excluded.map(item => item.label).join(", ") : "";

    const root = Air.el("section", { class: "air-section chart-block" });

    root.append(Air.el("div", { class: "chart-block__head" }, [
      Air.el("h2", null, [
        Air.el("span", { class: "badge badge--hotpick", text: "HOTPICK" }),
        Air.el("span", { text: "보너스 핫픽 — 마일리지 할인" })
      ]),
      Air.el("span", { class: "air-count", text: "대한항공 공식 · 단위 마일" })
    ]));

    root.append(Air.el("div", { class: "air-notice air-notice--hotpick" }, [
      Air.el("span", { class: "air-notice__icon", text: "%" }),
      Air.el("div", null, [
        Air.el("strong", { text: "프레스티지석 보너스 항공권을 신규 구매할 때 마일리지가 할인되는 노선입니다. " }),
        `구매 기간 ${purchase}. 공식 출발 기간은 ${window}. 노선별 출발 기간은 그보다 짧을 수 있습니다. `,
        "일등석 할인은 대한항공 공식 표에 없습니다. 스페셜 이벤트는 일반석(X) 전용으로 아래에 따로 안내합니다."
      ])
    ]));

    root.append(Air.el("div", { class: "hotpick-kv" }, [
      Air.el("div", { class: "hotpick-kv__cell" }, [
        Air.el("span", { text: "구매 기간" }),
        Air.el("b", { text: purchase })
      ]),
      Air.el("div", { class: "hotpick-kv__cell" }, [
        Air.el("span", { text: "출발 기간(공통)" }),
        Air.el("b", { text: window })
      ]),
      Air.el("div", { class: "hotpick-kv__cell" }, [
        Air.el("span", { text: "출발 제외 기간" }),
        Air.el("b", { text: excluded || "—" })
      ]),
      Air.el("div", { class: "hotpick-kv__cell" }, [
        Air.el("span", { text: "적용 등급" }),
        Air.el("b", { text: "프레스티지석(O) · 일등석 할인 없음" })
      ])
    ]));

    root.append(hotpickSummary(meta));

    for (const [index, region] of regions.entries()) {
      const hasPrestige = (region.cabins || []).some(cabin => cabin.cabin === "business" && cabin.routes && cabin.routes.length);

      const block = Air.el("details", { class: "hotpick-region", open: index === 0 ? "" : null });

      block.append(Air.el("summary", null, [
        Air.el("strong", { text: region.label }),
        Air.el("span", { class: "hotpick-region__discount", text: hasPrestige
          ? `편도 -${fmtMiles(region.discount.oneway)} · 왕복 -${fmtMiles(region.discount.round)}`
          : "프레스티지 대상 없음" })
      ]));

      if (!hasPrestige) {
        block.append(Air.el("div", { class: "hotpick-cabin" }, [
          Air.el("p", { class: "air-inline-note", text: region.note ||
            "이 지역은 프레스티지 핫픽 대상 노선이 없습니다(대한항공 공식 표 기준)." })
        ]));
        root.append(block);
        continue;
      }

      for (const cabin of region.cabins || []) {
        if (!cabin.routes || !cabin.routes.length) continue;
        const cabinKey = cabin.cabin;
        const meta2 = Air.CABIN_BY_KEY.get(cabinKey);

        block.append(Air.el("div", { class: "hotpick-cabin" }, [
          Air.el("div", { class: "hotpick-cabin__head" }, [
            meta2 ? Air.cabinChip(cabinKey) : Air.el("span", { text: cabin.cabin }),
            Air.el("small", { text: `예약 등급 ${cabin.booking_class} · ${cabin.routes.length}개 노선` })
          ]),
          routeTable(cabin.routes),
          routeCards(cabin.routes)
        ]));
      }

      root.append(block);
    }

    const specials = Air.award && typeof Air.award.hotpickSpecialEvents === "function"
      ? Air.award.hotpickSpecialEvents() : [];
    for (const block of specialEventBlock(specials)) root.append(block);

    const noteItems = (meta.notes || []).map(note => Air.el("li", { text: note }));

    const notes = Air.el("div", { class: "air-prose", style: "margin-top:12px" }, [
      Air.el("h3", { text: "주의사항" }),
      Air.el("ul", null, noteItems)
    ]);

    root.append(notes);

    return root;
  }

  /* ------------------------------------------------ 내 마일리지 계산기 */

  /* 보유 마일리지 · 인원으로 권역별 보너스 항공권 매수를 계산한다.
     값은 모두 award-chart.json의 권역별 평수기 편도 공제(P·F) × 2(왕복)만 쓴다. */
  const CALC_DEFAULT = { miles: 300000, people: 2 };
  const CALC_MILE_CHIPS = [100000, 200000, 300000, 500000, 1000000];
  const CALC_PEOPLE_CHIPS = [1, 2, 3, 4];
  const CALC_MAX_MILES = 99999999;
  const CALC_MAX_PEOPLE = 99;

  const calcState = { miles: CALC_DEFAULT.miles, people: CALC_DEFAULT.people };
  const calcNodes = { miles: null, people: null, summary: null, results: null, chips: [], peopleChips: [] };

  const nfKo = new Intl.NumberFormat("ko-KR");
  const fmtNum = value => nfKo.format(value);

  function chipMilesLabel(value) {
    if (value >= 10000 && value % 10000 === 0) return `${value / 10000}만`;
    return fmtNum(value);
  }

  function clampMiles(value) {
    if (!Number.isFinite(value) || value < 0) return 0;
    return Math.min(Math.floor(value), CALC_MAX_MILES);
  }

  function clampPeople(value) {
    if (!Number.isFinite(value)) return 1;
    return Math.min(Math.max(Math.floor(value), 1), CALC_MAX_PEOPLE);
  }

  /** 권역·등급별 핫픽 최저 왕복 공제(노선별 기간이 살아 있는 것만). */
  function calcHotpick(regionKey, cabinKey) {
    if (!Air.award || typeof Air.award.hotpickRouteList !== "function") return null;

    const today = typeof Air.award.todayISO === "function"
      ? Air.award.todayISO()
      : new Date().toISOString().slice(0, 10);
    const list = Air.award.hotpickRouteList(cabinKey)
      .filter(route => route.chartRegion === regionKey && route.discounted_miles && route.discounted_miles.offpeak);

    if (!list.length) return null;

    const isActive = route => !route.period_end || route.period_end >= today;
    const pick = rows => rows.reduce((best, route) => {
      const oneRound = route.discounted_miles.offpeak * 2;
      return !best || oneRound < best.oneRound
        ? { oneRound, label: route.label, period: route.period || null }
        : best;
    }, null);

    const active = pick(list.filter(isActive));
    if (active) return active;

    const ended = pick(list.filter(route => !isActive(route)));
    return ended ? { ...ended, ended: true } : null;
  }

  /** 권역별 1인 평수기 왕복 공제 마일 (편도 평수기 × 2). 일등석 미운영 권역은 state: "none". */
  function calcRegionRows() {
    const regions = Air.award ? Air.award.regionTable() : [];

    return regions.map(region => {
      const all = [...new Set(region.destinations || [])]
        .map(code => Air.airport(code))
        .filter(Boolean);

      const cabins = new Map();
      for (const cabin of Air.CABINS) {
        const values = region.miles ? region.miles[cabin.letter] : null;
        const offpeak = Array.isArray(values) ? values[0] : null;
        const hotpick = offpeak > 0 ? calcHotpick(region.key, cabin.key) : null;
        cabins.set(cabin.key, offpeak > 0
          ? { state: "ok", oneRound: offpeak * 2, hotpick }
          : { state: "none" });
      }

      return {
        label: region.label,
        destinations: all.slice(0, 3).map(entry => entry.name).join(" · ") +
          (all.length > 3 ? ` 외 ${all.length - 3}곳` : ""),
        cabins
      };
    });
  }

  /** 계상에 실질적으로 들어가는 1인 왕복 가격. 살아 있는 핫픽가가 더 싸면 그것을 쓰고,
      기간이 지난 핫픽은 쓰지 않고 표시만 한다. */
  function calcPrice(entry) {
    if (!entry || entry.state === "none") return null;

    const hot = entry.hotpick;
    const useHot = hot && !hot.ended && hot.oneRound < entry.oneRound;

    return {
      oneRound: useHot ? hot.oneRound : entry.oneRound,
      viaHotpick: Boolean(useHot),
      hotpickLabel: hot ? hot.label : null,
      hotpickEnded: Boolean(hot && hot.ended)
    };
  }

  /** 한 권역·등급의 계산 결과. 최대 매수는 내림, 인원 기준 판정은 필요 마일과 비교한다. */
  function calcVerdict(entry) {
    if (!entry || entry.state === "none") return { state: "none" };

    const price = calcPrice(entry);
    const total = calcState.miles;
    const people = calcState.people;
    const need = price.oneRound * people;

    return {
      state: "ok",
      oneRound: price.oneRound,
      viaHotpick: price.viaHotpick,
      hotpickLabel: price.hotpickLabel,
      hotpickEnded: price.hotpickEnded,
      max: Math.floor(total / price.oneRound),
      need,
      enough: total >= need,
      diff: total - need
    };
  }

  const VERDICT_NONE = "미운영";

  function verdictText(verdict) {
    if (verdict.state === "none") return VERDICT_NONE;
    if (verdict.enough) return `${calcState.people}명 가능 · 잔여 ${fmtNum(verdict.diff)}마일`;
    return `${calcState.people}명 기준 ${fmtNum(-verdict.diff)}마일 부족`;
  }

  function verdictClass(verdict) {
    if (verdict.state === "none") return "calc-verdict is-none";
    return verdict.enough ? "calc-verdict is-ok" : "calc-verdict is-short";
  }

  /** 계산 결과 표 (PC). 라벨은 모바일에서만 보인다. */
  function calcTable(cabin, rows) {
    const head = Air.el("div", { class: "calc-grid__head", role: "row" }, [
      Air.el("span", { role: "columnheader", text: "권역" }),
      Air.el("span", { class: "is-num", role: "columnheader", text: "1인 평수기 왕복" }),
      Air.el("span", { class: "is-num", role: "columnheader", text: "최대" }),
      Air.el("span", { role: "columnheader", text: `${calcState.people}명 기준` })
    ]);

    const body = rows.map((row, index) => {
      const verdict = calcVerdict(row.cabins.get(cabin.key));

      return Air.el("div", { class: `calc-row${index % 2 ? " is-alt" : ""}`, role: "row" }, [
        Air.el("span", { class: "calc-row__region", role: "rowheader" }, [
          Air.el("b", { text: row.label }),
          row.destinations ? Air.el("small", { text: row.destinations }) : null
        ]),
        Air.el("span", { class: "calc-row__miles", role: "cell" }, [
          Air.el("span", { class: "calc-row__label", text: "1인 왕복" }),
          Air.el("span", { class: "calc-row__value", text: verdict.state === "none" ? "—" : fmtNum(verdict.oneRound) }),
          verdict.state === "none" ? null : Air.el("small", { class: "calc-row__hotpick", text:
            verdict.viaHotpick
              ? `핫픽 ${verdict.hotpickLabel || "노선"} 기준`
              : verdict.hotpickEnded ? "핫픽 기간 종료 · 정상 공제" : "성수기에는 성수기 공제" })
        ]),
        Air.el("span", { class: "calc-row__max", role: "cell" }, [
          Air.el("span", { class: "calc-row__label", text: "최대" }),
          Air.el("span", { class: "calc-row__value" }, verdict.state === "none"
            ? "—"
            : [Air.el("b", { text: String(verdict.max) }), "장"])
        ]),
        Air.el("span", { class: "calc-row__verdict", role: "cell" }, [
          Air.el("span", { class: verdictClass(verdict), text: verdictText(verdict) })
        ])
      ]);
    });

    return Air.el("div", { class: "calc-block" }, [
      Air.el("div", { class: "calc-block__head" }, [
        Air.cabinChip(cabin.key),
        Air.el("strong", { text: cabin.name }),
        Air.el("span", { class: "calc-block__hint", text: "1인 평수기 왕복 공제 마일 기준 · 핫픽 노선은 핫픽가" })
      ]),
      Air.el("div", { class: "calc-grid", role: "table", "aria-label": `${cabin.name} 보유 마일리지 계산 결과` }, [head, ...body])
    ]);
  }

  function calcSummaryText(rows) {
    if (!calcState.miles) return "총 마일리지를 입력하면 권역별로 몇 장까지 가능한지 계산합니다.";

    const count = key => rows.filter(row => {
      const verdict = calcVerdict(row.cabins.get(key));
      return verdict.state === "ok" && verdict.enough;
    }).length;

    const business = count("business");
    const first = count("first");

    if (!business && !first) {
      return `${fmtNum(calcState.miles)}마일 · ${calcState.people}명 왕복 기준 — 이 마일리지로는 인원 전원이 갈 수 있는 권역이 없습니다.`;
    }

    return `${fmtNum(calcState.miles)}마일 · ${calcState.people}명 왕복 기준 — `
      + `프레스티지 ${business}개 권역 · 일등석 ${first}개 권역 가능 (전체 ${rows.length}개 권역)`;
  }

  function syncCalcChips() {
    for (const chip of calcNodes.chips) {
      const active = Number(chip.dataset.miles) === calcState.miles;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", active ? "true" : "false");
    }

    for (const chip of calcNodes.peopleChips) {
      const active = Number(chip.dataset.people) === calcState.people;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  function renderCalcResults() {
    if (!calcNodes.results) return;

    const rows = calcRegionRows();

    if (calcNodes.summary) calcNodes.summary.textContent = calcSummaryText(rows);

    calcNodes.results.replaceChildren(
      ...(rows.length
        ? Air.CABINS.map(cabin => calcTable(cabin, rows))
        : [Air.el("p", { class: "air-inline-note", text: "공제표 데이터를 불러오지 못해 계산할 수 없습니다." })])
    );

    syncCalcChips();
  }

  function setCalcMiles(value, syncInput) {
    calcState.miles = clampMiles(value);
    if (syncInput && calcNodes.miles) calcNodes.miles.value = calcState.miles ? fmtNum(calcState.miles) : "";
    renderCalcResults();
  }

  function setCalcPeople(value, syncInput) {
    calcState.people = clampPeople(value);
    if (syncInput && calcNodes.people) calcNodes.people.value = String(calcState.people);
    renderCalcResults();
  }

  /** 천 단위 콤마를 유지하면서 커서를 입력한 자리에 둔다. */
  function onCalcMilesInput(event) {
    const input = event.currentTarget;
    const raw = input.value;
    const caret = input.selectionStart === null ? raw.length : input.selectionStart;
    const digitsBefore = raw.slice(0, caret).replace(/\D/g, "").length;
    const digits = raw.replace(/\D/g, "").slice(0, 8);
    const value = digits ? Number(digits) : 0;

    calcState.miles = clampMiles(value);

    const formatted = calcState.miles ? fmtNum(calcState.miles) : "";
    input.value = formatted;

    let position = 0;
    let seen = 0;
    while (position < formatted.length && seen < digitsBefore) {
      if (/\d/.test(formatted[position])) seen += 1;
      position += 1;
    }
    input.setSelectionRange(position, position);

    renderCalcResults();
  }

  function onCalcPeopleInput(event) {
    const raw = event.currentTarget.value;
    if (raw === "") {
      calcState.people = 1;
      renderCalcResults();
      return;
    }

    calcState.people = clampPeople(Number(raw));
    renderCalcResults();
  }

  function milesCalcSection() {
    const root = Air.el("section", { class: "air-calc", "aria-labelledby": "air-calc-title" });

    root.append(Air.el("div", { class: "air-calc__head" }, [
      Air.el("h2", { class: "air-calc__title", id: "air-calc-title", text: "내 마일리지로 어디 갈 수 있을까?" }),
      Air.el("span", { class: "air-calc__badge", text: "평수기 왕복 기준" })
    ]));

    root.append(Air.el("p", { class: "air-calc__desc" }, [
      Air.el("strong", { text: "대한항공 프레스티지·일등석 보너스 항공권의 1인 평수기 왕복 공제 마일" }),
      "로 계산합니다. 총 마일리지와 인원을 바꾸면 바로 다시 계산됩니다. 성수기 날짜에는 성수기 공제가 적용되고, 세금·유류할증료는 별도입니다."
    ]));

    /* 총 마일리지 */
    calcNodes.miles = Air.el("input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "off",
      spellcheck: "false",
      class: "air-calc__input",
      id: "air-calc-miles",
      value: fmtNum(calcState.miles),
      "aria-describedby": "air-calc-miles-hint"
    });
    calcNodes.miles.addEventListener("input", onCalcMilesInput);

    const milesField = Air.el("div", { class: "air-calc__field" }, [
      Air.el("label", { class: "air-calc__label", for: "air-calc-miles", text: "총 마일리지" }),
      Air.el("div", { class: "air-calc__input-wrap" }, [
        calcNodes.miles,
        Air.el("span", { class: "air-calc__unit", text: "마일" })
      ]),
      Air.el("div", { class: "air-calc__chips" }, calcNodes.chips = CALC_MILE_CHIPS.map(value => {
        const chip = Air.el("button", {
          type: "button",
          class: "air-calc__chip",
          dataset: { miles: String(value) },
          "aria-pressed": "false",
          text: chipMilesLabel(value)
        });
        chip.addEventListener("click", () => setCalcMiles(value, true));
        return chip;
      })),
      Air.el("p", { class: "air-calc__hint", id: "air-calc-miles-hint", text: "예시값이 채워져 있습니다. 본인 보유 마일리지로 바꿔 보세요." })
    ]);

    /* 인원 */
    calcNodes.people = Air.el("input", {
      type: "number",
      inputmode: "numeric",
      min: "1",
      max: String(CALC_MAX_PEOPLE),
      step: "1",
      class: "air-calc__people-input",
      id: "air-calc-people",
      value: String(calcState.people),
      "aria-label": "인원"
    });
    calcNodes.people.addEventListener("input", onCalcPeopleInput);
    calcNodes.people.addEventListener("blur", () => {
      calcNodes.people.value = String(calcState.people);
    });

    const stepButton = (label, delta, ariaLabel) => {
      const button = Air.el("button", { type: "button", class: "air-calc__step", "aria-label": ariaLabel, text: label });
      button.addEventListener("click", () => setCalcPeople(calcState.people + delta, true));
      return button;
    };

    const peopleField = Air.el("div", { class: "air-calc__field" }, [
      Air.el("label", { class: "air-calc__label", for: "air-calc-people", text: "인원" }),
      Air.el("div", { class: "air-calc__stepper" }, [
        stepButton("−", -1, "인원 줄이기"),
        calcNodes.people,
        stepButton("+", 1, "인원 늘리기")
      ]),
      Air.el("div", { class: "air-calc__chips" }, calcNodes.peopleChips = CALC_PEOPLE_CHIPS.map(value => {
        const chip = Air.el("button", {
          type: "button",
          class: "air-calc__chip",
          dataset: { people: String(value) },
          "aria-pressed": "false",
          text: `${value}명`
        });
        chip.addEventListener("click", () => setCalcPeople(value, true));
        return chip;
      })),
      Air.el("p", { class: "air-calc__hint", text: "최대 99명까지 직접 입력할 수 있습니다." })
    ]);

    root.append(Air.el("div", { class: "air-calc__form" }, [milesField, peopleField]));

    calcNodes.summary = Air.el("p", { class: "air-calc__summary", "aria-live": "polite" });
    root.append(calcNodes.summary);

    calcNodes.results = Air.el("div", { class: "air-calc__results" });
    root.append(calcNodes.results);

    root.append(Air.el("p", { class: "air-calc__note" }, [
      "계산은 공제 마일만 따진 결과입니다. 실제 보너스 좌석이 남아 있는지는 ",
      Air.el("a", { href: "/air/", text: "검색" }),
      "에서 날짜별로 확인하세요. 일등석 공제가 없는 권역은 ‘미운영’으로 표시합니다."
    ]));

    return root;
  }

  /* ---------------------------------------------------------------- init */

  async function init() {
    Air.mountChrome();
    let airports = new Map();

    try {
      await Air.award.load();
      airports = await Air.airports();
    } catch (error) {
      console.warn("AIR: award data unavailable", error);
    }

    const statusBox = $("air-mileage-status");
    statusBox.replaceChildren(Air.el("div", { class: "air-notice" }, [
      Air.el("span", { class: "air-notice__icon", text: "✓" }),
      Air.el("div", null, [
        Air.el("strong", { text: "공식 공제표 · 2026~2027 성수기 · 보너스 핫픽 반영. " }),
        "검색·달력·노선·신규 좌석 화면의 모든 공제 마일이 이 표를 기준으로 자동 계산됩니다."
      ])
    ]));

    const chart = $("air-mileage-chart");
    chart.replaceChildren(chartSection());

    const calcSlot = $("air-mileage-calc");
    if (calcSlot) {
      calcSlot.replaceChildren(milesCalcSection());
      renderCalcResults();
    }

    const hotpickSlot = $("air-mileage-hotpick");
    const hotpick = hotpickSection();
    if (hotpickSlot && hotpick) hotpickSlot.replaceChildren(hotpick);

    const tables = $("air-mileage-peak");
    const sharedTables = Air.el("details", { class: "air-section inline-faq" }, [Air.el("summary", { text: "출발 지역별 월간 성수기 표 보기" })]);
    sharedTables.append(
      peakTable(
        "국제선_미주출발외",
        "2026~2027 성수기 — 국제선(미주 출발 제외)",
        "대한민국 출발·도착 여정은 각 구간 탑승일 기준으로 성수기를 적용합니다. 미공지 기간은 발권 전 공식 표를 다시 확인하세요."
      ),
      peakTable(
        "국제선_미주출발",
        "2026~2027 성수기 — 국제선(미주 출발)",
        "미주 지역에서 출발하는 구간(예: 뉴욕→인천)은 이 표의 성수기 기간을 적용합니다."
      )
    );

    tables.replaceChildren(routePeakSection(airports), sharedTables);
    initMileageTabs(chart, tables);

    if (Air.award) {
      const rule = Air.award.peakRule();
      const note = Air.award.peakNote();
      $("air-mileage-rule").textContent = [rule, note].filter(Boolean).join(" ");
    }

    $("air-mileage-cabin-guide").replaceChildren(cabinGuide());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
