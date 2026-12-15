(function () {
  "use strict";

  const PAGE_SIZE = 12;
  const KST_MS = 9 * 3600000;
  const DAY_MS = 86400000;
  const num = new Intl.NumberFormat("ko-KR");
  let pending = false, loadedAt = 0, loadedDate = "";
  const kst = (value) => {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms + KST_MS).toISOString() : "";
  };
  const day = () => new Date(Date.now() + KST_MS).toISOString().slice(0, 10);
  const yMonth = (v) => Number(v.slice(0, 4)) + "년 " + Number(v.slice(5, 7)) + "월";
  const addDays = (v, days = 1) => new Date(Date.parse(v + "T00:00:00Z") + days * DAY_MS).toISOString().slice(0, 10);
  const dottedDate = (v) => v.replace(/-/g, ".");
  // Match the directory's observation window; these are not the dates of the individual minima.
  const dailyScope = (observedDay) => "향후 30일 최저 · " + dottedDate(observedDay) + " ~ " + dottedDate(addDays(observedDay, 30));

  function cashInKrw(hotel) {
    const converted = Number(hotel.cashKrw);
    if (Number.isFinite(converted) && converted > 0) return converted;
    const amount = Number(hotel.cashAmount);
    return hotel.cashCurrency === "KRW" && Number.isFinite(amount) && amount > 0 ? amount : null;
  }
  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function rowCard(row) {
    const h = row.hotel;
    const card = node("article", "hcard");
    const brand = node("span", "hcard__brand", h.brandLabel || h.brandKo);
    brand.dataset.brand = h.brand;
    const head = node("div", "hcard__top");
    head.append(brand);
    card.append(head, node("h4", "hcard__name", h.name),
      node("div", "hcard__loc", [h.cityKo || h.city, h.countryKo || h.country].filter(Boolean).join(" · ")));
    const details = node("div", "hcard__note");
    details.append(node("div", "", row.scope), node("div", "", "확인 " + (kst(row.observedAt).slice(0, 10) === day() ? "오늘 " : "어제 ") + kst(row.observedAt).slice(11, 16) + " KST"));
    card.append(details);
    const label = row.rewardType === "standard" ? "스탠다드 객실" :
      row.rewardType === "premium" ? "프리미엄 객실" : "";
    const daily = !row.month;
    if (daily || label || row.points) {
      const summary = node("div", "hcard__main");
      if (daily) {
        const pointSummary = node("div");
        if (row.points) pointSummary.append(node("div", "hcard__points", num.format(row.points) + "P"));
        else pointSummary.append(node("div", "hcard__points hcard__points--none", "최저 포인트 미확인"));
        if (label) pointSummary.append(node("span", "sum-chip", label));
        const cash = row.cashKrw == null ? "최저 현금가 미확인" : "최저 현금가 ₩" + num.format(row.cashKrw);
        summary.append(pointSummary, node("div", "hcard__cash hcard__side", cash));
      } else {
        if (row.points) summary.append(node("div", "hcard__points", num.format(row.points) + "P"));
        if (label) summary.append(node("span", "sum-chip", label));
      }
      card.append(summary);
    }
    const actions = node("div", "hcard__actions");
    const month = node("button", "btn btn--ghost btn--sm", "월 전체 보기");
    month.type = "button";
    month.dataset.cal = h.code;
    // Daily cards are 30-day summaries, so open the regular current-month calendar.
    // Queue cards retain their exact saved month and guest count.
    month.dataset.calContext = row.month ? "today" : "directory";
    if (row.month) {
      month.dataset.calMonth = row.month;
      month.dataset.calAdults = row.adults;
    }
    actions.append(month);
    const link = node("a", "btn btn--sm", "힐튼에서 보기 ↗");
    link.href = row.checkIn && row.checkIn >= day()
      ? HotelApi.officialUrl(h.code, row.checkIn, addDays(row.checkIn), row.adults)
      : "https://www.hilton.com/en/hotels/" + h.code.toLowerCase() + "/";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    actions.append(link);
    card.append(actions);
    return card;
  }

  function group(title, rows, empty) {
    const section = node("section", "result hotel-today-group");
    const head = node("div", "result__head");
    head.append(node("h3", "result__title", title), node("span", "result__meta", rows.length + "건"));
    section.append(head);
    if (!rows.length) {
      section.append(node("p", "result__meta", empty));
      return section;
    }
    const grid = node("div", "cards");
    const footer = node("div", "hcard__actions hotel-today-more");
    const more = node("button", "btn btn--sm");
    more.type = "button";
    footer.append(more);
    section.append(grid, footer);
    let index = 0;
    function showMore() {
      grid.append(...rows.slice(index, index + PAGE_SIZE).map(rowCard));
      index += PAGE_SIZE;
      footer.hidden = index >= rows.length;
      more.textContent = "더 보기 (" + Math.max(0, rows.length - index) + "건)";
    }
    more.addEventListener("click", showMore);
    showMore();
    return section;
  }

  async function show(hotelsPromise) {
    const root = document.getElementById("hotel-today-results");
    const today = day();
    if (!root || pending || (loadedDate === today && Date.now() - loadedAt < 300000)) return;
    pending = true;
    root.setAttribute("aria-busy", "true");
    root.replaceChildren(node("p", "result__meta", "조회 기록을 불러오는 중입니다."));
    try {
      const [data, queue] = await Promise.all([hotelsPromise,
        fetch("/api/hotel/today", { signal: AbortSignal.timeout(8000) }).then(res => {
          if (!res.ok) throw new Error("today unavailable");
          return res.json();
        }).then(body => {
          if (!body.ok || body.date !== today || !Array.isArray(body.items)) throw new Error("invalid today");
          return body;
        }).catch(() => null)]);
      const hotels = new Map((data.hotels || [])
        .filter(h => h.status === "open" && !h.excluded && /^[A-Z0-9]{7}$/.test(h.code))
        .map(h => [h.code, h]));
      const daily = [];
      for (const h of hotels.values()) {
        // The directory is a rolling 30-day snapshot, not a month calendar.
        const observedDay = kst(h.observedAt).slice(0, 10);
        if (observedDay !== today ||
          !(Number(h.points) > 0 || Number(h.cashAmount) > 0 || h.soldOut === true)) continue;
        daily.push({ hotel: h, observedAt: h.observedAt, scope: dailyScope(observedDay),
          cashKrw: cashInKrw(h), points: Number(h.points) > 0 ? Number(h.points) : null,
          rewardType: String(h.rewardType || "").toLowerCase() });
      }
      const queued = (queue?.items || []).flatMap(v => {
        const hotel = hotels.get(v.hotelCode);
        if (!hotel || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v.month) || v.month < today.slice(0, 7) ||
            !Number.isInteger(v.adults) || v.adults < 1 || v.adults > 8 || !kst(v.observedAt)) return [];
        return [{ ...v, hotel, scope: yMonth(v.month) + " · 성인 " + v.adults + "명" }];
      });
      root.replaceChildren(
        group("최근 12시간 조회 결과", queued, queue ? "최근 12시간 동안 확인한 결과가 없어요." : "최근 12시간 조회 결과를 불러오지 못했어요."),
        ...(queue?.partial ? [node("p", "result__meta", "기록이 많아 최근 확인분부터 표시합니다.")] : []),
        group("일일 갱신", daily, "오늘 확인한 포인트·객실 기록이 아직 없어요.")
      );
      if (queue) { loadedAt = Date.now(); loadedDate = today; }
      else {
        const retry = node("button", "btn btn--sm", "최근 12시간 조회 결과 다시 불러오기");
        retry.type = "button";
        retry.addEventListener("click", () => show(hotelsPromise));
        root.firstElementChild.append(retry);
      }
    } catch {
      root.replaceChildren(node("p", "result__meta", "오늘의 호텔을 불러오지 못했어요. 잠시 후 다시 열어 주세요."));
    } finally {
      pending = false;
      root.setAttribute("aria-busy", "false");
    }
  }
  window.HotelToday = { show };
})();
