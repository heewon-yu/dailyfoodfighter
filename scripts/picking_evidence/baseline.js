/* 이달의 카드지도 — 피킹률 계산기 (정적 페이지 보강용)
   데이터: /card/picking/picking-data.json
   - 누락/NaN/콤마 입력 방어, 모드 전환, 직접 계산, 카드별 바우처·캐시백 수정 */
(function () {
  "use strict";
  var cfg = null;

  function n(v) {
    var x = parseFloat(String(v == null ? "" : v).replace(/,/g, ""));
    return isFinite(x) && x > 0 ? x : 0;
  }
  function won(x) { return Math.round(x).toLocaleString("ko-KR") + "원"; }
  function fmtInput(el) {
    var raw = String(el.value || "").replace(/[^0-9]/g, "");
    if (raw.length > 1) raw = raw.replace(/^0+/, "");
    el.value = raw ? Number(raw).toLocaleString("ko-KR") : "";
  }
  function q(id) { return document.getElementById(id); }

  function voucherOf(card, ov) {
    if (ov && Object.prototype.hasOwnProperty.call(ov, card.name)) return ov[card.name];
    if (card.voucherVariable) return card.voucherConservative || 0;
    return card.voucherFixed || 0;
  }
  function cashOf(card, cb) {
    if (cb && Object.prototype.hasOwnProperty.call(cb, card.name)) return cb[card.name];
    return card.cashback || 0;
  }

  function calc(card, spends, ov, cb) {
    var monthly = 0, rows = [], total = 0, excluded = 0, groups = {};
    cfg.categories.forEach(function (c) { total += spends[c.key] || 0; });
    cfg.categories.forEach(function (c) {
      var spend = spends[c.key] || 0, r = card.cats[c.key];
      if (!r || spend <= 0) return;
      var cap = (r.cap === null || r.cap === undefined) ? r.assumedCap : r.cap;
      var gain = Math.min(spend * r.rate / 100, cap);
      rows.push({ label: c.label, spend: spend, rate: r.rate, cap: cap, assumed: (r.cap === null || r.cap === undefined), gain: gain, basis: r.basis });
      if (r.group) {
        var g = groups[r.group] || (groups[r.group] = { gain: 0, cap: cap });
        g.gain += gain; g.cap = Math.min(g.cap, cap);
      } else {
        monthly += gain;
      }
    });
    Object.keys(groups).forEach(function (k) { monthly += Math.min(groups[k].gain, groups[k].cap); });
    (card.perfExcluded || []).forEach(function (k) { excluded += spends[k] || 0; });
    var counted = total - excluded, disc = 0;
    if (card.discountCounts === false) { disc = monthly; counted -= monthly; }
    var met = counted >= card.preMonth;
    var monthlyMet = met ? monthly : 0;
    var v = voucherOf(card, ov);
    var cash = cashOf(card, cb);
    var annualNet = monthlyMet * 12 + v - card.annualFee;
    var firstNet = annualNet + cash;
    var yearSpend = total * 12;
    return {
      name: card.name, issuer: card.issuer, preText: card.preMonthText, preMonth: card.preMonth,
      monthly: monthlyMet, rows: rows, met: met, counted: counted, excluded: excluded, disc: disc,
      fee: card.annualFee, voucher: v, voucherNote: card.voucherNote || "", voucherItems: card.voucherItems || [],
      voucherVariable: !!card.voucherVariable,
      cashback: cash, cashbackNote: card.cashbackNote || "",
      benefits: card.benefits || [], perfOut: card.perfOut || [], perfIn: card.perfIn || [],
      perfDiscount: card.perfDiscount || "", perfExcluded: card.perfExcluded || [], discountCounts: card.discountCounts,
      annualNet: annualNet, firstNet: firstNet, monthlyNet: annualNet / 12,
      monthlyRate: total ? monthlyMet / total * 100 : 0,
      maintainRate: yearSpend ? annualNet / yearSpend * 100 : 0,
      firstRate: yearSpend ? firstNet / yearSpend * 100 : 0
    };
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '\"': "&quot;" }[c];
    });
  }

  function voucherBlock(r) {
    if (!(r.voucher || r.voucherNote || (r.voucherItems || []).length)) return '<div class="wide"><dt>바우처·숙박권·포인트</dt><dd><span class="pick-note">해당 없음 — 할인·적립 중심 카드</span></dd></div>';
    var head = r.voucher
      ? '<b>' + won(r.voucher) + '</b> <span class="pick-note">· ' + (r.voucherVariable ? "변동 가치(숙박권·포인트)" : "정액 바우처") + ' · 연 1회 기준</span>'
      : '<b>금액 미확인</b> <span class="pick-note">· 카드사 공지 확인</span>';
    var note = r.voucherNote ? '<span class="pick-sheet__vnote">' + esc(r.voucherNote) + '</span>' : "";
    var items = "";
    if ((r.voucherItems || []).length) {
      items = '<ul class="pick-sheet__vitems">' + r.voucherItems.map(function (x) {
        return '<li>' + esc(x.item) + ' — ' + won(x.value) + ' <span class="pick-note">(' + esc(x.basis) + ')</span></li>';
      }).join("") + '</ul>';
    }
    return '<div class="wide"><dt>바우처·숙박권·포인트</dt><dd>' + head + note + items + '</dd></div>';
  }

  /* 카드 1장당 1개 통합 장표 — 정적 페이지(scripts/build_picking.py)와 같은 구성 */
  function sheetHtml(rows) {
    var html = '<h3>계산 결과 — 카드별 통합 장표 TOP 5</h3>';
    rows.forEach(function (r, i) {
      var pros = (r.benefits || []).map(function (b) { return '<li>' + esc(b) + '</li>'; }).join("") || '<li>확인된 핵심 혜택 문구가 없습니다.</li>';
      var outs = (r.perfOut || [])[0] || "카드사 상품설명서 확인 필요";
      var disc = r.preMonth === 0 ? "실적 조건이 없는 카드입니다."
        : (r.discountCounts === false ? "실적 제외 — 할인받은 이용금액 전체가 전월실적에서 빠집니다."
          : "실적 포함 — 할인받은 결제도 승인금액 기준으로 실적에 잡힙니다.");
      var countedNote = [];
      if ((r.perfExcluded || []).length) countedNote.push('제외 ' + r.perfExcluded.length + '개 항목');
      if (r.disc) countedNote.push('할인 결제건 ' + won(r.disc) + ' 차감');
      var gainRows = (r.rows || []).filter(function (x) { return x.gain > 0; }).map(function (x) {
        return '<li>' + esc(x.label) + ' ' + won(x.spend) + ' × ' + x.rate + '% = ' + won(x.gain)
          + ' <span class="pick-note">(월 한도 ' + won(x.cap) + (x.assumed ? ' 가정' : ' 확인') + ')</span>'
          + ' <span class="pick-note">— ' + esc(x.basis) + '</span></li>';
      }).join("") || '<li>이 조건에서 확인된 할인·적립 항목이 없습니다.</li>';
      html += '<article class="pick-sheet"><header class="pick-sheet__head">'
        + '<span class="pick-sheet__rank">' + (i + 1) + '</span>'
        + '<div class="pick-sheet__title"><h3>' + esc(r.name) + '</h3><p>' + esc(r.issuer) + ' · 전월실적 ' + esc(r.preText || "무실적") + '</p></div>'
        + '<div class="pick-sheet__rate"><b>' + r.monthlyRate.toFixed(2) + '%</b><small>월 순수 피킹률</small></div>'
        + '</header><dl class="pick-sheet__grid">'
        + '<div><dt>피킹률</dt><dd>월 순수 <b>' + r.monthlyRate.toFixed(2) + '%</b> · 유지 <b>' + r.maintainRate.toFixed(2) + '%</b> · 1년차 <b>' + r.firstRate.toFixed(2) + '%</b></dd></div>'
        + '<div><dt>연회비</dt><dd>' + (r.fee ? won(r.fee) : "없음") + '</dd></div>'
        + '<div><dt>월 혜택</dt><dd><b>' + won(r.monthly) + '</b> <span class="pick-note">· 연 ' + won(r.monthly * 12) + '</span></dd></div>'
        + '<div><dt>연 혜택</dt><dd>연 순혜택 <b>' + won(r.annualNet) + '</b> <span class="pick-note">· 월 체감 ' + won(r.monthlyNet) + '</span><br><span class="pick-note">1년차 순혜택 ' + won(r.firstNet) + '</span>'
        + (r.cashback ? '<br><span class="pick-note">1년차에 신규 캐시백 ' + won(r.cashback) + ' 포함</span>' : '') + '</dd></div>'
        + '<div class="wide"><dt>전월실적 / 인정액</dt><dd>' + esc(r.preText || "무실적") + ' 기준 · 인정 <b>' + won(r.counted) + '</b> <b class="' + (r.met ? "ok" : "ng") + '">' + (r.met ? "충족" : "미달") + '</b>'
        + (countedNote.length ? ' <span class="pick-note">(' + countedNote.join(' · ') + ')</span>' : '') + '</dd></div>'
        + voucherBlock(r)
        + '</dl><div class="pick-sheet__cols">'
        + '<div class="pick-sheet__pros"><h4>장점</h4><ul>' + pros + '</ul></div>'
        + '<div class="pick-sheet__cons"><h4>유의사항</h4><ul>'
        + '<li><b>전월실적 제외</b> — ' + esc(outs) + '</li>'
        + '<li><b>할인·적립 결제건</b> — ' + esc(disc) + '</li>'
        + '<li><b>1년차 캐시백</b> — ' + esc(r.cashbackNote || "진행 중인 신규 발급 캐시백 없음") + '</li>'
        + '</ul></div></div>'
        + '<details class="pick-sheet__ev"><summary>항목별 산출 근거 보기</summary><ul class="pick-evidence">' + gainRows + '</ul></details>'
        + '</article>';
    });
    return html;
  }

  function render() {
    var spends = {}, ov = {}, cb = {};
    document.querySelectorAll("input[data-cat]").forEach(function (i) { spends[i.getAttribute("data-cat")] = n(i.value); });
    var total = 0;
    cfg.categories.forEach(function (c) { total += spends[c.key] || 0; });
    var totalEl = q("pick-total");
    if (totalEl) totalEl.textContent = "월 총사용액 " + won(total);
    var res = cfg.cards.map(function (c) { return calc(c, spends, ov, cb); });
    res.sort(function (a, b) { return b.monthlyRate - a.monthlyRate || b.monthly - a.monthly; });
    var out = q("pick-live");
    if (out) {
      out.innerHTML = sheetHtml(res.slice(0, 5));
      out.hidden = false;
      var st = q("pick-static");
      if (st) st.hidden = true;
    }
  }

  function manual() {
    var spend = n((q("m-spend") || {}).value), benefit = n((q("m-benefit") || {}).value),
        fee = n((q("m-fee") || {}).value), voucher = n((q("m-voucher") || {}).value),
        cash = n((q("m-cashback") || {}).value), bonus = n((q("m-bonus") || {}).value);
    var annualNet = benefit + voucher + bonus - fee, firstNet = annualNet + cash;
    var set = function (id, v) { var el = q(id); if (el) el.textContent = v; };
    set("m-r1", (spend ? benefit / spend * 100 : 0).toFixed(2) + "%");
    set("m-r2", (spend ? annualNet / spend * 100 : 0).toFixed(2) + "%");
    set("m-r3", (spend ? firstNet / spend * 100 : 0).toFixed(2) + "%");
    set("m-r4", won(annualNet / 12));
    set("m-r5", won(annualNet));
    set("m-r6", won(firstNet));
  }

  function selectMode(isManual) {
    var m = q("mpanel-manual"), t = q("mpanel-top5"), b1 = q("mtab-manual"), b2 = q("mtab-top5");
    if (m) m.hidden = !isManual;
    if (t) t.hidden = isManual;
    if (b1) b1.setAttribute("aria-selected", isManual ? "true" : "false");
    if (b2) b2.setAttribute("aria-selected", isManual ? "false" : "true");
  }

  function bind() {
    ["m-spend", "m-benefit", "m-fee", "m-voucher", "m-cashback", "m-bonus"].forEach(function (id) {
      var el = q(id);
      if (!el) return;
      el.addEventListener("input", function () { fmtInput(el); manual(); });
    });
    manual();
    var b1 = q("mtab-manual"), b2 = q("mtab-top5");
    if (b1) b1.addEventListener("click", function () { selectMode(true); });
    if (b2) b2.addEventListener("click", function () { selectMode(false); });
    selectMode(true);
    var form = q("pick-form");
    if (form) {
      form.addEventListener("input", function (e) {
        if (e.target && e.target.getAttribute && e.target.getAttribute("data-cat") !== null) fmtInput(e.target);
      });
    }
    var calcBtn = q("pick-calc");
    if (calcBtn) calcBtn.addEventListener("click", function (e) { e.preventDefault(); render(); });
    var presetBtn = q("pick-preset");
    if (presetBtn) presetBtn.addEventListener("click", function () {
      document.querySelectorAll("input[data-cat]").forEach(function (i) {
        var v = cfg.preset[i.getAttribute("data-cat")] || 0;
        i.value = v ? Number(v).toLocaleString("ko-KR") : "";
      });
      render();
    });
  }

  fetch("/card/picking/picking-data.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (data) { cfg = data; bind(); })
    .catch(function () {
      var out = q("pick-live");
      if (out) {
        out.hidden = false;
        out.innerHTML = '<p class="pick-note">계산 데이터를 불러오지 못했습니다. 아래 예시 결과 표를 참고하세요.</p>';
      }
    });
})();
