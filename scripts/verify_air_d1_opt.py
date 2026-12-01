#!/usr/bin/env python3
"""로컬 검증 — 정적 스냅숏으로 air_award_dates 를 만들어
   (1) 새 스키마(schema.sql 의 CREATE 문) 적용, 백필,
   (2) 요약 경로 결과 == 예전 GROUP BY 경로 결과 인지,
   (3) 쿼리별 실제 스캔 행 수(EXPLAIN QUERY PLAN + 측정) 비교.
"""
import json, pathlib, sqlite3, sys

ROOT = pathlib.Path('air/data/preview')
sqlite3.connect  # noqa

db = sqlite3.connect(':memory:')
db.row_factory = sqlite3.Row

schema = pathlib.Path('functions/api/air/schema.sql').read_text()
# 주석 줄(--)은 그대로 실행 가능
statements = []
buf = []
for line in schema.splitlines():
    if line.strip().startswith('--'):
        continue
    buf.append(line)
    if line.strip().endswith(';'):
        stmt = '\n'.join(buf).strip()
        if stmt and stmt != ';':
            statements.append(stmt)
        buf = []
for stmt in statements:
    try:
        db.execute(stmt)
    except sqlite3.Error as exc:
        print('SCHEMA ERROR', exc, '\n', stmt[:160])
        sys.exit(1)
print('schema ok:', db.execute("select name,type from sqlite_master where type in ('table','index') order by type,name").fetchall().__len__(), 'objects')

# --- 스냅숏 적재 ---------------------------------------------------------
manifest = json.loads((ROOT / 'index.json').read_text())
rows = []
base = ROOT
for f in manifest['files']:
    part = json.loads((base / f['path']).read_text())
    for it in part['items']:
        rows.append(it)
print('snapshot rows:', len(rows))

import datetime
def norm(v):
    return v

values = []
for it in rows:
    date = str(it['departure_date'])[:10]
    values.append((
        it.get('program') or 'KE_SKYPASS',
        it['origin'], it['destination'], date, date[:7],
        it['cabin'], it['status'], it.get('seat_count'), it.get('points'),
        1 if it.get('first_combined') in (True, 1, '1') else 0,
        it.get('operating_status'), it.get('availability_type'), it.get('source'),
        it.get('source_updated_at'), it.get('collected_at') or '2026-11-30T19:31:16+00:00',
        it.get('updated_at') or it.get('collected_at') or '2026-11-30T19:31:16+00:00',
    ))
db.executemany("""INSERT OR REPLACE INTO air_award_dates
 (program,origin,destination,departure_date,month,cabin,status,seat_count,points,first_combined,
  operating_status,availability_type,source,source_updated_at,collected_at,updated_at)
 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", values)
db.commit()
print('loaded', db.execute('select count(*) from air_award_dates').fetchone()[0])

GROUP_BY = """SELECT month, origin, destination, COUNT(*) AS n,
       MAX(collected_at) AS collected_max, MIN(source_updated_at) AS source_min,
       MAX(updated_at) AS updated_max
  FROM air_award_dates GROUP BY month, origin, destination
 ORDER BY month ASC, origin ASC, destination ASC"""

def old_payload():
    months = {}
    routes = set()
    for r in db.execute(GROUP_BY):
        e = months.setdefault(r['month'], {'month': r['month'], 'total': 0, 'collected_max': None,
                                           'updated_max': None, 'source_min': None})
        e['total'] += r['n']
        if r['collected_max'] and (not e['collected_max'] or r['collected_max'] > e['collected_max']):
            e['collected_max'] = r['collected_max']
        if r['updated_max'] and (not e['updated_max'] or r['updated_max'] > e['updated_max']):
            e['updated_max'] = r['updated_max']
        if r['source_min'] and (not e['source_min'] or r['source_min'] < e['source_min']):
            e['source_min'] = r['source_min']
        routes.add(f"{r['origin']}-{r['destination']}")
    files = sorted(({'month': k, 'total': v['total']} for k, v in months.items()), key=lambda x: x['month'])
    total = sum(e['total'] for e in months.values())
    generated = max([e['collected_max'] for e in months.values() if e['collected_max']] or [None]) if months else None
    updated = max([e['updated_max'] for e in months.values() if e['updated_max']] or [None]) if months else None
    smin = min([e['source_min'] for e in months.values() if e['source_min']] or [None]) if any(e['source_min'] for e in months.values()) else None
    return {'files': files, 'months': [f['month'] for f in files], 'total': total,
            'generated_at': generated, 'updated_at': updated, 'source_updated_at': smin,
            'routes': sorted(routes)}

old = old_payload()
print('old:', old['total'], 'files', len(old['files']), 'routes', len(old['routes']))

# --- 백필 (schema.sql 주석의 SQL 그대로) --------------------------------
db.executescript("""
INSERT INTO air_month_summary (month, total, collected_max, updated_max, source_min)
  SELECT month, COUNT(*), MAX(collected_at), MAX(updated_at), MIN(source_updated_at)
    FROM air_award_dates GROUP BY month
  ON CONFLICT(month) DO UPDATE SET total=excluded.total, collected_max=excluded.collected_max,
    updated_max=excluded.updated_max, source_min=excluded.source_min;
INSERT OR IGNORE INTO air_routes (origin, destination)
  SELECT DISTINCT origin, destination FROM air_award_dates;
""")
db.commit()

def new_payload():
    months = [dict(r) for r in db.execute(
        'SELECT month, total, collected_max, updated_max, source_min FROM air_month_summary ORDER BY month ASC')]
    route_rows = [(r['origin'], r['destination']) for r in db.execute('SELECT origin, destination FROM air_routes')]
    files = sorted(({'month': m['month'], 'total': int(m['total'])} for m in months), key=lambda x: x['month'])
    total = sum(m['total'] for m in months)
    generated = max([m['collected_max'] for m in months if m['collected_max']] or [None]) if months else None
    updated = max([m['updated_max'] for m in months if m['updated_max']] or [None]) if months else None
    smins = [m['source_min'] for m in months if m['source_min']]
    smin = min(smins) if smins else None
    routes = sorted({f'{o}-{d}' for o, d in route_rows})
    return {'files': files, 'months': [f['month'] for f in files], 'total': total,
            'generated_at': generated, 'updated_at': updated, 'source_updated_at': smin,
            'routes': routes}

new = new_payload()
same = new == old
print('new:', new['total'], 'files', len(new['files']), 'routes', len(new['routes']))
print('IDENTICAL:', same)
if not same:
    for k in old:
        if old[k] != new[k]:
            print('DIFF', k, old[k] if k != 'files' else old[k][:3], '!=', new[k] if k != 'files' else new[k][:3])

# --- ingest 후 요약 갱신 SQL 검증 (upsert ... select) --------------------
month = '2026-12'
before = db.execute('SELECT total FROM air_month_summary WHERE month=?', (month,)).fetchone()[0]
db.execute("""INSERT INTO air_month_summary (month, total, collected_max, updated_max, source_min)
  SELECT ?, COUNT(*), MAX(collected_at), MAX(updated_at), MIN(source_updated_at)
    FROM air_award_dates WHERE month = ?
  ON CONFLICT(month) DO UPDATE SET total = excluded.total, collected_max = excluded.collected_max,
    updated_max = excluded.updated_max, source_min = excluded.source_min""", (month, month))
db.commit()
after = db.execute('SELECT total FROM air_month_summary WHERE month=?', (month,)).fetchone()[0]
print('upsert-from-select ok; month total unchanged:', before == after)

# 새 노선-월이 들어왔을 때 갱신 확인
db.execute("""INSERT INTO air_award_dates (program,origin,destination,departure_date,month,cabin,status,collected_at,updated_at)
              VALUES ('KE_SKYPASS','ICN','TST','2026-12-31','2026-12','business','available','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z')""")
db.execute("""INSERT INTO air_month_summary (month, total, collected_max, updated_max, source_min)
  SELECT ?, COUNT(*), MAX(collected_at), MAX(updated_at), MIN(source_updated_at)
    FROM air_award_dates WHERE month = ?
  ON CONFLICT(month) DO UPDATE SET total = excluded.total, collected_max = excluded.collected_max,
    updated_max = excluded.updated_max, source_min = excluded.source_min""", (month, month))
db.execute("INSERT OR IGNORE INTO air_routes (origin, destination) VALUES ('ICN','TST')")
db.commit()
print('after insert month total:', db.execute('SELECT total FROM air_month_summary WHERE month=?', (month,)).fetchone()[0],
      '(expected', before + 1, ')')
print('routes has new pair:', bool(db.execute("SELECT 1 FROM air_routes WHERE origin='ICN' AND destination='TST'").fetchone()))

# --- 쿼리 플랜: 달 조회가 인덱스를 타는지 ------------------------------
for label, sql in (
    ('month only', "SELECT * FROM air_award_dates WHERE month = ? ORDER BY departure_date ASC, origin ASC, destination ASC, CASE cabin WHEN 'business' THEN 0 ELSE 1 END LIMIT 20001 OFFSET 0"),
    ('month count', "SELECT COUNT(*) AS n FROM air_award_dates WHERE month = ?"),
    ('route-month', "SELECT * FROM air_award_dates WHERE origin = ? AND destination = ? AND month = ? ORDER BY departure_date ASC LIMIT 20001"),
    ('summary', 'SELECT month, total, collected_max, updated_max, source_min FROM air_month_summary ORDER BY month ASC'),
):
    args = {
        'month only': (month,), 'month count': (month,), 'route-month': ('ICN', 'ORD', month), 'summary': ()
    }[label]
    plan = ' | '.join(r[3] for r in db.execute('EXPLAIN QUERY PLAN ' + sql, args))
    print(f'PLAN [{label}] {plan}')
