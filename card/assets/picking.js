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
      name: card.name, issuer: card.issuer, preText: card.preMonthText,
      monthly: monthlyMet, rows: rows, met: met, counted: counted, excluded: excluded, disc: disc,
      fee: card.annualFee, voucher: v, voucherNote: card.voucherNote || "", voucherItems: card.voucherItems || [],
      cashback: cash, cashbackNote: card.cashbackNote || "",
      annualNet: annualNet, firstNet: firstNet, monthlyNet: annualNet / 12,
      monthlyRate: total ? monthlyMet / total * 100 : 0,
      maintainRate: yearSpend ? annualNet / yearSpend * 100 : 0,
      firstRate: yearSpend ? firstNet / yearSpend * 100 : 0
    };
  }

  function sheet(rows) {
    var html = '<h3>계산 결과 — 유지 피킹률 TOP 5</h3><div class="pick-report" role="table">'
      + '<div class="pick-report__head"><span>순위</span><span>카드</span><span>전월실적</span><span>월 혜택</span><span>바우처·연회비·캐시백</span><span>피킹률</span><span>순혜택</span></div>';
    rows.forEach(function (r, i) {
      var vtxt = r.voucher ? won(r.voucher) : (r.voucherNote ? "미확인" : "0원");
      html += '<article class="pick-row' + (r.met ? "" : " pick-row--miss") + '">'
        + '<div class="pick-row__rank">' + (i + 1) + '</div>'
        + '<div class="pick-row__card"><strong>' + r.name + '</strong><span>' + r.issuer + '</span></div>'
        + '<div class="pick-row__cell"><span class="k">전월실적</span><span class="v">' + (r.preText || "무실적") + ' 기준 · 인정 ' + won(r.counted) + ' <b class="' + (r.met ? "ok" : "ng") + '">' + (r.met ? "충족" : "미달") + '</b></span></div>'
        + '<div class="pick-row__cell"><span class="k">월 혜택</span><span class="v"><b>' + won(r.monthly) + '</b></span></div>'
        + '<div class="pick-row__cell"><span class="k">바우처·연회비·캐시백</span><span class="v">' + vtxt + ' · ' + (r.fee ? won(r.fee) : "0원") + ' · ' + (r.cashback ? won(r.cashback) : "—") + '</span></div>'
        + '<div class="pick-row__cell"><span class="k">피킹률</span><span class="v">유지 <b>' + r.maintainRate.toFixed(2) + '%</b><br>1년차 ' + r.firstRate.toFixed(2) + '%</span></div>'
        + '<div class="pick-row__cell"><span class="k">순혜택</span><span class="v">월 ' + won(r.monthlyNet) + '<br>연 <b>' + won(r.annualNet) + '</b></span></div>'
        + '</article>';
    });
    return html + '</div><p class="pick-note">‘인정’은 입력 소비에서 실적 제외 항목과 할인 결제건을 뺀 금액입니다.</p>';
  }

  function detail(rows) {
    var html = '<h3 class="pick-sub">TOP 5 카드별 강점·유의사항</h3>';
    rows.forEach(function (r, i) {
      html += '<article class="cmp-card"><h3><span class="cmp-rank">' + (i + 1) + '</span> ' + r.name + '<span class="cmp-issuer">' + r.issuer + '</span></h3><dl class="pick-facts">'
        + '<div><dt>전월실적</dt><dd>기준 ' + (r.preText || "무실적") + ' · 인정 ' + won(r.counted) + ' → <b>' + (r.met ? "충족" : "미달") + '</b></dd></div>'
        + '<div><dt>이때 받는 혜택</dt><dd>월 할인·적립 ' + won(r.monthly) + (r.rows.length ? '<ul class="pick-evidence">' + r.rows.map(function (x) { return '<li>' + x.label + ' ' + won(x.spend) + ' × ' + x.rate + '% = ' + won(x.gain) + ' <span class="pick-note">(' + x.basis + ')</span></li>'; }).join("") + '</ul>' : "") + '</dd></div>'
        + '<div><dt>연 단위</dt><dd>바우처 ' + (r.voucher ? won(r.voucher) : "0원") + (r.voucherNote ? '<br><span class="pick-note">' + r.voucherNote + '</span>' : "") + '<br>연회비 ' + (r.fee ? won(r.fee) : "없음") + ' · 캐시백 ' + (r.cashback ? won(r.cashback) : "해당 없음") + (r.cashbackNote ? '<br><span class="pick-note">' + r.cashbackNote + '</span>' : "") + '</dd></div>'
        + '<div><dt>피킹률</dt><dd>유지 ' + r.maintainRate.toFixed(2) + '% · 1년차 ' + r.firstRate.toFixed(2) + '%</dd></div>'
        + '<div><dt>순혜택</dt><dd>월 체감 ' + won(r.monthlyNet) + ' · 연 ' + won(r.annualNet) + ' · 1년차 ' + won(r.firstNet) + '</dd></div>'
        + '</dl></article>';
    });
    return html;
  }

  function render() {
    var spends = {}, ov = {}, cb = {};
    document.querySelectorAll("input[data-cat]").forEach(function (i) { spends[i.getAttribute("data-cat")] = n(i.value); });
    document.querySelectorAll("input[data-voucher-card]").forEach(function (i) { if (String(i.value).trim()) ov[i.getAttribute("data-voucher-card")] = n(i.value); });
    document.querySelectorAll("input[data-cashback-card]").forEach(function (i) { if (String(i.value).trim()) cb[i.getAttribute("data-cashback-card")] = n(i.value); });
    var total = 0;
    cfg.categories.forEach(function (c) { total += spends[c.key] || 0; });
    var totalEl = q("pick-total");
    if (totalEl) totalEl.textContent = "월 총사용액 " + won(total);
    var res = cfg.cards.map(function (c) { return calc(c, spends, ov, cb); });
    res.sort(function (a, b) { return b.maintainRate - a.maintainRate || b.monthly - a.monthly; });
    var out = q("pick-live");
    if (out) {
      out.innerHTML = sheet(res.slice(0, 5)) + detail(res.slice(0, 5));
      out.hidden = false;
    }
  }

  function manual() {
    var spend = n((q("m-spend") || {}).value), benefit = n((q("m-benefit") || {}).value),
        fee = n((q("m-fee") || {}).value), voucher = n((q("m-voucher") || {}).value),
        cash = n((q("m-cashback") || {}).value);
    var annualNet = benefit + voucher - fee, firstNet = annualNet + cash;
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
    ["m-spend", "m-benefit", "m-fee", "m-voucher", "m-cashback"].forEach(function (id) {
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
    document.querySelectorAll("input[data-voucher-card], input[data-cashback-card]").forEach(function (i) {
      i.addEventListener("input", function () { fmtInput(i); render(); });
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
