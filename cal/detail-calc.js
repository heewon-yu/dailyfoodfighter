/* 한번에 계산기 — 개별 계산기 페이지의 입력 폼 처리 (2026-12-02)
   계산은 /cal/engine.js 의 함수를 그대로 호출한다. 새 공식을 여기에 다시 쓰지 않는다. */
(function () {
  'use strict';

  const fmt = (x) => Number(x).toLocaleString('ko-KR', { maximumFractionDigits: 0 });
  const won = (x) => fmt(Math.round(x)) + '원';
  const pct = (x) => (x * 100).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '%';
  const days = (x) => fmt(x) + '일';

  function num(form, name) {
    const el = form.elements[name];
    if (!el) return 0;
    const raw = String(el.value == null ? '' : el.value).replace(/,/g, '').trim();
    if (raw === '') return 0;
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new Error('숫자를 확인해 주세요.');
    return n;
  }
  function raw(form, name) {
    const el = form.elements[name];
    return el ? String(el.value || '').trim() : '';
  }
  function checked(form, name) {
    const el = form.elements[name];
    return Boolean(el && el.checked);
  }
  function date(form, name) {
    const v = raw(form, name);
    if (!v) throw new Error('날짜를 입력해 주세요.');
    const d = new Date(v + 'T00:00:00Z');
    if (Number.isNaN(d.getTime())) throw new Error('날짜 형식을 확인해 주세요.');
    return d;
  }
  function daysBetween(a, b) {
    return Math.round((b - a) / 86400000);
  }
  function isoDate(d) {
    return d.toISOString().slice(0, 10);
  }

  const CALCS = {
    severance(form) {
      const start = date(form, 'start');
      const end = date(form, 'end');
      const period = retirementDates(start, end);
      const regularDays = period.days;
      const averageDays = num(form, 'averageDays') > 0 ? Math.round(num(form, 'averageDays')) : period.averageDays;
      const eligible = period.yearEligible && regularDays >= 365;
      const ordinary = num(form, 'ordinary');
      const v = retirementPay(regularDays, eligible, num(form, 'wages'), averageDays, num(form, 'bonus'), num(form, 'leave'), ordinary);
      const notes = [];
      if (!eligible) notes.push('계속근로기간이 1년 미만이면 법정 퇴직금 지급 대상이 아닙니다(근로자퇴직급여 보장법). 1년 미만이라도 근로계약·취업규칙에 따라 지급할 수 있습니다.');
      if (ordinary === 0) notes.push('1일 통상임금을 0으로 두어 평균임금 기준으로만 계산했습니다. 통상임금이 더 크면 그 금액이 적용됩니다.');
      notes.push('평균임금은 최근 3개월 임금 총액을 그 기간의 달력 일수로 나눈 값입니다. 퇴직소득세와 DC형 적립금은 별도입니다.');
      return {
        rows: [
          ['전체 재직일수', days(regularDays)],
          ['평균임금 산정일수', days(averageDays)],
          ['1일 평균임금', won(v.average)],
          ['적용 1일 임금', won(v.base)],
          ['예상 퇴직금(세전)', won(v.amount)]
        ],
        headline: ['예상 퇴직금(세전)', won(v.amount)],
        notes: notes
      };
    },

    'weekly-pay'(form) {
      const rate = num(form, 'rate');
      const hours = num(form, 'hours');
      const regularDays = Math.round(num(form, 'regularDays'));
      const attended = checked(form, 'attended');
      const v = hourlyPay(rate, hours, regularDays, attended);
      const notes = [];
      if (hours < 15) notes.push('1주 소정근로시간이 15시간 미만이면 주휴수당이 발생하지 않습니다(근로기준법 시행령 제18조).');
      else if (!attended) notes.push('그 주의 소정근로일을 모두 출근해야 주휴수당을 받을 수 있습니다. 지각·결근이 있으면 지급되지 않을 수 있습니다.');
      if (rate < 10320) notes.push('입력한 시급이 2026년 최저시급 10,320원보다 낮습니다. 수습 감액 등 예외인지 확인하세요.');
      notes.push('주 40시간·주휴 8시간은 월 209시간으로 환산하고, 그 밖의 근로시간은 365÷7÷12로 환산합니다. 연장·야간·휴일 가산수당과 세금·보험료는 포함하지 않습니다.');
      return {
        rows: [
          ['주휴 유급시간', fmt(v.holidayHours) + '시간'],
          ['주 소정근로 임금', won(v.weekly)],
          ['주휴수당(주 단위)', won(v.holiday)],
          ['주급 합계(주휴 포함)', won(v.total)],
          ['월 환산 유급시간', fmt(v.monthlyHours) + '시간'],
          ['예상 월급(주휴 포함, 세전)', won(v.monthly)]
        ],
        headline: ['주휴수당(주 단위)', won(v.holiday)],
        notes: notes
      };
    },

    unemployment(form) {
      const totalDays = Math.max(1, num(form, 'days'));
      const average = num(form, 'wages') / totalDays;
      const v = unemploymentBenefit(average, num(form, 'ordinary'), Math.round(num(form, 'hours')), Math.round(num(form, 'age')), checked(form, 'disabled'), Math.round(num(form, 'period')));
      const notes = [
        '구직급여일액은 평균임금의 60%를 기준으로 하한·상한을 적용한 값입니다. 2026년 상한은 1일 ' + won(v.cap) + ', 하한은 1일 ' + won(v.floor) + '입니다.',
        '실제 수급 자격은 이직 전 18개월 중 피보험단위기간 180일 이상, 비자발적 이직 등 고용센터 심사로 결정됩니다. 지급일수는 가입기간과 연령에 따른 상한이며 실제 지급은 7일 단위 실업인정으로 이루어집니다.',
        '2026년 이직분 기준입니다. 상한·하한과 최저임금은 매년 바뀌므로 신청 전 고용24에서 확인하세요.'
      ];
      return {
        rows: [
          ['1일 평균임금', won(average)],
          ['구직급여일액 하한', won(v.floor)],
          ['구직급여일액 상한', won(v.cap)],
          ['예상 구직급여 1일', won(v.daily)],
          ['예상 지급일수', days(v.days)],
          ['예상 총 구직급여', won(v.total)]
        ],
        headline: ['예상 총 구직급여', won(v.total)],
        notes: notes
      };
    },

    'hourly-wage'(form) {
      const rate = num(form, 'rate');
      const v = hourlyPay(rate, num(form, 'hours'), Math.round(num(form, 'regularDays')), checked(form, 'attended'));
      const monthly = v.monthly;
      const notes = [
        '월 유급시간은 주 40시간·주휴 8시간이면 209시간, 그 밖에는 주 소정근로시간과 주휴시간을 더해 365÷7÷12로 환산합니다.',
        '세전 금액이며 소득세·4대보험은 빠지지 않았습니다. 실수령액은 /cal/salary/ 연봉 실수령액 계산기에서 확인하세요.',
        rate < 10320 ? '2026년 최저시급은 10,320원입니다. 입력한 시급이 이보다 낮습니다.' : '2026년 최저시급 10,320원 이상입니다.'
      ];
      return {
        rows: [
          ['월 환산 유급시간', fmt(v.monthlyHours) + '시간'],
          ['주급(주휴 포함)', won(v.total)],
          ['예상 월급(세전)', won(monthly)],
          ['예상 연봉(세전, ×12)', won(monthly * 12)],
          ['월 기본급 / 주휴수당', won(v.monthlyBase) + ' / ' + won(v.monthlyHoliday)]
        ],
        headline: ['예상 월급(세전)', won(monthly)],
        notes: notes
      };
    },

    'acquisition-tax'(form) {
      const price = num(form, 'price');
      const houses = Math.round(num(form, 'houses'));
      const adjusted = checked(form, 'adjusted');
      const large = checked(form, 'large');
      const [tax, edu, rural, rate] = acquisition(price, houses, adjusted, large);
      const total = tax + edu + rural;
      const notes = [
        '2026년 취득분 기준 세율입니다. 1주택 6억 원 이하 1%, 6억~9억 원은 1~3% 선형 구간, 9억 원 초과 3%이며, 다주택·조정대상지역은 8% 또는 12%가 적용됩니다.',
        '지방교육세는 취득세율의 10분의 1(8%·12% 구간은 0.4%)이고, 농어촌특별세는 1주택 0.2%·8% 구간 0.6%·12% 구간 1.0%입니다. 전용면적 85㎡ 초과 등 감면 배제 요건을 확인하세요.',
        '2026년 취득분 계산기 기준이며, 취득 시점·주택 수·조정대상지역 지정 여부에 따라 달라집니다. 신고 전 위택스에서 모의계산하세요.'
      ];
      return {
        rows: [
          ['적용 취득세율', pct(rate)],
          ['취득세', won(tax)],
          ['지방교육세', won(edu)],
          ['농어촌특별세', won(rural)],
          ['취득세 합계', won(total)]
        ],
        headline: ['취득세 합계', won(total)],
        notes: notes
      };
    },

    'capital-gains-tax'(form) {
      const v = gainTax(num(form, 'sale'), num(form, 'buy'), num(form, 'expenses'), Math.round(num(form, 'years')), Math.round(num(form, 'residence')), checked(form, 'one'), num(form, 'heavy'));
      const notes = [
        '1세대 1주택은 양도가액 12억 원 초과분만 과세하고, 보유·거주기간에 따라 장기보유특별공제(최대 80%)를 적용합니다. 다주택 중과 대상은 공제 없이 기본세율에 중과세율을 더합니다.',
        '기본공제 250만 원을 반영했습니다. 필요경비에는 취득세·중개수수료·자본적 지출 등이 포함될 수 있으니 실제 신고 시 확인하세요.',
        '2026년 기준이며, 보유 2년 미만 주택은 단기보유 세율(60%·70%)이 적용됩니다. 조정대상지역·거주요건 등 개별 조건은 국세청 안내를 확인하세요.'
      ];
      return {
        rows: [
          ['양도차익', won(v.gain)],
          ['과세대상 양도차익', won(v.taxableGain)],
          ['장기보유특별공제율', pct(v.deductRate)],
          ['장기보유특별공제액', won(v.deduct)],
          ['과세표준', won(v.base)],
          ['산출세액', won(v.tax)],
          ['지방소득세(10%)', won(v.local)],
          ['총 예상 세액', won(v.total)]
        ],
        headline: ['총 예상 세액', won(v.total)],
        notes: notes
      };
    },

    'property-tax'(form) {
      const v = propertyTax(num(form, 'price'), checked(form, 'one'), checked(form, 'urban'), num(form, 'prevBase'));
      const notes = [
        '재산세는 공시가격에 공정시장가액비율을 곱한 과세표준에 누진세율을 적용합니다. 1세대 1주택 9억 원 이하 특례세율과 세부담 상한(직전 과세표준의 105%)을 반영했습니다.',
        '도시지역분은 과세표준의 0.14%, 지방교육세는 재산세액의 20%입니다.',
        '종합부동산세는 별도입니다. 재산세 고지서의 과세표준·세율과 차이가 있을 수 있으니 위택스에서 확인하세요.'
      ];
      return {
        rows: [
          ['공정시장가액비율', pct(v.ratio)],
          ['과세표준', won(v.base)],
          ['재산세', won(v.tax)],
          ['도시지역분', won(v.city)],
          ['지방교육세', won(v.edu)],
          ['재산세 합계', won(v.total)]
        ],
        headline: ['재산세 합계', won(v.total)],
        notes: notes
      };
    },

    brokerage(form) {
      const deposit = num(form, 'price');
      const rent = checked(form, 'rent');
      const monthly = num(form, 'monthly');
      let base = deposit;
      if (rent) {
        base = deposit + monthly * 100;
        if (base < 50000000) base = deposit + monthly * 70;
      }
      const [fee, rate] = brokerage(base, rent);
      const vat = fee * 0.1;
      const notes = [
        rent ? '전월세 환산보증금은 보증금 + 월세×100으로 계산하며, 환산보증금이 5,000만 원 미만이면 월세×70을 적용합니다.' : '매매·교환은 거래금액 구간별 상한 요율을 적용합니다.',
        '중개수수료는 법정 상한이므로 협의로 낮출 수 있습니다. 부가가치세 10%는 일반과세 사업자 기준입니다.',
        '2026년 기준 주택 중개보수 요율표를 적용했습니다. 오피스텔·상가·토지는 요율이 다릅니다.'
      ];
      return {
        rows: [
          ['거래금액(환산)', won(base)],
          ['적용 상한 요율', pct(rate)],
          ['중개수수료(상한)', won(fee)],
          ['부가가치세(10%)', won(vat)],
          ['합계', won(fee + vat)]
        ],
        headline: ['중개수수료(상한)', won(fee)],
        notes: notes
      };
    },

    registration(form) {
      const bond = housingBond(num(form, 'standard'), checked(form, 'metro'));
      const discount = num(form, 'discount');
      const bondCost = bond.face * discount / 100;
      const stamp = stampTax(num(form, 'price'));
      const reg = num(form, 'reg');
      const legal = num(form, 'legal');
      const total = bondCost + stamp + reg + legal;
      const notes = [
        '국민주택채권은 시가표준액에 매입률을 곱한 액면가를 사고, 즉시 매도하면 부담률만큼만 실제 비용이 됩니다. 매입률·부담률은 날짜에 따라 달라집니다.',
        '인지세는 매매가액 1억 원 이하 0원, 1억~10억 원 15만 원, 10억 원 초과 35만 원입니다.',
        '취득세·지방세와 중개보수는 포함하지 않았습니다. 취득세는 /cal/acquisition-tax/에서 따로 계산하세요. 등기신청수수료·법무사 보수는 실제 견적에 따라 다릅니다.'
      ];
      return {
        rows: [
          ['채권 매입률', pct(bond.r)],
          ['채권 액면가', won(bond.face)],
          ['채권 즉시매도 예상 부담', won(bondCost)],
          ['인지세', won(stamp)],
          ['등기신청수수료', won(reg)],
          ['법무사 보수', won(legal)],
          ['예상 등기비 합계', won(total)]
        ],
        headline: ['예상 등기비 합계', won(total)],
        notes: notes
      };
    },

    'housing-bond'(form) {
      const bond = housingBond(num(form, 'standard'), checked(form, 'metro'));
      const discount = num(form, 'discount');
      const cost = bond.face * discount / 100;
      return {
        rows: [
          ['채권 매입률', pct(bond.r)],
          ['채권 액면가', won(bond.face)],
          ['즉시매도 부담률', pct(discount / 100)],
          ['예상 고객부담금', won(cost)]
        ],
        headline: ['예상 고객부담금', won(cost)],
        notes: [
          '국민주택채권 1종(5년 만기, 이자율 연 1.3%) 기준입니다. 서울·광역시는 매입률 상한이 더 높습니다.',
          '즉시매도 부담률(할인율)은 금리와 매도일자에 따라 매일 바뀝니다. 실제 부담금은 은행 창구 고지 금액으로 확인해야 합니다.',
          '취득세·등기비와는 별개입니다. 시가표준액은 공시가격이 아니라 지자체가 정한 과세 기준액입니다.'
        ]
      };
    },

    loan(form) {
      const principal = num(form, 'principal');
      const rate = num(form, 'rate') / 100;
      const months = Math.round(num(form, 'months'));
      const method = raw(form, 'method') || 'equal';
      const grace = method === 'bullet' ? 0 : Math.round(num(form, 'grace'));
      const v = loanSchedule(principal, rate, months, method, grace);
      const regular = v.rows[grace] || v.rows[0];
      const notes = [
        '원리금균등은 매월 상환액이 같고, 원금균등은 이자가 줄어드는 만큼 상환액이 감소합니다. 만기일시는 만기에 원금을 한 번에 갚습니다.',
        '거치 기간에는 이자만 냅니다. 총 이자는 기간과 금리에 비례합니다.',
        '중도상환수수료·인지세·보증료·금리 변동은 반영하지 않은 단순 추정입니다. 실제 상환액은 금융기관 심사 결과를 확인하세요.'
      ];
      return {
        rows: [
          ['월 상환액(거치 후)', won(regular.payment)],
          ['첫 달 상환액', won(v.rows[0].payment)],
          ['마지막 달 상환액', won(v.rows[v.rows.length - 1].payment)],
          ['총 이자', won(v.totalInterest)],
          ['총 상환액', won(v.total)]
        ],
        headline: ['총 이자', won(v.totalInterest)],
        notes: notes
      };
    },

    savings(form) {
      const rate = num(form, 'rate') / 100;
      const months = Math.max(1, Math.round(num(form, 'months')));
      const payment = num(form, 'payment');
      const compound = checked(form, 'compound');
      if (raw(form, 'mode') === 'deposit') {
        const i = interest(payment, rate, months / 12, compound ? 12 : 0);
        return {
          rows: [
            ['예치 원금', won(payment)],
            ['기간', months + '개월'],
            ['이자(세전)', won(i)],
            ['만기 수령액(세전)', won(payment + i)]
          ],
          headline: ['만기 수령액(세전)', won(payment + i)],
          notes: [
            compound ? '월 복리로 계산했습니다.' : '단리로 계산했습니다.',
            '이자소득세 15.4%는 공제하지 않았습니다. 실제 수령액은 세후 금액입니다.',
            '우대금리는 조건 충족 여부에 따라 달라집니다.'
          ]
        };
      }
      const advance = checked(form, 'timing');
      const i = savingInterest(payment, rate, months, compound, advance);
      return {
        rows: [
          ['월 납입액', won(payment)],
          ['납입 원금 합계', won(payment * months)],
          ['이자(세전)', won(i)],
          ['만기 수령액(세전)', won(payment * months + i)]
        ],
        headline: ['만기 수령액(세전)', won(payment * months + i)],
        notes: [
          compound ? '월 복리로 계산했습니다.' : '단리로 계산했습니다.',
          advance ? '납입 시점을 월 초로 보았습니다.' : '납입 시점을 월 말로 보았습니다.',
          '이자소득세 15.4%는 공제하지 않았습니다. 우대금리 조건은 상품별로 다릅니다.'
        ]
      };
    },

    bmi(form) {
      const height = num(form, 'height');
      const weight = num(form, 'weight');
      const v = healthBMI(height, weight);
      const target = num(form, 'target');
      const rows = [
        ['BMI', v.bmi.toFixed(1)],
        ['판정', v.category],
        ['정상 범위 체중', v.low.toFixed(1) + '~' + v.high.toFixed(1) + 'kg']
      ];
      const notes = [
        'BMI는 체중(kg)을 키(m)의 제곱으로 나눈 값입니다. 대한비만학회 기준 18.5 미만 저체중, 18.5~22.9 정상, 23~24.9 비만 전단계, 25 이상 비만으로 봅니다.',
        '근육량이 많은 경우 BMI가 높게 나올 수 있습니다. 진단이 아니라 참고 지표입니다.'
      ];
      let headline = ['BMI', v.bmi.toFixed(1)];
      if (target > 0) {
        const t = healthBMI(height, target);
        rows.push(['목표 체중', target + 'kg (BMI ' + t.bmi.toFixed(1) + ')']);
        rows.push(['현재와 차이', (weight - target).toFixed(1) + 'kg']);
        notes.push('목표 체중의 BMI가 18.5 미만이면 저체중입니다. 감량 계획은 전문가와 상담하세요.');
      }
      return { rows: rows, headline: headline, notes: notes };
    },

    area(form) {
      const value = num(form, 'value');
      const unit = raw(form, 'unit');
      const M2_PER_PYEONG = 3.305785;
      const m2 = unit === 'pyeong' ? value * M2_PER_PYEONG : value;
      const pyeong = m2 / M2_PER_PYEONG;
      return {
        rows: [
          ['제곱미터(㎡)', m2.toLocaleString('ko-KR', { maximumFractionDigits: 2 })],
          ['평', pyeong.toLocaleString('ko-KR', { maximumFractionDigits: 2 })],
          ['1평 기준', '3.305785㎡']
        ],
        headline: ['평', pyeong.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '평'],
        notes: [
          '1평은 400/121㎡(약 3.305785㎡)입니다. 아파트 분양 면적은 전용면적·공용면적·계약면적이 서로 다릅니다.',
          '예: 84.97㎡는 약 25.7평입니다. 흔히 말하는 "34평형"은 공급면적 기준입니다.'
        ]
      };
    },

    dday(form) {
      const target = date(form, 'target');
      const base = raw(form, 'base') ? date(form, 'base') : new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
      let diff = daysBetween(base, target);
      if (checked(form, 'includeToday')) diff += diff >= 0 ? 1 : 0;
      const label = diff === 0 ? 'D-day' : diff > 0 ? 'D-' + diff : 'D+' + Math.abs(diff);
      const weekday = ['일', '월', '화', '수', '목', '금', '토'][target.getUTCDay()];
      return {
        rows: [
          ['기준일', isoDate(base)],
          ['디데이 날짜', isoDate(target) + ' (' + weekday + '요일)'],
          ['남은 일수', (diff >= 0 ? '' : '-') + Math.abs(diff) + '일']
        ],
        headline: ['디데이', label],
        notes: [
          '오늘 포함을 켜면 당일을 1일로 세는 방식으로 계산합니다(기념일 계산에 주로 사용).',
          '날짜는 한국 시간의 달력 날짜 기준입니다.'
        ]
      };
    },

    'lunar-calendar'(form) {
      const mode = raw(form, 'mode');
      const d = date(form, 'date');
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      const day = d.getUTCDate();
      const cal = new KoreanLunarCalendar();
      if (mode === 'lunar2solar') {
        const ok = cal.setLunarDate(y, m, day, checked(form, 'leap'));
        if (!ok) throw new Error('음력 1000~2050년 범위의 날짜를 확인해 주세요. 그 해에 없는 윤달은 변환되지 않습니다.');
        const s = cal.getSolarCalendar();
        return {
          rows: [
            ['입력한 음력', y + '년 ' + m + '월 ' + day + '일' + (checked(form, 'leap') ? ' (윤달)' : '')],
            ['변환한 양력', s.year + '년 ' + s.month + '월 ' + s.day + '일'],
            ['간지', cal.getKoreanGapja().year]
          ],
          headline: ['양력', s.year + '.' + String(s.month).padStart(2, '0') + '.' + String(s.day).padStart(2, '0')],
          notes: ['음력은 1000~2050년 범위까지 변환됩니다. 설·추석 등 연휴 날짜는 해마다 달라지므로 공식 달력을 함께 확인하세요.']
        };
      }
      const ok = cal.setSolarDate(y, m, day);
      if (!ok) throw new Error('양력 1000~2050년 범위의 날짜를 확인해 주세요.');
      const l = cal.getLunarCalendar();
      return {
        rows: [
          ['입력한 양력', y + '년 ' + m + '월 ' + day + '일'],
          ['변환한 음력', l.year + '년 ' + l.month + '월 ' + l.day + '일' + (l.intercalation ? ' (윤달)' : '')],
          ['간지', cal.getKoreanGapja().year]
        ],
        headline: ['음력', l.year + '.' + String(l.month).padStart(2, '0') + '.' + String(l.day).padStart(2, '0') + (l.intercalation ? ' (윤달)' : '')],
        notes: ['음력은 1000~2050년 범위까지 변환됩니다. 윤달이 있는 해는 같은 월이 두 번 나오므로 생일 계산 시 윤달 여부를 확인하세요.']
      };
    }
  };

  function render(box, result) {
    box.innerHTML = '';
    box.hidden = false;
    const head = document.createElement('p');
    head.className = 'calc-result__headline';
    head.textContent = result.headline[0] + ' ' + result.headline[1];
    box.appendChild(head);
    const dl = document.createElement('dl');
    dl.className = 'calc-result__rows';
    result.rows.forEach(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      dl.appendChild(dt);
      dl.appendChild(dd);
    });
    box.appendChild(dl);
    if (result.notes && result.notes.length) {
      const ul = document.createElement('ul');
      ul.className = 'calc-result__notes';
      result.notes.forEach((n) => {
        const li = document.createElement('li');
        li.textContent = n;
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
  }

  function showError(box, message) {
    box.innerHTML = '';
    box.hidden = false;
    const p = document.createElement('p');
    p.className = 'calc-result__error';
    p.setAttribute('role', 'alert');
    p.textContent = message;
    box.appendChild(p);
  }

  function groupNumber(input) {
    const start = input.selectionStart;
    const before = input.value.slice(0, start).replace(/,/g, '').length;
    const rawValue = input.value.replace(/,/g, '').replace(/[^\d.-]/g, '');
    const parts = rawValue.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    input.value = parts.join('.');
    let seen = 0;
    let pos = 0;
    for (; pos < input.value.length; pos++) {
      if (input.value[pos] !== ',') seen++;
      if (seen >= before) break;
    }
    try { input.setSelectionRange(pos + (before ? 1 : 0), pos + (before ? 1 : 0)); } catch (e) {}
  }

  document.querySelectorAll('form[data-calc]').forEach(function (form) {
    const id = form.getAttribute('data-calc');
    const box = form.querySelector('[data-result]');
    form.querySelectorAll('input[data-group-number]').forEach(function (input) {
      input.addEventListener('input', function () { groupNumber(input); });
    });
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const calc = CALCS[id];
      if (!calc) return;
      try {
        render(box, calc(form));
        if (typeof box.scrollIntoView === 'function') box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (err) {
        showError(box, err && err.message ? err.message : '입력값을 확인해 주세요.');
      }
    });
    form.addEventListener('reset', function () {
      box.hidden = true;
      box.innerHTML = '';
    });
  });
})();
