import {
  REWARD_TYPES,
  SOURCE,
  adultsValue,
  authorized,
  ensureSchema,
  hotelCode,
  hotelKnown,
  isoDateValue,
  isoMonth,
  json,
  kstDate,
  monthWindowProblem
} from '../../_lib/hotel-calendar.js';

/**
 * 힐튼포숙지도 — 월별 달력 수집 결과 적재 (집 아이맥 워커 전용)
 *
 * POST /api/hotel/ingest                (Authorization: Bearer $HOTEL_INGEST_TOKEN || $AIR_INGEST_TOKEN)
 *   body: { hotelCode:"SELCICI", month:"2027-01", adults:2,
 *           days:[ { date:"2027-01-02", points:80000, cashKrw:574200,
 *                    rewardType:"standard"|"premium"|"sold_out"|"unknown",
 *                    currency?:"KRW", taxIncluded?:true, extraKrw?:0 }, … ],
 *           observedAt?:"2026-12-02T07:40:00+09:00", source?:"HILTON_CDP" }
 *   응답: { ok:true, hotelCode, month, adults, upserted, skipped, observedAt, valueDays }
 *
 * 규칙
 *   · 날짜는 **오늘(KST) 이전이면 저장하지 않는다**(skipped 로 센다) — 지난 날짜는 예약할 수 없다.
 *   · 달(month) 밖의 날짜도 저장하지 않는다(수집기가 인접 월 셀을 섞어 보내는 것을 막는다).
 *   · 저장 통화는 KRW 고정. 다른 통화가 오면 cashKrw 를 버리고 points/rewardType 만 남긴다
 *     (원화가 아닌 금액을 원화처럼 보여 주는 사고를 막는다 — 2026-11-28 현금가 오염 교훈).
 *   · `value_per_point = (cashKrw − extraKrw) / points` 를 서버가 다시 계산해 저장한다.
 *   · **단가·통화 경보**(2026-12-02 콘래드 서울 58,378원 사고): 1박 80,000원 미만·2,000만 원 초과,
 *     또는 1포인트 가치 1.5원 미만·40원 초과면 cash_krw 를 비우고 points/rewardType 만 저장한다.
 *     응답의 `cashDropped`·`cashDroppedDays` 로 몇 날짜를 버렸는지 돌려준다.
 *   · 같은 날짜·인원은 UPSERT(덮어쓰기) — 하루에 여러 번 조회해도 한 행만 남는다.
 *   · 호텔 코드는 `hotel_master` 로 검증한다(비어 있으면 형식 검사만).
 */

const MAX_DAYS = 40;

// 단위·통화 오류 방어 (2026-12-02 콘래드 서울 58,378원 사고)
//  수집기(아이맥)가 옛 코드를 들고 돌아도 D1 에는 상식 밖 금액이 들어가지 않게 서버가 한 번 더 본다.
//  실측 근거: 하이엔드 119곳 디렉터리 1박 최저 145,785원 · 원/P 2.19~13.67
const MIN_NIGHT_KRW = 80000;
const MAX_NIGHT_KRW = 20000000;
const MIN_VALUE_PER_POINT = 1.5;
const MAX_VALUE_PER_POINT = 40;

function cleanNumber(value) {
  const number = typeof value === 'string' ? Number(value.replace(/[^\d.\-]/g, '')) : Number(value);
  return Number.isFinite(number) ? number : null;
}

function readDay(raw, month, today) {
  if (!raw || typeof raw !== 'object') return { error: 'invalid_day' };
  const date = isoDateValue(raw.date);
  if (!date) return { error: 'invalid_day_date' };
  if (!date.startsWith(month)) return { skip: 'outside_month' };
  if (date < today) return { skip: 'past_date' };

  const rewardType = String(raw.rewardType || 'unknown').trim().toLowerCase();
  if (!REWARD_TYPES.has(rewardType)) return { error: 'invalid_reward_type' };

  const points = cleanNumber(raw.points);
  const cash = cleanNumber(raw.cashKrw);
  const extra = cleanNumber(raw.extraKrw) || 0;
  const currency = String(raw.currency || 'KRW').trim().toUpperCase();

  const cleanPoints = points !== null && points > 0 ? Math.round(points) : null;
  let cashKrw = currency === 'KRW' && cash !== null && cash > 0 ? cash : null;

  // 단가·통화 경보 — 원화가 맞다면 하이엔드 호텔 대역을 벗어날 수 없다.
  //  · 1박 80,000원 미만 / 2,000만 원 초과
  //  · 포인트가 있는 날의 1포인트 가치가 1.5원 미만 / 40원 초과(콘래드 서울 사고는 0.63~0.94원)
  //  해당하면 현금가만 버리고 포인트·숙박권 라벨은 남긴다.
  let cashDropped = null;
  if (cashKrw !== null) {
    const ratio = cleanPoints ? cashKrw / cleanPoints : null;
    if (cashKrw < MIN_NIGHT_KRW || cashKrw > MAX_NIGHT_KRW) {
      cashDropped = 'cash_out_of_band';
    } else if (ratio !== null && (ratio < MIN_VALUE_PER_POINT || ratio > MAX_VALUE_PER_POINT)) {
      cashDropped = 'value_per_point_out_of_band';
    }
    if (cashDropped) cashKrw = null;
  }

  const valuePerPoint = cleanPoints && cashKrw
    ? Math.round(((cashKrw - extra) / cleanPoints) * 100) / 100
    : null;

  return {
    cashDropped,
    day: {
      date,
      points: cleanPoints,
      cashKrw,
      extraKrw: extra,
      valuePerPoint,
      rewardType,
      currency: 'KRW',
      taxIncluded: raw.taxIncluded === true || raw.taxIncluded === 1,
      source: String(raw.source || SOURCE).slice(0, 40)
    }
  };
}

export async function onRequestPost({ request, env }) {
  const db = env.HOTEL_DB;
  if (!db) return json({ ok: false, error: 'database_unavailable' }, 503);

  const auth = authorized(request, env);
  if (auth.response) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const code = hotelCode(body && body.hotelCode);
  const month = isoMonth(body && body.month);
  if (!code) return json({ ok: false, error: 'invalid_hotel_code' }, 400);
  if (!month) return json({ ok: false, error: 'invalid_month' }, 400);
  const adults = adultsValue(body && body.adults, 2);

  const windowProblem = monthWindowProblem(month);
  if (windowProblem) return json({ ok: false, error: windowProblem }, 400);

  const rawDays = body && body.days;
  if (!Array.isArray(rawDays) || rawDays.length === 0) {
    return json({ ok: false, error: 'days_required' }, 400);
  }
  if (rawDays.length > MAX_DAYS) return json({ ok: false, error: 'too_many_days' }, 400);

  const observedAt = (() => {
    const raw = body && body.observedAt;
    const at = raw ? Date.parse(String(raw)) : NaN;
    return Number.isFinite(at) ? new Date(at).toISOString() : new Date().toISOString();
  })();
  const updatedAt = new Date().toISOString();
  const today = kstDate();

  try {
    await ensureSchema(db);

    const known = await hotelKnown(db, code);
    if (!known.known) return json({ ok: false, error: 'unknown_hotel' }, 400);

    const days = [];
    const skipped = [];
    const cashDropped = [];
    for (const raw of rawDays) {
      const parsed = readDay(raw, month, today);
      if (parsed.error) return json({ ok: false, error: parsed.error, day: raw }, 400);
      if (parsed.skip) { skipped.push({ date: raw && raw.date, reason: parsed.skip }); continue; }
      if (parsed.cashDropped) {
        cashDropped.push({ date: parsed.day.date, reason: parsed.cashDropped });
      }
      days.push(parsed.day);
    }

    if (!days.length) {
      return json({ ok: true, hotelCode: code, month, adults, upserted: 0, skipped,
                    observedAt, valueDays: 0, cashDropped: cashDropped.length });
    }

    const statement = db.prepare(
      `INSERT INTO hotel_calendar_observations
         (hotel_code, stay_date, month, adults, rooms, points, reward_type, cash_krw,
          extra_krw, value_per_point, currency, tax_included, source, observed_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 'KRW', ?, ?, ?, ?)
       ON CONFLICT (hotel_code, stay_date, adults) DO UPDATE SET
         month = excluded.month,
         points = excluded.points,
         reward_type = excluded.reward_type,
         cash_krw = excluded.cash_krw,
         extra_krw = excluded.extra_krw,
         value_per_point = excluded.value_per_point,
         currency = excluded.currency,
         tax_included = excluded.tax_included,
         source = excluded.source,
         observed_at = excluded.observed_at,
         updated_at = excluded.updated_at
       WHERE excluded.observed_at > hotel_calendar_observations.observed_at`
    );

    const statements = days.map(day =>
      statement.bind(
        code, day.date, month, adults, day.points, day.rewardType, day.cashKrw,
        day.extraKrw, day.valuePerPoint, day.taxIncluded ? 1 : 0, day.source,
        observedAt, updatedAt
      )
    );

    const written = await db.batch(statements);
    const changed = written.reduce((n, result) => n + Number(result?.meta?.changes || 0), 0);

    return json({
      ok: true,
      hotelCode: code,
      month,
      adults,
      upserted: changed,
      accepted: days.length,
      skipped,
      observedAt,
      valueDays: days.filter(day => day.valuePerPoint !== null).length,
      // 단가·통화 경보로 현금가를 버린 날 — 수집기 로그/큐 note 와 대조해 원인 추적에 쓴다.
      cashDropped: cashDropped.length,
      cashDroppedDays: cashDropped.slice(0, 8)
    });
  } catch (err) {
    return json({ ok: false, error: 'ingest_failed', detail: String(err).slice(0, 200) }, 500);
  }
}

export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (method === 'POST') return onRequestPost({ request, env });
  return json({ ok: false, error: 'method_not_allowed' }, 405);
}
