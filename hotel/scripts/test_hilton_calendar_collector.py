#!/usr/bin/env python3
"""힐튼 월별 달력 수집기·웹큐 워커 오프라인 단위 테스트 — 네트워크·브라우저를 쓰지 않는다.

    python3 hotel/scripts/test_hilton_calendar_collector.py
"""
from __future__ import annotations

import json
import pathlib
import sys
import tempfile
import unittest
from datetime import timedelta
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import hilton_calendar_collector as hc  # noqa: E402
import hilton_queue_worker as hw  # noqa: E402

POINTS_STANDARD = ("Best price, December 2 through December 3, 80,000 Points per night for 1 night. "
                   "Standard Room Reward. Choose room.")
POINTS_PREMIUM = ("December 5 through December 6, 274,000 Points per night for 1 night. "
                  "Premium Room Rewards. Choose room.")
SOLD_OUT = "Hotel sold out for December 8."
CASH = ("December 2 through December 3, ₩574,200 average per night for 1 night. "
        "Honors Discount. Choose room.")


class ParseTests(unittest.TestCase):
    def test_points_standard(self):
        row = hc.parse_day_label(POINTS_STANDARD, "2026-12")
        self.assertEqual(row, {"date": "2026-12-02", "points": 80000, "cashKrw": None,
                               "rewardType": "standard"})

    def test_points_premium(self):
        row = hc.parse_day_label(POINTS_PREMIUM, "2026-12")
        self.assertEqual((row["date"], row["points"], row["rewardType"]),
                         ("2026-12-05", 274000, "premium"))

    def test_sold_out_label(self):
        row = hc.parse_day_label(SOLD_OUT, "2026-12")
        self.assertEqual((row["date"], row["rewardType"], row["points"]),
                         ("2026-12-08", "sold_out", None))

    def test_cash_label(self):
        row = hc.parse_day_label(CASH, "2026-12")
        self.assertEqual((row["date"], row["cashKrw"], row["points"]),
                         ("2026-12-02", 574200, None))

    def test_non_krw_cash_is_not_stored(self):
        # 호텔 기본 통화가 JPY 인 화면을 그대로 읽으면 원화처럼 보이는 사고가 난다 — 저장하지 않는다.
        row = hc.parse_day_label("December 9 through December 10, ¥96,991 average per night "
                                 "for 1 night. Honors Discount. Choose room.", "2026-12")
        self.assertIsNone(row["cashKrw"])

    def test_unrelated_labels_ignored(self):
        for label in ("", "Choose room.", "Best price", "January 2027"):
            self.assertIsNone(hc.parse_day_label(label, "2026-12"), label)

    def test_other_month_january_labels(self):
        """2026-12-02 실서버 January 2027 탭 라벨 — 월 인자를 바꿔도 날짜가 맞아야 한다."""
        premium = hc.parse_day_label("January 1 through January 2, 286,000 Points per night "
                                     "for 1 night. Premium Room Rewards. Choose room.", "2027-01")
        self.assertEqual((premium["date"], premium["points"], premium["rewardType"]),
                         ("2027-01-01", 286000, "premium"))
        standard = hc.parse_day_label("Best price, January 3 through January 4, 80,000 Points per "
                                      "night for 1 night. Standard Room Reward. Choose room.",
                                      "2027-01")
        self.assertEqual((standard["date"], standard["points"]), ("2027-01-03", 80000))
        tail = "Best price, January 31 through February 1, 80,000 Points per night for 1 night. " \
               "Standard Room Reward. Choose room."
        self.assertEqual(hc.parse_day_label(tail, "2027-01")["date"], "2027-01-31")

    def test_past_day_label_parses_as_date(self):
        # 'December 1.' 은 지난 날짜(disabled) 라벨 — 날짜로는 읽고 병합에서 걸러진다.
        row = hc.parse_day_label("December 1.", "2026-12")
        self.assertEqual((row["date"], row["rewardType"]), ("2026-12-01", "unknown"))
        self.assertEqual(hc.merge_month("2026-12", [row], [], today="2026-12-02"), [])

    def test_month_boundaries(self):
        self.assertEqual(hc.resolve_date("2026-12", "January", 1), "2027-01-01")
        self.assertEqual(hc.resolve_date("2027-01", "December", 31), "2026-12-31")
        self.assertEqual(hc.resolve_date("2027-01", "January", 31), "2027-01-31")

    def test_month_helpers(self):
        self.assertEqual(hc.month_tab_names("2027-01"), ("January 2027", "Jan 2027"))
        self.assertEqual((hc.month_days("2026-12"), hc.month_days("2027-02"),
                          hc.month_days("2028-02")), (31, 28, 29))
        with self.assertRaises(ValueError):
            hc.month_from_str("2027-13")


class UrlTests(unittest.TestCase):
    def test_calendar_url_uses_measured_path(self):
        url = hc.build_month_url("selcici", "2027-01", 2, arrival="2026-12-03")
        self.assertIn("/en/book/reservation/flexibledates/", url)
        self.assertNotIn("flexible-dates", url)     # 이 경로는 404 (2026-12-02 실측)
        self.assertIn("ctyhocn=SELCICI", url)
        self.assertIn("arrivalDate=2026-12-03", url)
        self.assertIn("departureDate=2026-12-04", url)
        self.assertIn("redeemPts=true", url)
        self.assertIn("room1NumAdults=2", url)

    def test_default_arrival_is_tomorrow(self):
        url = hc.build_month_url("SELCICI", "2027-03", 2)
        tomorrow = (hc.now_kst().date() + timedelta(days=1)).isoformat()
        self.assertIn(f"arrivalDate={tomorrow}", url)


class MergeTests(unittest.TestCase):
    def setUp(self):
        self.points = [hc.parse_day_label(POINTS_STANDARD, "2026-12"),
                       hc.parse_day_label(POINTS_PREMIUM, "2026-12"),
                       hc.parse_day_label(SOLD_OUT, "2026-12")]
        self.cash = [hc.parse_day_label(CASH, "2026-12")]

    def test_merge_combines_points_and_cash(self):
        days = hc.merge_month("2026-12", self.points, self.cash, today="2026-12-01")
        self.assertEqual(len(days), 3)
        self.assertEqual((days[0]["points"], days[0]["cashKrw"]), (80000, 574200))
        self.assertEqual(days[0]["valuePerPoint"], 7.18)
        self.assertEqual(days[2]["rewardType"], "sold_out")

    def test_past_and_other_month_dropped(self):
        days = hc.merge_month("2026-12", self.points, self.cash, today="2026-12-03")
        self.assertEqual(days[0]["date"], "2026-12-05")
        self.assertEqual(hc.merge_month("2027-01", self.points, self.cash, today="2026-12-01"), [])

    def test_cash_only_day_kept(self):
        days = hc.merge_month("2026-12", [], self.cash, today="2026-12-01")
        self.assertEqual((len(days), days[0]["points"], days[0]["cashKrw"]), (1, None, 574200))

    def test_tax_flag_is_carried(self):
        days = hc.merge_month("2026-12", self.points, self.cash, today="2026-12-01",
                              tax_included=False)
        self.assertFalse(days[0]["taxIncluded"])

    def test_all_sold_out_guard(self):
        self.assertTrue(hc.all_sold_out([{"rewardType": "sold_out"} for _ in range(30)]))
        self.assertFalse(hc.all_sold_out([{"rewardType": "sold_out"}, {"rewardType": "standard"}]))
        self.assertFalse(hc.all_sold_out([{"rewardType": "sold_out"}] * 5))


class ReadyStateTests(unittest.TestCase):
    """달 전환 로딩 자리표시자를 '진짜 매진'과 구분한다(2026-12-02 실측)."""

    @staticmethod
    def data(labels: list[str], loading: bool = False) -> dict:
        return {"days": [{"label": label} for label in labels], "loading": loading}

    def test_priced_month(self):
        data = self.data(["Best price, January 3 through January 4, 80,000 Points per night "
                          "for 1 night. Standard Room Reward. Choose room."])
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=False), "priced")

    def test_loading_placeholder_is_not_sold_out(self):
        data = self.data([f"Hotel sold out for January {day}." for day in range(1, 32)], loading=True)
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=False), "loading")

    def test_really_sold_out_after_loading(self):
        data = self.data([f"Hotel sold out for January {day}." for day in range(1, 32)], loading=False)
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=False), "soldout")

    def test_other_month_cells_are_ignored(self):
        data = self.data(["Best price, December 2 through December 3, 80,000 Points per night "
                          "for 1 night. Standard Room Reward. Choose room."])
        self.assertEqual(hc.month_cell_labels(data, "2027-01"), [])
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=False), "loading")

    def test_cash_mode_needs_cash_labels(self):
        data = self.data(["Best price, January 3 through January 4, 80,000 Points per night "
                          "for 1 night. Standard Room Reward. Choose room."])
        self.assertEqual(hc.month_ready_state(data, "2027-01", want_cash=True), "loading")

    def test_live_december_sample(self):
        """2026-12-02 실서버에서 긁은 현금 라벨 30건이 전부 판독되어야 한다."""
        sample = json.loads((HERE / "data" / "calendar" / "live-sample-2026-12-cash.json")
                            .read_text(encoding="utf-8"))
        rows = [hc.parse_day_label(label, "2026-12") for label in sample["labels"]]
        rows = [row for row in rows if row]
        self.assertEqual(len(rows), len(sample["labels"]))
        priced = [row for row in rows if row["cashKrw"]]
        self.assertEqual(len(priced), 29)                     # 8일은 매진(라벨 1건)
        self.assertEqual(priced[0]["cashKrw"], 574200)
        self.assertEqual(priced[0]["date"], "2026-12-02")
        self.assertTrue(all(row["date"].startswith("2026-12") for row in rows))
        days = hc.merge_month("2026-12", rows, rows, today="2026-12-01")
        self.assertEqual(len(days), 30)
        self.assertEqual(hc.month_ready_state(self.data(sample["labels"]), "2026-12",
                                             want_cash=True), "priced")


class CooldownTests(unittest.TestCase):
    """힐튼 전용 쿨다운 파일 — 마일지도 파일과 섞이지 않아야 한다."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        self.patchers = [
            mock.patch.object(hw, "RUNTIME", self.root),
            mock.patch.object(hw, "COOLDOWN_FILE", self.root / "hilton-cooldown.json"),
        ]
        for patcher in self.patchers:
            patcher.start()
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(lambda: [p.stop() for p in self.patchers])

    def test_write_and_read(self):
        self.assertIsNone(hw.cooldown_until())
        not_before = hw.write_cooldown("HALT_HTTP_403")
        self.assertTrue((self.root / "hilton-cooldown.json").is_file())
        payload = json.loads((self.root / "hilton-cooldown.json").read_text())
        self.assertEqual(payload["reason"], "HALT_HTTP_403")
        self.assertEqual(payload["not_before"], not_before)
        self.assertIsNotNone(hw.cooldown_until())

    def test_expired_cooldown_is_ignored(self):
        past = (hw.now_kst() - timedelta(minutes=1)).isoformat()
        (self.root / "hilton-cooldown.json").write_text(json.dumps({"not_before": past}))
        self.assertIsNone(hw.cooldown_until())

    def test_clear_cooldown(self):
        hw.write_cooldown("HALT_CAPTCHA")
        hw.clear_cooldown()
        self.assertIsNone(hw.cooldown_until())


class MilemapGateTests(unittest.TestCase):
    def test_turn_when_milemap_idle(self):
        allowed, why = hw.hilton_turn({"pending": 0, "processing": 0}, None)
        self.assertTrue(allowed)
        self.assertIn("MILEMAP_IDLE", why)

    def test_wait_when_milemap_has_work(self):
        allowed, why = hw.hilton_turn({"pending": 84, "processing": 1}, None)
        self.assertFalse(allowed)
        self.assertIn("MILEMAP_BUSY", why)

    def test_rest_window_allows_hilton(self):
        rest = hw.now_kst() + timedelta(minutes=20)
        allowed, why = hw.hilton_turn({"pending": 12, "processing": 0}, rest)
        self.assertTrue(allowed)
        self.assertIn("MILEMAP_RESTING", why)

    def test_unknown_status_is_conservative(self):
        allowed, why = hw.hilton_turn(None, None)
        self.assertFalse(allowed)
        self.assertEqual(why, "MILEMAP_STATUS_UNAVAILABLE")

    def test_rest_file_is_read_from_runtime(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            future = (hw.now_kst() + timedelta(minutes=15)).isoformat()
            (root / "daily-not-before.json").write_text(json.dumps({"not_before": future}))
            self.assertIsNotNone(hw.milemap_rest_until(root))
            past = (hw.now_kst() - timedelta(minutes=5)).isoformat()
            (root / "daily-not-before.json").write_text(json.dumps({"not_before": past}))
            self.assertIsNone(hw.milemap_rest_until(root))


class ScheduleLockTests(unittest.TestCase):
    def test_borrow_without_lock_file(self):
        with hw.borrow_schedule_lock([]) as acquired:
            self.assertTrue(acquired)

    def test_busy_lock_is_not_taken(self):
        import fcntl
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "schedule.lock"
            path.write_text("")
            handle = open(path, "a")
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            try:
                with hw.borrow_schedule_lock([path], wait_seconds=0) as acquired:
                    self.assertFalse(acquired)
            finally:
                fcntl.flock(handle, fcntl.LOCK_UN)
                handle.close()

    def test_free_lock_is_taken_and_released(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "schedule.lock"
            path.write_text("")
            with hw.borrow_schedule_lock([path], wait_seconds=0) as acquired:
                self.assertTrue(acquired)


class WorkerFlowTests(unittest.TestCase):
    """큐 1건 처리 — 네트워크는 collector.http_json 만 mock 한다."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        self.reports = []
        self.posts = []
        patchers = [
            mock.patch.object(hw, "RUNTIME", self.root),
            mock.patch.object(hw, "COOLDOWN_FILE", self.root / "hilton-cooldown.json"),
            mock.patch.object(hw, "STATUS_LOG", self.root / "status.json"),
            mock.patch.object(hw, "ensure_chrome", lambda url, log=None, wait_seconds=30: True),
        ]
        for patcher in patchers:
            patcher.start()
            self.addCleanup(patcher.stop)
        self.args = mock.Mock(attach="http://127.0.0.1:9223", api_base="https://example.test/api/hotel",
                              dry_run=False, timeout_ms=1000, lock_wait_seconds=0)

    def fake_report(self, token, item_id, status, reason=None, note=None):
        self.reports.append({"id": item_id, "status": status, "reason": reason, "note": note})
        return 200, {"ok": True, "requeued": False}

    def test_fresh_item_skips_browser(self):
        item = {"id": 7, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2, "retryCount": 0}
        with mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(collector_module(), "collect_and_ingest") as collect:
            outcome = hw.handle_item(item, {"fresh": True, "hours": 3.0, "collected_at": "x"},
                                     "tok", self.args, [])
        collect.assert_not_called()
        self.assertEqual(outcome["status"], "ok")
        self.assertEqual(self.reports[0]["status"], "done")
        self.assertIn("skipped_fresh", self.reports[0]["note"])

    def test_collect_success_reports_done(self):
        item = {"id": 8, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2}
        result = {"status": "ok", "days": 31, "meta": {"standard": 20, "premium": 5, "soldOut": 2}}
        with mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(collector_module(), "collect_and_ingest", return_value=result):
            outcome = hw.handle_item(item, {"fresh": False}, "tok", self.args, [])
        self.assertEqual(outcome["status"], "ok")
        self.assertEqual(self.reports[0]["status"], "done")
        self.assertIn("days=31", self.reports[0]["note"])

    def test_collect_failure_reports_failed_not_stop(self):
        item = {"id": 9, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2}
        result = {"status": "failed", "reason": "HALT_CALENDAR_EMPTY", "detail": "0건"}
        with mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(collector_module(), "collect_and_ingest", return_value=result):
            outcome = hw.handle_item(item, {"fresh": False}, "tok", self.args, [])
        self.assertEqual(outcome["status"], "failed")
        self.assertEqual(self.reports[0]["status"], "failed")
        self.assertEqual(self.reports[0]["reason"], "HALT_CALENDAR_EMPTY")

    def test_403_writes_hilton_cooldown_and_stops(self):
        item = {"id": 10, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2}
        result = {"status": "failed", "reason": "HALT_HTTP_403", "detail": "calendar",
                  "blocked": True}
        with mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(hw, "post_status", lambda *a, **k: 200), \
                mock.patch.object(hw, "claim",
                                  lambda token: (200, {"item": item, "fresh": {"fresh": False},
                                                       "counts": {"pending": 0, "processing": 1}})), \
                mock.patch.object(hw, "milemap_status",
                                  lambda url=None, timeout=12: {"pending": 0, "processing": 0}), \
                mock.patch.object(hw, "milemap_runtime", return_value=None), \
                mock.patch.object(collector_module(), "collect_and_ingest", return_value=result):
            outcome = hw.run_round("tok", self.args)
        self.assertEqual(outcome["status"], "cooldown")
        self.assertTrue((self.root / "hilton-cooldown.json").is_file())
        self.assertEqual(json.loads((self.root / "hilton-cooldown.json").read_text())["reason"],
                         "HALT_HTTP_403")

    def test_busy_milemap_means_no_claim(self):
        claimed = []
        statuses = []
        with mock.patch.object(hw, "claim", lambda token: claimed.append(token) or (200, {})), \
                mock.patch.object(hw, "milemap_status",
                                  lambda url=None, timeout=12: {"pending": 84, "processing": 1}), \
                mock.patch.object(hw, "milemap_runtime", return_value=None), \
                mock.patch.object(hw, "post_status",
                                  lambda *a, **k: statuses.append((a, k)) or 200):
            outcome = hw.run_round("tok", self.args)
        self.assertEqual(outcome["status"], "waited")
        self.assertEqual(claimed, [])
        self.assertEqual(statuses[0][0][:2], ("tok", "running"))
        self.assertEqual(statuses[0][1]["reason"], "MILEMAP_BUSY pending=84 processing=1")

    def test_idle_when_queue_empty(self):
        with mock.patch.object(hw, "claim",
                               lambda token: (200, {"item": None, "counts": {"pending": 0}})), \
                mock.patch.object(hw, "post_status", lambda *a, **k: 200), \
                mock.patch.object(hw, "milemap_status",
                                  lambda url=None, timeout=12: {"pending": 0, "processing": 0}), \
                mock.patch.object(hw, "milemap_runtime", return_value=None):
            outcome = hw.run_round("tok", self.args)
        self.assertEqual(outcome["status"], "idle")

    def test_missing_browser_is_reported_not_collected(self):
        item = {"id": 11, "hotelCode": "SELCICI", "month": "2026-12", "adults": 2}
        with mock.patch.object(hw, "ensure_chrome", lambda *a, **k: False), \
                mock.patch.object(hw, "report", self.fake_report), \
                mock.patch.object(collector_module(), "collect_and_ingest") as collect:
            outcome = hw.handle_item(item, {"fresh": False}, "tok", self.args, [])
        collect.assert_not_called()
        self.assertEqual((outcome["status"], outcome["reason"]), ("failed", "CHROME_NOT_READY"))
        self.assertEqual(self.reports[0]["reason"], "CHROME_NOT_READY")

    def test_queue_auth_failure_stops(self):
        with mock.patch.object(hw, "claim", lambda token: (403, {"error": "forbidden"})), \
                mock.patch.object(hw, "post_status", lambda *a, **k: 200), \
                mock.patch.object(hw, "milemap_status",
                                  lambda url=None, timeout=12: {"pending": 0, "processing": 0}), \
                mock.patch.object(hw, "milemap_runtime", return_value=None):
            outcome = hw.run_round("tok", self.args)
        self.assertEqual(outcome["status"], "stop")
        self.assertEqual(outcome["reason"], "QUEUE_AUTH_403")


def collector_module():
    """worker 가 import 한 수집기 모듈 — patch 대상이 worker 쪽 이름이 되도록 돌려준다."""
    return hw.collector


if __name__ == "__main__":
    unittest.main(verbosity=2)
