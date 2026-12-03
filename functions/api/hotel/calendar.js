import {
  FRESH_POLICY,
  adultsValue,
  ensureSchema,
  hotelCode,
  isoMonth,
  json,
  kstDate,
  monthFreshness,
  monthWindowProblem,
  queueCounts
} from '../../_lib/hotel-calendar.js';

/**
 * 힐튼포숙지도 — 월별 달력 조회 (D1 저장분)
 *
 * GET /api/hotel/calendar?hotelCode=SELCICI&month=2027-01&adults=2
 *   응답: { ok:true, hotelCode, month, adults,
 *           days:[{ date, points, cashKrw, valuePerPoint, rewardType, observedAt,
 *                   currency, taxIncluded }],
 *           counts:{ days, standard, premium, soldOut, unknown, withCash, minPoints },
 *           freshness:{ rows, collected_at, hours, fresh, fresh_policy, fresh_hours },
 *           queue:{ pending, processing, requested_24h },
 *           empty:true|false }
 *
 *   · 저장된 달력이 없으면 `days: []`, `empty: true`, `freshness.fresh: false`.
 *     프론트는 이때 `POST /api/hotel/refresh-request` 로 웹큐에 넣고 상태를 지켜본다.
 *   · 12시간이 지난 관측도 **지우지 않고** 내려 주되 `freshness.fresh:false` 로 알린다
 *     (화면은 '오래된 값' 표시 + 재조회 버튼).
 *   · 오늘(KST) 이전 날짜는 결과에서 뺀다(지난 날짜는 예약할 수 없다).
 *   · D1 바인딩(HOTEL_DB)이 없으면 503 database_unavailable.
 */

function dayOf(row) {
  return {
    date: row.stay_date,
    points: Number.isFinite(row.points) ? row.points : null,
    cashKrw: Number.isFinite(row.cash_krw) ? row.cash_krw : null,
    extraKrw: Number.isFinite(row.extra_krw) ? row.extra_krw : 0,
    valuePerPoint: Number.isFinite(row.value_per_point) ? row.value_per_point : null,
    rewardType: row.reward_type || 'unknown',
    currency: row.currency || 'KRW',
    taxIncluded: row.tax_included === 1,
    observedAt: row.observed_at,
    source: row.source || null
  };
}

export async function onRequestGet({ request, env }) {
  const db = env.HOTEL_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const url = new URL(request.url);
  const code = hotelCode(url.searchParams.get('hotelCode'));
  const month = isoMonth(url.searchParams.get('month'));
  const adults = adultsValue(url.searchParams.get('adults'), 2);

  if (!code) return json({ ok: false, error: 'invalid_hotel_code' }, 400);
  if (!month) return json({ ok: false, error: 'invalid_month' }, 400);
  const windowProblem = monthWindowProblem(month);
  if (windowProblem) return json({ ok: false, error: windowProblem }, 400);

  try {
    await ensureSchema(db);

    const { results } = await db
      .prepare(
        `SELECT * FROM hotel_calendar_observations
          WHERE hotel_code = ? AND month = ? AND adults = ?
          ORDER BY stay_date ASC`
      )
      .bind(code, month, adults)
      .all();

    const today = kstDate();
    const days = (results || []).map(dayOf).filter(day => day.date >= today);
    const counts = {
      days: days.length,
      standard: days.filter(day => day.rewardType === 'standard').length,
      premium: days.filter(day => day.rewardType === 'premium').length,
      soldOut: days.filter(day => day.rewardType === 'sold_out').length,
      unknown: days.filter(day => day.rewardType === 'unknown').length,
      withCash: days.filter(day => day.cashKrw != null).length,
      minPoints: days.reduce(
        (min, day) => (day.points != null && (min === null || day.points < min) ? day.points : min),
        null
      )
    };

    const freshness = await monthFreshness(db, code, month, adults);

    return json(
      {
        ok: true,
        hotelCode: code,
        month,
        adults,
        days,
        counts,
        freshness,
        queue: await queueCounts(db),
        empty: days.length === 0,
        fresh_policy: FRESH_POLICY
      },
      200,
      'public, max-age=60'
    );
  } catch (err) {
    return json({ ok: false, error: 'calendar_unavailable', detail: String(err).slice(0, 200) }, 500);
  }
}

export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') return onRequestGet({ request, env });
  return json({ ok: false, error: 'method_not_allowed' }, 405);
}
