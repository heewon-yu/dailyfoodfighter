import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import daily_locations_update as daily
import hotel_locations_publish as publisher
import hotel_locations_common as common


def observation(day, points=30111):
    return {"meta":{"collectedAt": f"{day}T06:00:00+09:00", "pages": [1]*8,
                    "observedScope": "브랜드 디렉터리 8페이지 자동 순회로 영업 중 1곳 전수 관측"},
            "records":[{"code":"HOTEL","observedAt":day,"points":points,"cashAmount":100}]}


class ReplayTests(unittest.TestCase):
    def check_flow(self, remote, saved, no_push=False, change=None, rejection=None):
        with tempfile.TemporaryDirectory() as td:
            rt=Path(td)
            def write(path, payload):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(json.dumps(payload))
            write(rt / "snapshots/2026-12-05.json", saved)
            calls=[]
            def run(cmd, *, cwd, **opts):
                calls.append(cmd)
                out=""
                if cmd[:2] == ["git","clone"]:
                    repo=Path(cmd[-1])
                    write(repo/"hotel/scripts/data/hotels_luxury.json",
                          {"hotels":[{"code":"HOTEL", "status":"open"}]})
                    write(repo/"hotel/scripts/data/observed_locations.json", remote)
                    summary=repo/"scripts/hotel_static_summary.py"
                    summary.parent.mkdir(parents=True, exist_ok=True)
                    summary.write_text("# fixture summary generator\n", encoding="utf-8")
                if cmd[:3] == ["git","branch","--show-current"]: out="main\n"
                if cmd[:3] == ["git","status","--porcelain"] and change and any(c[0]=="fixture-python" for c in calls):
                    out=" M "+change+"\n"
                if cmd[:2] == ["git","rev-parse"]: out="test-commit\n"
                return subprocess.CompletedProcess(cmd,0,out,"")
            with patch.object(publisher,"run",side_effect=run), patch.object(common,"run",side_effect=run), \
                 patch.object(publisher,"validate_app_data"), \
                 patch("urllib.request.urlopen",side_effect=AssertionError("public traffic")) as public:
                if rejection:
                    with self.assertRaisesRegex(daily.UpdateError,rejection):
                        daily.publish_saved_snapshot(rt,"2026-12-05","fixture-python",no_push)
                    result=None
                else:
                    result=daily.publish_saved_snapshot(rt,"2026-12-05","fixture-python",no_push)
            self.assertFalse(any("collect_locations.py" in " ".join(c) or "--launch" in c for c in calls))
            return result, calls, public.call_count

    def test_retry_only_builds_validates_and_pushes_allowed_artifacts(self):
        result, calls, public=self.check_flow(observation("2026-12-04"),observation("2026-12-05"),
                                              change="hotel/data/hotels.json")
        self.assertEqual(result["result"],"REPLAY_PUSHED")
        self.assertEqual(result["deploymentStatus"], daily.DEPLOYMENT_PENDING)
        self.assertIn(["git","push","origin","HEAD:main"],calls)
        self.assertIn(["git","sparse-checkout","set","hotel","scripts"],calls)
        self.assertTrue(any("scripts/hotel_static_summary.py" in " ".join(c) for c in calls),
                        "publish regenerates hotel/index.html fallback with the same snapshot")
        self.assertEqual(public,0)

    def test_no_push_no_public_check(self):
        result,calls,public=self.check_flow(observation("2026-12-04"),observation("2026-12-05"),
                                            no_push=True,change="hotel/data/hotels.json")
        self.assertEqual(result["result"],"REPLAY_VALIDATED_NO_PUSH")
        self.assertEqual(public,0)
        self.assertFalse(any(c[:2]==["git","push"] for c in calls))

    def test_same_observation_is_noop_and_reports_public_status(self):
        now=observation("2026-12-05")
        result,calls,public=self.check_flow(now,now)
        self.assertEqual(result["result"],"REPLAY_ALREADY_ON_MAIN")
        self.assertFalse(any(c[:2]==["git","push"] for c in calls))
        self.assertEqual(public,0)

    def test_rejects_newer_remote_and_timestamp_collisions(self):
        for remote,reason in [(observation("2026-12-06"),"더 최신"),
                              (observation("2026-12-05",99999),"내용이 달라")]:
            _,calls,public=self.check_flow(remote,observation("2026-12-05"),rejection=reason)
            self.assertFalse(any(c[0]=="fixture-python" for c in calls))
            self.assertEqual(public,0)

    def test_rejects_unrelated_changes_and_partial_collection(self):
        remote=observation("2026-12-04")
        saved=observation("2026-12-05")
        _,calls,_=self.check_flow(remote,saved,change="README.md",rejection="예상 밖")
        self.assertFalse(any(c[:2]==["git","push"] for c in calls))
        saved["meta"]["pages"]=[1]
        _,calls,_=self.check_flow(remote,saved,rejection="부분 수집")
        self.assertFalse(any(c[0]=="fixture-python" for c in calls))


class BoundedRetryTests(unittest.TestCase):
    def test_pending_retry_waits_then_stops_after_repeat_failures(self):
        with tempfile.TemporaryDirectory() as t, patch.object(
                publisher, "publish_saved_snapshot", side_effect=daily.UpdateError("git unavailable")) as push:
            rt=Path(t)
            start=datetime.now(timezone.utc)
            daily.publish_receipt(rt,"2026-12-05","PENDING",createdAt=start.isoformat())
            self.assertEqual(daily.retry_saved_receipt(rt,"python",start)["result"],
                             "WAITING_FOR_RETRY_WINDOW")
            for i in range(1,daily.RETRY_LIMIT+1):
                clock=start+i*daily.RETRY_INTERVAL
                self.assertEqual(daily.retry_saved_receipt(rt,"python",clock)["attempts"],i)
            self.assertEqual(daily.retry_saved_receipt(rt,"python",clock+daily.RETRY_INTERVAL)["result"],
                             "PUBLISH_RETRY_EXHAUSTED")
            self.assertEqual(push.call_count,daily.RETRY_LIMIT)

    def test_does_not_repush_after_verified_git_main(self):
        with tempfile.TemporaryDirectory() as t, patch.object(
                publisher, "publish_saved_snapshot", return_value={"result":"REPLAY_ALREADY_ON_MAIN","commit":"git"}) as push:
            rt=Path(t)
            start=datetime.now(timezone.utc)
            daily.publish_receipt(rt,"2026-12-05","PENDING",createdAt=start.isoformat())
            clock=start+daily.RETRY_INTERVAL
            self.assertEqual(daily.retry_saved_receipt(rt,"python",clock)["result"],
                             "REPLAY_ALREADY_ON_MAIN")
            self.assertEqual(daily.retry_saved_receipt(rt,"python",clock)["result"],
                             daily.DEPLOYMENT_PENDING)
            push.assert_called_once()

    def test_expired_receipt_never_retries(self):
        with tempfile.TemporaryDirectory() as t, patch.object(publisher, "publish_saved_snapshot") as push:
            rt=Path(t)
            start=datetime.now(timezone.utc)
            daily.publish_receipt(rt,"2026-12-05","PENDING",createdAt=start.isoformat())
            self.assertEqual(daily.retry_saved_receipt(rt,"python",start+daily.RETRY_TTL+timedelta(seconds=1))["result"],
                             "PUBLISH_RETRY_EXHAUSTED")
            push.assert_not_called()


class DailyIsolationTests(unittest.TestCase):
    def test_failed_initial_publish_keeps_saved_observation_and_checkout_clean(self):
        with tempfile.TemporaryDirectory() as t:
            rt=Path(t)
            saved=observation("2026-12-05")
            calls=[]
            def run(cmd, **kw):
                calls.append(cmd)
                self.assertIn("collect_locations.py", " ".join(cmd))
                if "--out" in cmd:
                    Path(cmd[cmd.index("--out")+1]).write_text(json.dumps(saved))
                return subprocess.CompletedProcess(cmd, 0, "", "")
            with patch("sys.argv", ["cli", "--runtime-dir", str(rt), "--python", "fixture"]), \
                 patch.object(daily, "pull_latest_main", return_value={}), \
                 patch.object(daily, "expected_open_codes", return_value={"HOTEL"}), \
                 patch.object(daily, "master_codes", return_value={"HOTEL"}), \
                 patch.object(daily, "run", side_effect=run), \
                 patch.object(daily, "publish_saved_snapshot", side_effect=daily.UpdateError("push failed")) as publish:
                self.assertEqual(daily.main(),3)
                publish.assert_called_once_with(rt.resolve(),"2026-12-05","fixture",False)
            self.assertEqual(len(calls),2)
            self.assertTrue((rt/"snapshots/2026-12-05.json").is_file())
            self.assertEqual(daily.load_json(rt/"pending-publish.json")["state"],"PENDING")


class ModuleContractTests(unittest.TestCase):
    def test_entry_exports_publish_and_validation_and_keeps_status_encoding(self):
        self.assertIs(daily.publish_saved_snapshot, publisher.publish_saved_snapshot)
        self.assertIs(daily.retry_saved_receipt, publisher.retry_saved_receipt)
        self.assertIs(daily.validate_observation, common.validate_observation)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "status.json"
            daily.write_status(path, {"result": "PUSHED", "text": "한글"})
            self.assertEqual(path.read_text(), '{\n  "result": "PUSHED",\n  "text": "한글"\n}\n')
