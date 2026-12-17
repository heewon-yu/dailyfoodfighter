import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import hilton_queue_worker as hw


class HiltonCdpRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.state = Path(self.temp.name) / "cdp-recovery.json"
        self.state_patch = mock.patch.object(hw, "CDP_RECOVERY_FILE", self.state)
        self.state_patch.start()
        self.addCleanup(self.state_patch.stop)

    def test_only_actual_playwright_cdp_timeout_is_recoverable(self):
        self.assertTrue(hw.cdp_connect_failure(
            "COLLECT_TimeoutError",
            "BrowserType.connect_over_cdp: Timeout 30000ms exceeded"))
        self.assertFalse(hw.cdp_connect_failure("COLLECT_TimeoutError", "selector timeout"))
        self.assertFalse(hw.cdp_connect_failure("HTTP_503", "CDP unavailable"))

    def test_hotel_profile_only_is_terminated(self):
        run = mock.Mock(return_value=SimpleNamespace(returncode=0))
        with mock.patch.object(hw.sys, "platform", "darwin"), \
                mock.patch.object(hw, "chrome_profile", return_value="/tmp/hilton-only"), \
                mock.patch.object(hw, "cdp_ready", return_value=False), \
                mock.patch.object(hw, "ensure_chrome", return_value=True), \
                mock.patch.object(hw.subprocess, "run", run):
            result = hw.restart_hotel_chrome("http://127.0.0.1:9224", log=lambda *_: None)
        self.assertEqual(result["status"], "BROWSER_RESTARTED")
        argv = run.call_args.args[0]
        self.assertEqual(argv[:4], ["pkill", "-TERM", "-f", "--user-data-dir=/tmp/hilton-only"])
        self.assertNotIn("9223", " ".join(argv))

    def test_recovery_limit_is_persistent(self):
        self.state.write_text('{"attempts": 3, "status": "RECOVERING"}', encoding="utf-8")
        with mock.patch.object(hw.subprocess, "run") as run:
            result = hw.restart_hotel_chrome("http://127.0.0.1:9224", log=lambda *_: None)
        self.assertEqual(result["status"], "MANUAL_REQUIRED")
        run.assert_not_called()

    def test_failed_queue_report_prevents_browser_restart(self):
        item = {"id": 9, "hotelCode": "SELCICI", "month": "2027-01", "adults": 2}
        args = SimpleNamespace(attach="http://127.0.0.1:9224", api_base="x",
                               dry_run=False, timeout_ms=1000)
        failed = {"status": "failed", "reason": "COLLECT_TimeoutError",
                  "detail": "BrowserType.connect_over_cdp: Timeout 30000ms exceeded"}
        with mock.patch.object(hw, "ensure_chrome", return_value=True), \
                mock.patch.object(hw.collector, "collect_and_ingest", return_value=failed), \
                mock.patch.object(hw, "report", return_value=(503, {})), \
                mock.patch.object(hw, "restart_hotel_chrome") as restart:
            result = hw.handle_item(item, None, "tok", args)
        self.assertEqual(result["reason"], "QUEUE_REPORT_503")
        restart.assert_not_called()


class HiltonQueueCostTests(unittest.TestCase):
    def test_idle_heartbeats_are_bounded_without_slower_claims(self):
        empty = (200, {"item": None, "counts": {"pending": 0}})
        with mock.patch.object(hw, "_last_idle_heartbeat", None), \
             mock.patch.object(hw, "claim", return_value=empty) as claim, \
             mock.patch.object(hw, "post_status", return_value=200) as status, \
             mock.patch.object(hw.time, "monotonic", side_effect=[0, 60, 120, 180, 240, 300]):
            for _ in range(6):
                self.assertEqual(hw.run_round("test", None)["status"], "idle")
            self.assertEqual(claim.call_count, 6)
            self.assertEqual(status.call_count, 2)

    def test_quota_pause_survives_restart_and_generic_error_backs_off(self):
        from datetime import datetime, timedelta, timezone
        reset = (datetime.now(timezone.utc) + timedelta(minutes=90)).isoformat()
        with tempfile.TemporaryDirectory() as tmp, \
             mock.patch.object(hw, "_last_idle_heartbeat", 0), \
             mock.patch.object(hw, "D1_PAUSE_FILE", Path(tmp) / "pause.json"), \
             mock.patch.object(hw, "claim", side_effect=[
                 (503, {"error": "d1_daily_quota", "retry_at": reset}), (500, {"error": "other"})
             ]), mock.patch.object(hw, "post_status") as heartbeat:
            self.assertEqual(hw.run_round("test", None)["status"], "quota_wait")
            self.assertGreater(hw.d1_pause_remaining(), 5300)
            self.assertEqual(hw.run_round("test", None)["status"], "queue_retry")
            heartbeat.assert_not_called()
        self.assertEqual([hw.retry_delay(n) for n in range(1, 6)], [60, 120, 240, 300, 300])

    def test_queue_claim_does_not_retry_inside_http_helper(self):
        with mock.patch.object(hw.collector, "http_json", return_value=(500, {})) as fetch:
            hw.claim("test")
            self.assertEqual(fetch.call_args.kwargs["retries"], 0)


if __name__ == "__main__":
    unittest.main()
