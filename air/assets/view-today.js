(() => {
  "use strict";
  const PAGE_SIZE = 12;
  const airport = code => `${Air.airportShort(code)} ${code}`;
  const cabin = (label, date, seen, combined) =>
    Air.el("span", {
      class: "badge " + (date ? "badge--available" : seen ? "badge--idle" : "badge--unknown"),
      text: `${label} · ${date ? (combined ? "좌석·승급 통합 표식" : "좌석 표식 있음") : seen ? "좌석 표식 없음" : "미확인"}`
    });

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

  async function openMonth(row) {
    const { dialog, title, route, body } = calendarDialog();
    const request = ++openRequest;
    title.textContent = Air.fmtMonth(row.month) + " 좌석 달력";
    route.textContent = `${airport(row.origin)} → ${airport(row.destination)}`;
    body.replaceChildren(Air.el("p", { class: "air-loading", role: "status", text: "저장된 월별 좌석을 불러오는 중입니다." }));
    body.setAttribute("aria-busy", "true");
    if (!dialog.open) dialog.showModal();
    body.scrollTop = 0;

    try {
      const [{ rows, source }] = await Promise.all([Air.savedMonth(row), Air.award?.ready()]);
      if (request !== openRequest || !dialog.open) return;

      const observed = rows.filter(seat => seat.status !== "unknown");
      const generatedAt = rows.flatMap(seat => [seat.collectedAt, seat.sourceUpdatedAt])
        .filter(stamp => Number.isFinite(Date.parse(stamp))).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      const summary = Air.el("p", { class: "air-inline-note", text: generatedAt
        ? `${source === "static" ? "공개 스냅샷 · " : ""}마지막 기록 ${Air.fmtDateTime(generatedAt)}`
        : "확인된 좌석 기록이 없는 날짜는 빈칸으로 표시합니다." });
      let selectedDate = "";
      function render() {
        const options = {
          month: row.month, origin: row.origin, rows: observed, meta: { generatedAt }, selectedDate,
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
      retry.addEventListener("click", () => openMonth(row));
      body.replaceChildren(Air.el("p", { role: "status", text: "저장된 월별 좌석을 불러오지 못했어요." }), retry);
    } finally {
      if (request === openRequest) body.setAttribute("aria-busy", "false");
    }
  }

  function card(row) {
    const today = Air.todayKst();
    const observed = [row.business_date, row.first_date].filter(value => value && value >= today).sort()[0];
    // A blank or unavailable observation is not a reason to hide the official link.
    // Use the first future day of the listed month, never a past or unrelated day.
    const firstOfMonth = row.month + "-01";
    const date = observed || (row.month === today.slice(0, 7) ? today : firstOfMonth > today ? firstOfMonth : null);
    const scope = { origin: row.origin, destination: row.destination, month: row.month };
    const month = Air.el("button", {
      class: "flight-card__link air-today-month-trigger", type: "button", text: "월 전체 보기",
      "aria-haspopup": "dialog"
    });
    month.addEventListener("click", () => openMonth(row));
    return Air.el("article", { class: "flight-card" }, [
      Air.el("div", { class: "flight-card__top" }, [
        Air.el("strong", { text: `${airport(row.origin)} → ${airport(row.destination)}` })
      ]),
      Air.el("div", { class: "flight-card__meta" }, [
        Air.el("span", { class: "flight-card__date", text: `${Air.fmtMonth(row.month)} 탑승` }),
        Air.el("span", { class: "flight-card__observed", text: `확인 ${Air.fmtDateTime(row.checked_at)}` })
      ]),
      Air.el("div", { class: "flight-card__meta" }, [
        cabin("프레스티지", row.business_date, row.business_seen, false),
        cabin("일등석", row.first_date, row.first_seen, row.first_combined)
      ]),
      Air.el("div", { class: "flight-card__meta" }, [
        month,
        Air.liveSeatLink({ ...scope, date }) || Air.el("a", {
          class: "flight-card__link", href: "https://www.koreanair.com/booking/search?bookingType=A",
          target: "_blank", rel: "noopener noreferrer", text: "실시간 좌석 보기 ↗"
        })
      ])
    ]);
  }

  function section(id, title, rows, empty) {
    const grid = Air.el("div", { class: "air-result-grid" });
    const directions = new Set(rows.map(r => `${r.origin}-${r.destination}`)).size;
    const body = Air.el("div", { class: "air-today-group__body" });
    const box = Air.el("details", { class: "air-today-group", id, name: "air-today-groups" }, [
      Air.el("summary", { class: "air-today-group__summary" }, [
        Air.el("div", { class: "air-today-group__heading" }, [
          Air.el("h2", { text: title }),
          Air.el("span", { class: "air-results-summary", text: `${directions}개 방향 · 노선·월 ${rows.length}건` })
        ]),
        Air.el("span", { class: "air-today-group__chevron", "aria-hidden": "true" })
      ]),
      body
    ]);
    if (!rows.length) {
      body.append(Air.emptyState(empty, "완료된 확인 기록이 들어오면 여기에 표시됩니다."));
      return box;
    }
    let next = 0;
    const more = Air.el("button", { class: "air-btn air-btn--ghost", type: "button" });
    function append() {
      const page = rows.slice(next, next + PAGE_SIZE);
      grid.append(...page.map(card));
      next += page.length;
      more.hidden = next >= rows.length;
      more.textContent = `더 보기 (남은 ${rows.length - next}건)`;
    }
    more.addEventListener("click", append);
    body.append(grid, Air.el("div", { class: "air-actions" }, [more]));
    append();
    return box;
  }

  function bindSectionNavigation(root) {
    const links = Array.from(root.querySelectorAll(".air-today-subnav a"));
    const groups = Array.from(root.querySelectorAll("details.air-today-group"));
    function syncSelection() {
      links.forEach(link => {
        const group = groups.find(panel => "#" + panel.id === link.hash);
        if (group && group.open) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    }
    // Existing bookmarks to the retired list now land on the default list.
    const supportedHash = hash => hash === "#daily-collection" ? "#near-term-first" : hash;
    function reveal(hash) {
      const group = groups.find(panel => "#" + panel.id === hash) || groups[0];
      if (!group) return null;
      groups.forEach(panel => { panel.open = panel === group; });
      syncSelection();
      return group;
    }
    links.forEach(link => link.addEventListener("click", event => {
      if (!event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) reveal(link.hash);
    }));
    groups.forEach(panel => panel.addEventListener("toggle", syncSelection));
    window.addEventListener("hashchange", () => {
      const hash = supportedHash(window.location.hash);
      if (!hash || groups.some(panel => "#" + panel.id === hash)) reveal(hash);
    });
    const hash = supportedHash(window.location.hash);
    const initial = reveal(hash);
    if (initial && "#" + initial.id === hash) initial.scrollIntoView();
  }

  async function init() {
    const root = document.getElementById("air-today-view");
    const queueLastSuccess = document.getElementById("air-queue-last-success");
    try {
      const [response] = await Promise.all([fetch("/api/air/today"), Air.airports().catch(() => {})]);
      const data = await response.json();
      if (!response.ok || !data.ok || !Array.isArray(data.items)) throw new Error("unavailable");
      const queue = data.items.filter(row => row.source === "queue");
      const latest = queue.reduce((max, row) => {
        const time = Date.parse(row.checked_at);
        return Number.isFinite(time) ? Math.max(max, time) : max;
      }, -Infinity);
      if (queueLastSuccess) queueLastSuccess.textContent = Number.isFinite(latest)
        ? `오늘 마지막으로 확인된 웹큐 조회: ${Air.fmtDateTime(new Date(latest).toISOString())} (한국시간).`
        : "오늘 성공한 웹큐 조회 기록이 아직 확인되지 않아요.";
      const nearTermFirst = data.items.filter(row => row.source === "near_term_first");
      root.replaceChildren(
        Air.el("p", { class: "air-inline-note", text: `한국시간 ${data.date} · 오늘 확인 기록과 최신 공개 좌석 표식입니다. 실제 잔여 좌석 수가 아닙니다.` }),
        ...(data.partial ? [Air.el("p", { class: "air-inline-note", text: "기록이 많아 오늘의 최신 기록부터 표시합니다." })] : []),
        Air.el("nav", { class: "air-today-subnav", "aria-label": "오늘의 좌석 갱신 종류" }, [
          Air.el("a", { href: "#near-term-first", text: "일등석 운항 노선 · 30일 이내 좌석" }),
          Air.el("a", { href: "#queue-refresh", text: "웹큐 갱신" })
        ]),
        section("near-term-first", "일등석 운항 노선 · 30일 이내 좌석",
          nearTermFirst, "오늘 확인한 30일 이내 일등석 운항 노선 좌석 기록이 없습니다."),
        section("queue-refresh", "웹큐 갱신", queue, "오늘 완료된 웹큐 기록이 없습니다")
      );
      bindSectionNavigation(root);
    } catch {
      if (queueLastSuccess) queueLastSuccess.textContent = "오늘 마지막 성공 조회 시각을 확인할 수 없어요.";
      root.replaceChildren(Air.emptyState("오늘의 갱신 내역을 불러오지 못했어요", "잠시 후 다시 열어 주세요. 기존 검색과 달력은 그대로 이용할 수 있습니다."));
    } finally {
      root.setAttribute("aria-busy", "false");
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
