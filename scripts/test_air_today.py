from pathlib import Path
import re
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[1]
SQL = re.search(r"export const SQL = `(.*?)`;", (ROOT / "functions/api/air/today.js").read_text(), re.S)[1]


class TodaySeats(unittest.TestCase):
    def test_real_sql(self):
        db = sqlite3.connect(":memory:")
        db.row_factory = sqlite3.Row
        db.executescript((ROOT / "functions/api/air/schema.sql").read_text())
        for dst, t, actor, collected in [
            ("JFK", "01:00", "full-scope:daily", "10:00"),
            ("JFK", "01:10", "full-scope:daily", "10:10"),
            ("FRA", "01:20", "full-scope:near-term-first", "10:20"),
            ("JFK", "02:00", "full-scope:queue", "11:00"),
            ("LHR", "02:00", "full-scope:queue", "11:00"),
            ("HKG", "02:00", "full-scope:queue", "11:00"),
            ("MEL", "02:00", "full-scope:daily", "11:00"),
            ("NRT", "02:00", "local", "11:00"),
        ]:
            db.execute("""INSERT INTO air_ingest_runs(origin,destination,month,collected_at,received_at,actor)
                        VALUES ('ICN',?,'2027-01',?,?,?)""",
                       (dst, f"2026-12-11T{collected}:00+09:00", f"2026-12-11T{t}:00.000Z", actor))
        for dst, status, end in [("JFK","done","03:00"),("LHR","processing",None),("HKG","failed","03:00")]:
            db.execute("""INSERT INTO air_refresh_queue(origin,destination,month,status,requested_at,started_at,finished_at,requester,note)
                          VALUES ('ICN',?,'2027-01',?,'2026-12-11T01:11:00.000Z','2026-12-11T01:30:00.000Z',?,'private','private')""",
                       (dst,status,end and f"2026-12-11T{end}:00.000Z"))
        for cabin,status,day in [("business","available","02"),("business","available","09"),("first","unknown","02")]:
            db.execute("""INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at)
                        VALUES ('ICN','JFK',?,'2027-01',?,?,'t','t')""", (f"2027-01-{day}",cabin,status))
        args = (0, 100, "2026-12-10T15:00:00.000Z", "2026-12-11T15:00:00.000Z",
                "2026-12-10T15:00:00.000Z", "2026-12-11T15:00:00.000Z",
                "2026-12-10T15:00:00.000Z", "2026-12-10T15:00:00.000Z", "2026-12-10T15:00:00.000Z", "2026-12-11")
        plan = " ".join(row[3] for row in db.execute("EXPLAIN QUERY PLAN " + SQL, args))
        self.assertIn("idx_air_award_route_month_order", plan)
        self.assertIn("INTEGER PRIMARY KEY", plan)
        rows = [dict(row) for row in db.execute(SQL, args)]
        self.assertEqual([(r["destination"], r["source"]) for r in rows],
                         [("JFK","queue"),("FRA","near_term_first"),("JFK","collection")])
        self.assertEqual(rows[2]["checked_at"], "2026-12-11T10:10:00+09:00")
        for r in [row for row in rows if row["destination"] == "JFK"]:
            self.assertEqual(r["business_date"], "2027-01-02")
            self.assertFalse(r["first_seen"])
            self.assertIsNone(r["first_date"])
            self.assertFalse(set(r) & {"requester","note","actor","id"})

    def test_today_view_has_separate_near_term_first_submenu(self):
        view = (ROOT / "air/assets/view-today.js").read_text()
        self.assertIn('row.source === "near_term_first"', view)
        self.assertIn('href: "#near-term-first"', view)
        self.assertIn('section("near-term-first", "일등석 운항 노선 · 30일 이내 좌석"', view)


if __name__ == "__main__":
    unittest.main()
