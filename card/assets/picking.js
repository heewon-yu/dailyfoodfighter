/* 이달의 카드지도 — 피킹률 계산기 (정적 페이지 보강용)
   데이터: /card/picking/picking-data.json
   - 누락/NaN/콤마 입력 방어, 모드 전환, 직접 계산, 카드별 바우처·캐시백 수정 */
(function () {
  "use strict";
  var cfg = null;

  function n(v) {
    var x = Number(String(v == null ? "" : v).replace(/,/g, ""));
    return isFinite(x) && x > 0 ? x : 0;
  }
  function won(x) { return Math.round(x).toLocaleString("ko-KR") + "원"; }
  function fmtInput(el) {
    var value = String(el.value || "").trim();
    var raw = /^[-−]/.test(value) ? "" : value.replace(/[^0-9]/g, "");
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

  function componentRows(card, spends, counted, eligibleTransit, qualified) {
    var excluded = new Set(card.componentExcluded || []);
    var eligible = Object.create(null);
    cfg.categories.forEach(function (c) {
      if (!excluded.has(c.key)) eligible[c.key] = n(spends[c.key]);
    });
    if (card.knownTransit === false && eligible.transit !== undefined) eligible.transit = Math.min(eligible.transit, eligibleTransit || 0);
    function subset(key) {
      var keys = (cfg.qualifiedFields || {})[key] || [];
      return Math.min(n((qualified || {})[key]), keys.reduce(function(total,k) { return total + (eligible[k] || 0); }, 0));
    }
    var rows = [];
    card.components.forEach(function (part) {
      if (counted < (part.previous || 0)) return;
      var keys = part.keys || Object.keys(eligible);
      var subtotal = keys.reduce(function (sum, k) { return sum + (part.domesticOnly && k === "overseas" ? 0 : (eligible[k] || 0)); }, 0);
      if (part.subset) subtotal = subset(part.subset);
      if (part.excludeSubset) subtotal = Math.max(0, subtotal - subset(part.excludeSubset));
      if (!subtotal) return;
      var value = part.value;
      (part.valueTiers || []).forEach(function (tier) { if (counted >= tier[0]) value = tier[1]; });
      var units = (part.capSpend == null ? subtotal : Math.min(subtotal, part.capSpend)) / part.unit;
      if (part.rounding === "half_up") units = Math.floor(units + 0.5);
      if (part.rounding === "ceil") units = Math.ceil(units);
      if (part.rounding === "floor") units = Math.floor(units);
      var limit = part.capUnits;
      (part.capTiers || []).forEach(function (tier) { if (counted >= tier[0]) limit = tier[1]; });
      var cap = part.capSpend != null ? part.capSpend / part.unit * value : limit == null ? (part.capWon == null ? null : part.capWon) : Math.round(limit * value * 1e8) / 1e8;
      var raw = units * value;
      rows.push({key:"component", label:part.label, scope:part.scope, spend:subtotal, rate:value / part.unit * 100,
        cap:cap, assumed:false, gain:cap == null ? raw : Math.min(raw, cap),
        basis:"카드사 공식 기본 조건 · 적용 대상 결제만" + (part.rounding === "half_up" ? " · 마일은 월 단위 반올림" : part.rounding === "ceil" ? " · 청구 구분별 마일 올림" : "")});
    });
    var sharedCap = null;
    (card.componentSharedCapTiers || []).forEach(function(tier) { if (counted >= tier[0]) sharedCap = tier[1]; });
    if (sharedCap != null) {
      var sharedTotal = rows.reduce(function(total,row) { return total + row.gain; },0);
      rows.forEach(function(row) {
        if (sharedTotal > sharedCap) row.gain *= sharedCap/sharedTotal;
        row.groupCap = sharedCap;
      });
    }
    return rows;
  }

  function txTier(tiers, previous) {
    var result = null;
    (tiers || []).forEach(function(pair){ if (previous >= pair[0]) result = pair[1]; });
    return result;
  }
  var wonInteger = /^(?:[0-9]{1,11}|[0-9]{1,3}(?:,[0-9]{3}){1,3})$/;
  function txGroup(raw, dated, ordered) {
    if (typeof raw !== "string" || raw.length > 3500) throw Error("format");
    var tokens = raw.trim() ? raw.trim().split(/\s+/) : [];
    if (tokens.length > 100) throw Error("length");
    return tokens.map(function(token) {
      if (ordered) {
        var order = /^([0-9]{1,2})\.([0-9]{1,3}):(.+)$/.exec(token);
        if (!order || n(order[1]) < 1 || n(order[1]) > 31 || n(order[2]) < 1 || !wonInteger.test(order[3]) || n(order[3]) < 1) throw Error("order");
        return [n(order[1])*1000+n(order[2]),n(order[3])];
      }
      var m = /^(?:([0-9]{1,2}):)?([0-9]{1,11}|[0-9]{1,3}(?:,[0-9]{3}){1,3})$/.exec(token);
      if (!m || !!m[1] !== !!dated) throw Error("format");
      var day = m[1] ? Number(m[1]) : null, amount = n(m[2]);
      if (!(amount > 0) || (day != null && (day < 1 || day > 31))) throw Error("range");
      return [day, amount];
    });
  }
  function nhDiscountRows(ordered, realPrior) {
    var baseUsed=0, lifeUsed=0, daily={}, life={}, rows=new Map();
    ordered.forEach(function(tx){
      var day=Math.floor(tx[0]/1000), amount=tx[1], g=tx[2], dayUsed=daily[day] || 0, area=g.life;
      var base=Math.min(10000-dayUsed,40000-baseUsed,amount*(g.baseRate || 0)/100);
      var special=area && realPrior >= 400000 ? Math.min(5000-(life[area] || 0),20000-lifeUsed,amount*g.rate/100) : 0;
      var useLife=special > 0 && special >= base, gain=useLife ? special : base;
      if (!gain) return;
      if (useLife) {
        lifeUsed += gain;
        life[area]=(life[area] || 0)+gain;
      } else {
        baseUsed += gain;
        daily[day]=dayUsed+gain;
      }
      var key=g.key+(useLife ? "_life" : "_base");
      if (!rows.has(key)) rows.set(key,{key:key,label:g.label+(useLife ? " (생활)" : " (기본)"),spend:0,
        rate:useLife ? g.rate : g.baseRate,cap:useLife ? 5000 : 40000,assumed:false,gain:0,pool:null,basis:"결제 순서별 기본·생활 중 큰 할인 하나"});
      rows.get(key).gain += gain;
      rows.get(key).spend += amount;
    });
    return Array.from(rows.values());
  }
  function txEvaluate(rule, spends, detail) {
    function state(status, prior, rows) { return {status:status, prior:prior, rows:rows || []}; }
    if (!detail) return state("needs_detail",null);
    var priorText = rule.noPriorInput ? "0" : typeof detail.previous === "string" ? detail.previous.trim() : "";
    var graceParts = rule.gracePrior && /^발급유예(?:\s+([0-9,]+))?$/.exec(priorText);
    var grace = graceParts && (!graceParts[1] || rule.graceActualPrior), defaultPrior = !priorText && rule.optionalPrior;
    if (grace && graceParts[1] && !wonInteger.test(graceParts[1])) return state("invalid_detail",null);
    if (!priorText && !defaultPrior) return state("needs_detail",null);
    if (!grace && !defaultPrior && !wonInteger.test(priorText)) return state("invalid_detail",null);
    var prior = grace ? Math.max(rule.gracePrior,n(graceParts[1] || "0")) : defaultPrior ? 0 : n(priorText);
    if (rule.thresholdIsCurrent && prior > Object.values(spends).reduce(function(a,b){return a+b;},0)) return state("invalid_detail",null);
    if (prior < rule.minPrior) return state("unmet",prior);
    var data = detail.groups || {}, totals = {}, parsed = {};
    if (!Object.keys(data).some(function(k) { return typeof data[k] === "string" && data[k].trim(); })) return state("needs_detail",prior);
    try {
      rule.groups.forEach(function(g) {
        parsed[g.key] = txGroup(data[g.key] === undefined ? "" : data[g.key],g.daily,rule.orderedBenefit);
        if (g.singleEntry && parsed[g.key].length > 1) throw Error("single");
        var subtotal = parsed[g.key].reduce(function(sum,tx){return sum+tx[1];},0);
        if (g.overlaysPrincipal) {
          var overlayLimit = Object.keys(spends).reduce(function(sum,k){
            return sum + (["rent","utility","tax"].includes(k) ? 0 : n(spends[k]));
          }, 0);
          if (subtotal > overlayLimit) throw Error("overlay total");
        } else {
          totals[g.category] = (totals[g.category] || 0) + subtotal;
        }
      });
      if (Object.keys(totals).some(function(k){return totals[k]>n(spends[k]);})) throw Error("total");
      if ((rule.choiceGroups || []).filter(function(keys){
        return keys.some(function(k){ return parsed[k].length; });
      }).length > 1) throw Error("choice");
      if (rule.aggregateBenefit) {
        if (defaultPrior && rule.groups.some(function(g){return g.requiresPrior && parsed[g.key].length;})) return state("needs_detail",null);
        var model = rule.aggregateBenefit, aggregate = rule.groups.filter(function(g){return prior >= (g.minPrior || 0);})
          .reduce(function(total,g){return total+parsed[g.key].reduce(function(a,tx){return a+tx[1];},0);},0);
        if (aggregate <= 0 && Object.values(parsed).some(function(rows){return rows.length;})) return state("unmet",prior);
        if (aggregate <= 0) return state("needs_detail",prior);
        var value = model.value == null ? 1 : model.value;
        if (model.valuationDivisor) {
          var valField = rule.extraField, valInput = (detail.extra || {})[valField.key];
          if (typeof valInput !== "string" || !valInput.trim()) return state("needs_detail",prior);
          if (!wonInteger.test(valInput.trim()) || n(valInput) < (valField.min || 1) || n(valInput) > valField.max) throw Error("invalid point value");
          value = n(valInput)/model.valuationDivisor;
        }
        var gain = model.tiers ? txTier(model.tiers,aggregate) || 0 : (model.rounding === "complete_units" ? Math.floor(aggregate/model.unit) : Math.floor((aggregate*2+model.unit)/(model.unit*2)))*value;
        return state("calculated",prior,[{key:"aggregate",label:model.label,spend:aggregate,gain:gain,
          rate:gain/aggregate*100,assumed:model.rounding === "complete_units" || !!model.valuationDivisor,basis:model.valuationDivisor ? "공식 합산 · 입력한 포인트 가치" : model.rounding === "complete_units" ? "공식 합산 단위 · 소수 미산정" : "카드사 공식 합산 조건"}]);
      }
      if (rule.orderedBenefit === "nh-discount") {
        var ordered = rule.groups.flatMap(function(g){return parsed[g.key].map(function(tx){return [tx[0],tx[1],g];});})
          .sort(function(a,b){return a[0]-b[0];});
        if (new Set(ordered.map(function(row){return row[0];})).size !== ordered.length) throw Error("duplicate order");
        return state("calculated",prior,nhDiscountRows(ordered,grace ? n(graceParts[1] || "0") : prior));
      }
      var chosenDays = {};
      rule.groups.forEach(function(g){
        if (!g.dailyExclusive) return;
        var bucket = chosenDays[g.dailyExclusive] || (chosenDays[g.dailyExclusive] = {});
        parsed[g.key].forEach(function(tx){
          if (tx[1] < (g.minAmount || 1)) return;
          if (bucket[tx[0]] && bucket[tx[0]] !== g.key) throw Error("choose first eligible daily purchase");
          bucket[tx[0]] = g.key;
        });
      });
    } catch (e) { return state("invalid_detail",null); }
    if (defaultPrior && rule.groups.some(function(g){return (g.preferential || g.requiresPrior) && parsed[g.key].length;})) return state("needs_detail",null);
    var extra = {}, field = rule.extraField;
    if (field && rule.groups.some(function(g){return (g.extraCap === field.key || g.pointValueKey === field.key || (!grace && g.extraRate === field.key)) && parsed[g.key].length && prior >= (g.minPrior || 0);})) {
      var rawExtra = (detail.extra || {})[field.key];
      if (typeof rawExtra !== "string" || !rawExtra.trim()) return state("needs_detail",prior);
      if (!wonInteger.test(rawExtra.trim()) || n(rawExtra)<(field.min || 0) || n(rawExtra)>field.max || n(rawExtra) % (field.step || 1)) return state("invalid_detail",null);
      extra[field.key] = n(rawExtra);
    }
    var rows = [], pools = {}, pointCarry = 0;
    rule.groups.forEach(function(g) {
      if (prior < (g.minPrior || 0)) return;
      var used = 0, gain = 0, usedCount = 0, usedBonus = 0, seenPref = 0, gainPref = 0, days = new Set();
      var groupRate = g.extraRate && extra[g.extraRate] === 1 ? g.higherRate : g.rate;
      var activeRate = txTier(g.rateTiers,prior);
      if (activeRate != null) groupRate = activeRate;
      if (grace && g.graceRate != null) groupRate = g.graceRate;
      var count = txTier(g.countTiers,prior), cap = g.extraCap ? extra[g.extraCap] : txTier(g.capTiers,prior), spendCap = txTier(g.spendTiers,prior);
      parsed[g.key].forEach(function(tx) {
        var day = tx[0], amount = tx[1];
        if (amount < (g.minAmount || 1) || days.has(day) || (count != null && usedCount >= count)) return;
        if (day != null) days.add(day);
        usedCount += 1;
        var eligible = Math.min(amount,g.maxAmount == null ? amount : g.maxAmount);
        if (spendCap != null) eligible = Math.min(eligible,Math.max(0,spendCap-used));
        if (g.pool) {
          var poolUsed = pools[g.pool] || 0, poolLimit = txTier(rule.pools[g.pool].spendTiers,prior);
          if (poolLimit != null) eligible = Math.min(eligible,Math.max(0,poolLimit-poolUsed));
          pools[g.pool] = poolUsed + eligible;
        }
        used += eligible;
        var rate = groupRate;
        if (g.bonusAt != null && amount >= g.bonusAt && usedBonus < g.bonusCount) {
          rate += g.bonusRate; usedBonus++;
        }
        if (g.rateAt != null && amount >= g.rateAt) rate = g.higherRate;
        (g.amountRateTiers || []).forEach(function(pair){if (amount >= pair[0]) rate=pair[1];});
        var base = g.fixed == null ? eligible * rate / 100 : g.fixed, pref = g.preferential;
        if (g.mileUnit) base = (cfg.mileWon || 10) * Math.floor((2*eligible+g.mileUnit)/(2*g.mileUnit)) * (g.mileFactor || 1);
        if (pref && prior >= pref.prior && amount >= (pref.min || 1) && (pref.count == null || seenPref < pref.count)) {
          var alt = pref.fixed == null ? amount * pref.rate / 100 : pref.fixed;
          if (pref.cap != null) alt = Math.min(alt,Math.max(0,pref.cap-gainPref));
          if (alt > base) { base = alt; gainPref += alt; seenPref++; }
        }
        if (g.pointValueKey) {
          var pts = g.pointMode === "unit_carry" ? Math.floor(eligible/g.pointUnit)*g.pointCount : Math.floor((2*eligible*g.pointCount+g.pointUnit)/(2*g.pointUnit));
          if (g.pointMode === "unit_carry") pointCarry += eligible%g.pointUnit;
          gain += pts*extra[g.pointValueKey]/100;
        } else if (g.pointBasis) {
          var points = Math.floor((eligible * g.pointBasis + 5000) / 10000);
          gain += points * g.pointValue[0] / g.pointValue[1];
        } else {
          gain += g.roundHalfUp ? Math.floor(base+0.5) : base;
        }
      });
      if (used && g.addRate) gain += Math.min(g.addCap,used*g.addRate/100);
      if (used) rows.push({key:g.key,label:g.label,spend:used,rate:g.mileUnit ? (g.mileFactor || 1)*(cfg.mileWon || 10)*100/g.mileUnit : g.pointValueKey ? groupRate*extra[g.pointValueKey]/100 : g.pointBasis ? groupRate*g.pointValue[0]/g.pointValue[1] : groupRate,cap:cap,assumed:!!g.pointValueKey,
        gain:cap == null ? gain : Math.min(gain,cap),pool:g.pool,basis:g.pointMode === "unit_carry" ? "완성 적립 단위 · 입력한 포인트 가치" : g.pointValueKey ? "건별 포인트 반올림 · 입력한 포인트 가치" : g.mileUnit ? "납부한 이용건별 마일리지 반올림" : g.pointBasis ? "매입 건별 포인트 반올림 후 가치 환산" : g.addRate ? "기본 + 추가 적립(별도 한도)" : "직접 입력한 대상 거래에 건별·횟수 조건 적용"});
    });
    if (pointCarry) {
      var carry=rule.pointCarry, cpoints=Math.ceil(pointCarry/carry.unit)*carry.pointCount;
      rows.push({key:"point_carry",label:"절사 잔액 합산 후 다음 달 기본 포인트",spend:0,rate:0,
                 gain:cpoints*extra[carry.pointValueKey]/100,assumed:true,pool:null,basis:"공식 잔액 합산 · 입력한 포인트 가치"});
    }
    var mileage = rule.mileagePools;
    if (mileage) {
      var baseRows = rows.filter(function(r){return r.pool===mileage.basePool || r.pool===mileage.bonusPool;});
      if (baseRows.length) {
        var base = baseRows.reduce(function(sum,r){return sum+r.spend;},0);
        var bonus = baseRows.reduce(function(sum,r){return sum+(r.pool===mileage.bonusPool?r.spend:0);},0);
        rows = rows.filter(function(r){return !baseRows.includes(r);});
        [["base_miles","기본 마일리지",base,null],["bonus_miles","해외·국내면세점 추가 마일리지",bonus,mileage.bonusMaxMiles]].forEach(function(entry){
          if (!entry[2]) return;
          var units = Math.floor((2*entry[2]+mileage.unit)/(2*mileage.unit));
          if (entry[3]!=null) units = Math.min(entry[3],units);
          rows.push({key:entry[0],label:entry[1],spend:entry[2],rate:mileage.mileWon*100/mileage.unit,
            cap:entry[3]==null ? null : entry[3]*mileage.mileWon,assumed:false,gain:units*mileage.mileWon,
            basis:"결제월 적립 대상 총액을 합산해 별도 반올림"});
        });
      }
    }
    Object.keys(rule.pools || {}).forEach(function(pool) {
      var cap = txTier(rule.pools[pool].gainTiers,prior);
      if (cap == null) return;
      var selected = rows.filter(function(row){return row.pool===pool;});
      var total = selected.reduce(function(sum,row){return sum+row.gain;},0);
      selected.forEach(function(row){ row.groupCap=cap; if(total>cap) row.gain*=cap/total; });
    });
    (rule.combinedCaps || []).forEach(function(combo){
      var limit = txTier(combo.gainTiers,prior);
      if (limit == null) return;
      var picked = rows.filter(function(r){return combo.pools.includes(r.pool);});
      var gross = picked.reduce(function(sum,r){return sum+r.gain;},0);
      picked.forEach(function(r){r.combinedCap=limit; if (gross>limit) r.gain*=limit/gross;});
    });
    var shared = txTier(rule.capTiers,prior);
    if (shared != null) {
      var value = rows.reduce(function(sum,r){return sum+r.gain;},0);
      rows.forEach(function(r){r.groupCap=shared; if (value>shared) r.gain *= shared/value;});
    }
    return state("calculated",prior,rows);
  }

  function calc(card, spends, ov, cb, priorEligible, eligibleTransit, qualified, transactionDetail) {
    var monthly = 0, rows = [], total = 0, excluded = 0, groups = {}, subRemaining = {};
    cfg.categories.forEach(function (c) { total += n(spends[c.key]); });
    cfg.categories.forEach(function (c) {
      var spend = n(spends[c.key]), r = card.cats[c.key];
      if (c.key === "transit" && card.requiresEligibleTransit) spend = Math.min(spend, n(eligibleTransit));
      if (!r || spend <= 0) return;
      var unknownCap = (r.cap === null || r.cap === undefined) && !r.unlimited;
      var cap = unknownCap ? r.assumedCap : (r.cap == null ? null : r.cap);
      var raw = spend * r.rate / 100;
      var gain = cap == null ? raw : Math.min(raw, cap);
      if (r.subGroup) {
        var available = subRemaining[r.subGroup] ?? r.subGroupCap;
        gain = Math.min(gain, available);
        subRemaining[r.subGroup] = available - gain;
      }
      var row = { key: c.key, label: c.label, spend: spend, rate: r.rate, cap: cap, assumed: unknownCap, gain: gain, basis: r.basis };
      rows.push(row);
      if (r.group) {
        var groupCap = r.groupCap == null ? cap : r.groupCap;
        var g = groups[r.group] || (groups[r.group] = { gain: 0, cap: groupCap, rows: [] });
        g.gain += gain; g.rows.push(row);
        if (groupCap != null) g.cap = g.cap == null ? groupCap : Math.min(g.cap, groupCap);
      } else {
        monthly += gain;
      }
    });
    Object.keys(groups).forEach(function (k) {
      var g = groups[k], limited = g.cap == null ? g.gain : Math.min(g.gain, g.cap);
      monthly += limited;
      g.rows.forEach(function (row) {
        row.groupCap = g.cap;
        if (g.gain > limited) row.gain *= limited / g.gain;
      });
    });
    var excludedKeys = new Set(card.perfExcluded || []);
    excludedKeys.forEach(function (k) { excluded += n(spends[k]); });
    var disc = 0;
    if (card.discountCounts === false) {
      rows.forEach(function (row) { if (row.gain > 0 && !excludedKeys.has(row.key)) disc += row.spend; });
    }
    var counted = Math.max(0, total - excluded - disc);
    if (priorEligible != null) counted = n(priorEligible);
    if (card.basicAssumedPrior != null) counted = card.basicAssumedPrior;
    if (card.components && card.components.length) {
      rows = componentRows(card, spends, counted, n(eligibleTransit), qualified);
      monthly = rows.reduce(function (sum, row) { return sum + row.gain; }, 0);
    }
    var detailStatus = null;
    if (card.txRule) {
      var transaction = txEvaluate(card.txRule,spends,transactionDetail);
      detailStatus = transaction.status;
      counted = transaction.prior == null ? 0 : transaction.prior;
      rows = transaction.rows;
      monthly = rows.reduce(function(sum,row){return sum+row.gain;},0);
    }
    var met = card.basicAssumedPrior == null ? counted >= card.preMonth : (!card.basicCurrentMin || rows.reduce(function(a,r){return a+r.spend;},0) >= card.basicCurrentMin);
    var monthlyMet = met ? monthly : 0;
    if (!met) rows.forEach(function (row) { row.gain = 0; });
    var v = voucherOf(card, ov);
    var cash = cashOf(card, cb);
    var annualNet = monthlyMet * 12 + v - card.annualFee;
    var firstNet = annualNet + cash;
    var yearSpend = total * 12;
    return {
      name: card.name, rankFamily:card.rankFamily, issuer: card.issuer, preText: card.preMonthText, preMonth: card.preMonth,
      monthly: monthlyMet, rows: rows, detailStatus:detailStatus, met: met, counted: counted, excluded: excluded, disc: disc,
      fee: card.annualFee, voucher: v, voucherNote: card.voucherNote || "", voucherItems: card.voucherItems || [],
      voucherVariable: !!card.voucherVariable,
      cashback: cash, cashbackNote: card.cashbackNote || "",
      benefits: card.benefits || [], perfOut: card.perfOut || [], perfIn: card.perfIn || [],
      benefitStatus: card.benefitStatus || "legacy_estimate", officialUrl: card.verifiedOn ? card.detailUrl : "", officialNote: card.officialNote || "",
      perfDiscount: card.perfDiscount || "", perfExcluded: card.perfExcluded || [], discountCounts: card.discountCounts,
      pointConversion: card.pointConversion || "",
      annualNet: annualNet, firstNet: firstNet, monthlyNet: annualNet / 12,
      total: total,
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

  /* 카드 1장당 1개 통합 장표 — 정적 페이지(scripts/build_picking.py)와 같은 구성 */
  function sheetHtml(rows) {
    var html = '<h3>계산 결과 — ' + (sortMode === 'max' ? '최대 혜택' : '확정 혜택') + ' TOP 5</h3>';
    rows.forEach(function (r, i) {
      var pros = (r.benefits || []).filter(function(b) { return !/바우처|숙박권|기프트|상품권 제공/.test(b); }).slice(0, 2).map(function (b) { return '<li>' + esc(b) + '</li>'; }).join("") || '<li>공식 조건 참고</li>';
      var outs = (r.perfOut || [])[0] || "카드사 상품설명서 확인 필요";
      var disc = r.preMonth === 0 ? "실적 조건이 없는 카드입니다."
        : (r.discountCounts === false ? "실적 제외 — 할인받은 이용금액 전체가 전월실적에서 빠집니다."
          : r.discountCounts === true ? "실적 포함 — 승인금액 기준입니다." : "실적 인정 방식 미확인 · 카드사 조건 확인 필요");
      var countedNote = [];
      if ((r.perfExcluded || []).length) countedNote.push('제외 ' + r.perfExcluded.length + '개 항목');
      if (r.disc) countedNote.push('할인 대상 항목 ' + won(r.disc) + ' 보수적 차감');
      var evidence = sortMode === "max" ? r.layers.maxRows : r.layers.confirmedRows;
      var gainRows = evidence.filter(function (x) { return x.gain > 0; }).map(function (x) {
        return '<li>' + esc(x.label) + ' · 대상액 ' + won(x.spend) + ' → ' + won(x.gain)
          + (x.groupCap != null ? ' <span class="pick-note">(통합 월 한도 ' + won(x.groupCap) + ' 배분)</span>'
            : x.cap == null ? '' : ' <span class="pick-note">(월 한도 ' + won(x.cap) + (x.assumed ? ' 가정' : '') + ')</span>')
          + ' <span class="pick-note">— ' + esc(x.basis) + '</span></li>';
      }).join("") || '<li>이 조건에서 확인된 할인·적립 항목이 없습니다.</li>';
      var shownRate = sortMode === "max" ? r.layers.maxRate : r.layers.confirmedRate;
      html += '<article class="pick-sheet"><header class="pick-sheet__head">'
        + '<span class="pick-sheet__rank">' + (i + 1) + '</span>'
        + '<div class="pick-sheet__title"><h3>' + esc(r.name) + '</h3><p>' + esc(r.issuer) + ' · 전월실적 ' + esc(r.preText || "무실적") + '</p></div>'
        + '<div class="pick-sheet__rate"><b>' + shownRate.toFixed(2) + '%</b><small>' + (sortMode === "max" ? "최대 혜택 피킹률" : "확정 혜택 피킹률") + '</small></div>'
        + '</header><dl class="pick-sheet__grid">'
        + '<div><dt>확정 월 혜택</dt><dd><b>' + won(r.layers.confirmed) + '</b> · ' + r.layers.confirmedRate.toFixed(2) + '%</dd></div>'
        + '<div><dt>최대 월 혜택</dt><dd><b>' + won(r.layers.max) + '</b> · ' + r.layers.maxRate.toFixed(2) + '%</dd></div>'
        + '<div><dt>연회비</dt><dd>' + (r.fee ? won(r.fee) : "없음") + '</dd></div>'
        + (r.pointConversion ? '<div class="wide"><dt>포인트 환산</dt><dd>' + esc(r.pointConversion) + '</dd></div>' : '')
        + '<div class="wide"><dt>조건 요약</dt><dd>' + esc(r.layers.summary) + '</dd></div>'
        + '</dl><div class="pick-sheet__cols">'
        + '<div class="pick-sheet__pros"><h4>특징</h4><ul>' + pros + '</ul></div>'
        + '<details class="pick-sheet__cons"><summary>유의사항</summary><ul>'
        + '<li><b>전월실적 제외</b> — ' + esc(outs) + '</li>'
        + '<li><b>할인·적립 결제건</b> — ' + esc(disc) + '</li>'
        + '<li><b>1년차 캐시백</b> — ' + esc(r.cashbackNote || "별도 캐시백 미반영") + '</li>'
        + (r.officialUrl ? '<li><a href="' + esc(r.officialUrl) + '">카드사 공식 조건</a></li>' : '')
        + '</ul></details></div>'
        + '<details class="pick-sheet__ev"><summary>항목별 산출 근거 보기</summary><ul class="pick-evidence">' + gainRows + '</ul></details>'
        + '</article>';
    });
    return html;
  }


  /* 확정 / 조건부 최대 — scripts/build_picking.py layer_eval 과 같은 규칙 */
  function layerCalc(card, spends) {
    var excluded = new Set(card.condExcluded || []);
    var confCats = {};
    Object.keys(card.cats || {}).forEach(function (k) { if (!excluded.has(k)) confCats[k] = card.cats[k]; });
    Object.keys(card.confCats || {}).forEach(function (k) { confCats[k] = card.confCats[k]; });
    var base = {};
    Object.keys(card).forEach(function (k) { base[k] = card[k]; });
    base.cats = confCats;
    delete base.txRule;
    var baseResult = calc(base, spends, {}, {}, null, null, null, null);
    var confirmed = baseResult.monthly;
    var maxRows = baseResult.rows;
    var cond = {};
    Object.keys(card.condCats || {}).forEach(function(k) {
      var rule = card.condCats[k];
      if (n(spends[k]) < (rule.minimumSpend || 0)) return;
      var rate = rule.rate;
      if (rule.spendTiers) rule.spendTiers.forEach(function(tier) {
        if (n(spends[k]) >= tier[0]) rate = tier[1];
      });
      cond[k] = Object.assign({}, rule, {rate: rate});
    });
    var maxBase = card.maximumPrior == null ? base : Object.assign({}, base, {basicAssumedPrior: card.maximumPrior});
    var maxBaseResult = maxBase === base ? baseResult : calc(maxBase, spends, {}, {});
    var maximum = Math.max(confirmed, maxBaseResult.monthly);
    if (maxBaseResult.monthly > confirmed) maxRows = maxBaseResult.rows;
    var alternatives = [maxBase];
    if (card.maximumBaseTier) {
      var tier = card.maximumBaseTier;
      var tierCats = Object.fromEntries(Object.entries(maxBase.cats).map(function(entry) {
        return [entry[0], Object.assign({}, entry[1], {rate: tier.rate, group: "issuer-base-tier", groupCap: tier.cap})];
      }));
      var upper = Object.assign({}, maxBase, {cats: tierCats});
      alternatives.push(upper);
      var upperResult = calc(upper, spends, {}, {});
      if (upperResult.monthly > maximum) {
        maximum = upperResult.monthly;
        maxRows = upperResult.rows;
      }
    }
    if (Object.keys(cond).length) {
      var selected = Object.assign({}, maxBase, {components: [], cats: cond});
      var chosen = calc(selected, spends, {}, {}).rows;
      var remaining = Object.assign({}, spends);
      chosen.forEach(function(row) {
        if (cond[row.key].noResidual) {
          remaining[row.key] = 0;
        } else if (!cond[row.key].stacking && row.rate > 0) {
          var used = Math.min(row.spend, row.gain * 100 / row.rate);
          remaining[row.key] = Math.max(0, Math.round((n(remaining[row.key]) - used) * 1e8) / 1e8);
        }
      });
      alternatives.forEach(function(option) {
        var alternativeBase = Object.assign({}, option, {basicCurrentMin: 0});
        var residual = !card.basicCurrentMin || confirmed > 0 ? calc(alternativeBase, remaining, {}, {}) : {monthly: 0, rows: []};
        var alternative = residual.monthly + chosen.reduce(function(sum, row) {return sum + row.gain;}, 0);
        if (alternative > maximum) {
          maximum = alternative;
          maxRows = residual.rows.concat(chosen);
        }
      });
    }
    if (card.maximumPointGroups) {
      var pt = card.maximumPointGroups, pointRows = [], pointRemaining = Object.assign({}, spends);
      var budget = pt.tierPointsBudget == null ? Infinity : pt.tierPointsBudget;
      pt.groups.forEach(function(g) {
        var subtotal = g.keys.reduce(function(total, k) { return total + n(spends[k]); }, 0);
        var pts;
        if (pt.replaceBase) {
          var rawPoints = subtotal * g.points / pt.unit;
          pts = pt.rounding === "ceil" ? Math.ceil(rawPoints) : Math.floor(rawPoints + .5);
          g.keys.forEach(function(k) { pointRemaining[k] = 0; });
        } else {
          var used = Math.min(budget, subtotal * g.points / pt.unit);
          budget -= used;
          pts = used * (g.points - pt.basicPoints) / g.points;
        }
        pointRows.push({label:g.label, spend:subtotal, cap:null, gain:pts * cfg.pointValuations[pt.pointUnit].won,
          basis:pt.replaceBase ? (pt.rounding === "ceil" ? "월 청구액 합산 후 마일 올림" : "월 청구액 합산 후 포인트 반올림") : "월 소비 합계 추정 · 우대 한도 후 기본 적립"});
      });
      var pointResidual = calc(base, pointRemaining, {}, {});
      var pointMaximum = pointResidual.monthly + pointRows.reduce(function(total, row) { return total + row.gain; }, 0);
      if (pointMaximum > maximum) {
        maximum = pointMaximum;
        maxRows = pointResidual.rows.concat(pointRows);
      }
    }
    (card.maximumAddons || []).forEach(function (addon) {
      var min = n(addon.minimumSpend);
      var spend = addon.keys.reduce(function (sum, k) {
        var amount = n(spends[k]);
        return amount >= min ? sum + amount : sum;
      }, 0);
      if (!spend) return;
      var gain = Math.min(addon.cap, spend * addon.rate / 100);
      maximum += gain;
      maxRows = maxRows.concat([{label: addon.label, spend: spend, rate: addon.rate, cap: addon.cap,
        gain: gain, basis: addon.basis}]);
    });
    if (card.maximumMileage) {
      var miles = card.maximumMileage;
      var mileSpend = miles.keys.reduce(function(sum, k) { return sum + n(spends[k]); }, 0);
      var mileGain = Math.min(miles.capMiles, Math.floor(mileSpend / 1000 + .5)) * cfg.mileWon;
      maximum += mileGain;
      maxRows = maxRows.concat([{label: "해외·국내 면세점 추가 마일", spend: mileSpend, gain: mileGain,
        cap: miles.capMiles * cfg.mileWon, basis: "월 합계 천원 단위 반올림"}]);
    }
    if (card.maximumDomesticCap != null) {
      // Both component rows (scope) and ordinary category rows (key) can be overseas.
      var isForeign = function(row) { return row.scope === "overseas" || row.key === "overseas"; };
      var foreign = maxRows.reduce(function(sum, row) { return sum + (isForeign(row) ? row.gain : 0); }, 0);
      var domestic = maximum - foreign;
      if (domestic > card.maximumDomesticCap) {
        var domesticScale = card.maximumDomesticCap / domestic;
        maxRows = maxRows.map(function(row) {
          return isForeign(row) ? row : Object.assign({}, row, {gain: row.gain * domesticScale, groupCap: card.maximumDomesticCap});
        });
        maximum = foreign + card.maximumDomesticCap;
      }
    }
    if (card.maximumCap != null && maximum > card.maximumCap) {
      var scale = card.maximumCap / maximum;
      maxRows = maxRows.map(function(row) {
        return Object.assign({}, row, {gain: row.gain * scale, groupCap: card.maximumCap});
      });
      maximum = card.maximumCap;
    }
    var total = cfg.categories.reduce(function(sum, c) {return sum + n(spends[c.key]);}, 0);
    var rate = function (monthly) { return total ? monthly / total * 100 : 0; };
    return { confirmed: confirmed, max: maximum,
             gap: maximum - confirmed, confirmedRate: rate(confirmed), maxRate: rate(maximum),
             confirmedRows: baseResult.rows, maxRows: maxRows,
             summary: card.conditionSummary || "현재 반영된 추가 산식 없음" };
  }

  var sortMode = "confirmed";

  function render() {
    if (!cfg) return;
    var spends = {}, ov = {}, cb = {};
    document.querySelectorAll("input[data-cat]").forEach(function (i) { spends[i.getAttribute("data-cat")] = n(i.value); });
    var total = 0;
    cfg.categories.forEach(function (c) { total += n(spends[c.key]); });
    var totalEl = q("pick-total");
    if (totalEl) totalEl.textContent = "월 총사용액 " + won(total);
    var res = cfg.cards.map(function (c) {
      var r = calc(c, spends, ov, cb);
      r.layers = layerCalc(c, spends);
      return r;
    });
    res.sort(function (a, b) {
      var av = sortMode === "max" ? a.layers.maxRate : a.layers.confirmedRate;
      var bv = sortMode === "max" ? b.layers.maxRate : b.layers.confirmedRate;
      return bv - av || (sortMode === "max" ? b.layers.max - a.layers.max : b.layers.confirmed - a.layers.confirmed) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    });
    var out = q("pick-live");
    if (out) {
      var pickedFamilies = new Set();
      var eligible = res.filter(function (r) {
        var score = sortMode === "max" ? r.layers.max : r.layers.confirmed;
        if (score <= 0 || (r.rankFamily && pickedFamilies.has(r.rankFamily))) return false;
        if (r.rankFamily) pickedFamilies.add(r.rankFamily);
        return true;
      });
      out.innerHTML = eligible.length ? sheetHtml(eligible.slice(0, 5)) : '<p class="pick-note">' + (total ? '현재 입력에서 확인된 월 혜택이 없습니다.' : '월 소비금액을 입력하거나 예시 소비를 채워주세요.') + '</p>';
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


  function sortTable(mode) {
    var table = q("pick-table");
    if (!table || !table.tBodies || !table.tBodies[0]) return;
    var body = table.tBodies[0];
    var rows = Array.prototype.slice.call(body.rows).filter(function (row) { return row.hasAttribute("data-confirmed"); });
    var field = mode === "max" ? "data-max" : "data-confirmed";
    var amount = function (r) { return Number(r.getAttribute(field) || 0); };
    var rate = function (r) { return Number(r.getAttribute(field + "-rate") || 0); };
    rows.sort(function (a, b) {
      var an = a.getAttribute("data-card"), bn = b.getAttribute("data-card");
      return Number(amount(b) > 0) - Number(amount(a) > 0) || rate(b) - rate(a) || amount(b) - amount(a) || (an < bn ? -1 : an > bn ? 1 : 0);
    });
    rows.forEach(function (row, i) {
      body.appendChild(row);
      var cell = row.querySelector(".cmp-rank");
      if (cell) cell.textContent = amount(row) > 0 ? String(i + 1) : "—";
    });
    var label = mode === "max" ? "최대 혜택순" : "확정 혜택순";
    var caption = q("pick-table-mode"), heading = q("pick-catalog-title");
    if (caption) caption.textContent = label;
    if (heading) heading.textContent = "전체 " + rows.length + "장 · " + label;
  }

  /* 계산 버튼을 누르지 않았을 때도 예시 소비 기준 TOP 5를 선택한 정렬로 다시 그린다. */
  function renderStatic() {
    var box = q("pick-sheets");
    if (!box) return;
    var spends = cfg.preset;
    var res = cfg.cards.map(function (c) {
      var r = calc(c, spends, {}, {});
      r.layers = layerCalc(c, spends);
      return r;
    });
    res.sort(function (a, b) {
      var av = sortMode === "max" ? a.layers.maxRate : a.layers.confirmedRate;
      var bv = sortMode === "max" ? b.layers.maxRate : b.layers.confirmedRate;
      return bv - av || (sortMode === "max" ? b.layers.max - a.layers.max : b.layers.confirmed - a.layers.confirmed) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    });
    var title = document.querySelector ? document.querySelector("#pick-static h2") : null;
    if (title) title.textContent = sortMode === "max" ? "기본 시나리오 결과 — 최대 혜택 TOP 5" : "기본 시나리오 결과 — 확정 혜택 TOP 5";
    var families = {};
    var picked = res.filter(function (r) {
      var score = sortMode === "max" ? r.layers.max : r.layers.confirmed;
      if (score <= 0 || (r.rankFamily && families[r.rankFamily])) return false;
      if (r.rankFamily) families[r.rankFamily] = true;
      return true;
    }).slice(0, 5);
    box.innerHTML = sheetHtml(picked);
  }

  function setSort(mode) {
    sortMode = mode;
    document.querySelectorAll(".pick-sort").forEach(function (btn) {
      var on = btn.getAttribute("data-sort") === mode;
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    sortTable(mode);
    if (q("pick-live") && !q("pick-live").hidden) { render(); return; }
    renderStatic();
  }

  function setRankControls(enabled) {
    ["pick-calc", "pick-preset"].forEach(function (id) {
      var button = q(id);
      if (button) button.disabled = !enabled;
    });
    document.querySelectorAll(".pick-sort").forEach(function (button) { button.disabled = !enabled; });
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
    document.querySelectorAll(".pick-sort").forEach(function (btn) {
      btn.addEventListener("click", function () { if (cfg) setSort(btn.getAttribute("data-sort")); });
    });
    var presetBtn = q("pick-preset");
    if (presetBtn) presetBtn.addEventListener("click", function () {
      if (!cfg) return;
      document.querySelectorAll("input[data-cat]").forEach(function (i) {
        var v = cfg.preset[i.getAttribute("data-cat")] || 0;
        i.value = v ? Number(v).toLocaleString("ko-KR") : "";
      });
      render();
    });
  }

  bind();
  setRankControls(false);
  var status = q("pick-load-status");
  fetch("/card/picking/picking-data.json?v=20", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (data) {
      if (!data || !Array.isArray(data.cards) || !data.cards.length ||
          !Array.isArray(data.categories) || !data.categories.length ||
          !data.preset || typeof data.preset !== "object" || Array.isArray(data.preset)) {
        throw new Error("Invalid ranking data");
      }
      cfg = data;
      setSort("confirmed");
      setRankControls(true);
      if (status) status.textContent = "";
    })
    .catch(function () {
      cfg = null;
      setRankControls(false);
      if (status) status.textContent = "카드 데이터를 불러오지 못했습니다. 아래는 예시 소비 기준이며, 내 소비로 다시 계산하려면 새로고침하세요.";
    });
})();
