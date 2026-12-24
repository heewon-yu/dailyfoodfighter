import json
import tempfile
import sqlite3
import unittest
from pathlib import Path
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch
import hotel_calendar_backup as backup
import hilton_queue_worker as worker

def sample(now, *, days=None):
    month = (now + timedelta(days=35)).strftime("%Y-%m")
    return {"hotelCode":"HAMSHCI", "month":month,"adults":2,"observedAt":now.isoformat(),
            "meta":{"cashVerified":True}, "days":days or [{"date":month+"-15","points":75000,
            "rewardType":"standard","cashKrw":450000,"currency":"KRW","taxIncluded":True}]}

class BackupTests(unittest.TestCase):
    def test_scope_timestamp_and_cash(self):
        now = datetime.now(backup.KST)
        raw = sample(now)
        clean = backup.normalize(raw, known={"HAMSHCI"}, now=now)
        self.assertEqual(clean["observedAt"], raw["observedAt"])
        self.assertEqual(clean["days"][0]["valuePerPoint"], 6)
        raw["days"][0]["cashKrw"] = 500
        self.assertIsNone(backup.normalize(raw, now=now)["days"][0]["cashKrw"])
        raw["days"][0]["currency"]="EUR"; raw["days"][0]["cashKrw"]=450000
        self.assertIsNone(backup.normalize(raw, now=now)["days"][0]["cashKrw"])
        raw["days"].append(raw["days"][0])
        self.assertIsNone(backup.normalize(raw, now=now))

    def test_no_overwrite_newer_or_invalid_and_expired_days(self):
        now = datetime.now(backup.KST)
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); runs=root/"runs"; runs.mkdir(); dest=root/"backup.json"
            newest=sample(now); stale=sample(now-timedelta(hours=3))
            stale["month"]=newest["month"]; stale["days"][0]["date"]=newest["days"][0]["date"]
            stale["days"][0]["points"]=100000
            (runs/"new.json").write_text(json.dumps(newest))
            (runs/"old.json").write_text(json.dumps(stale))
            (runs/"bad.json").write_text("{")
            self.assertEqual(backup.update_backup(runs,dest,{"HAMSHCI"},now=now),1)
            saved=json.loads(dest.read_text())
            entry=next(iter(saved["calendars"].values()))
            self.assertEqual(entry["days"][0]["points"],75000)
            self.assertEqual(backup.update_backup(root/"missing",dest,{"HAMSHCI"},now=now),1)
            self.assertEqual(json.loads(dest.read_text()),saved)

    def test_quota_replay_same_receipt_no_browser(self):
        now = datetime.now(backup.KST)
        raw = sample(now-timedelta(hours=2))
        item={"id":12,"hotelCode":"HAMSHCI","month":raw["month"],"adults":2}
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); (root/"runs").mkdir()
            path=root/"runs"/f'queue-12-HAMSHCI-{raw["month"]}-2.json'
            path.write_text(json.dumps(raw))
            args=Mock(dry_run=False, api_base="offline://fixture")
            with patch.object(worker,"RUNTIME",root), patch.object(worker,"D1_PAUSE_FILE",root/"pause"), \
                 patch.object(worker,"ensure_chrome") as chrome, patch.object(worker.collector,"collect_and_ingest") as collect, \
                 patch.object(worker,"report",return_value=(200,{})) as report, \
                 patch.object(worker,"clear_cdp_recovery"), \
                 patch.object(worker.collector,"post_ingest",side_effect=[(500,{"error":"ingest_failed","detail":"D1_DAILY_READ_LIMIT"}),(200,{"ok":True})]) as ingest:
                result=worker.handle_item(item,{"fresh":False},"test",args)
                self.assertEqual(result["status"],"quota_wait")
                self.assertTrue((root/"pause").is_file())
                report.assert_not_called()
                result=worker.handle_item(item,{"fresh":False},"test",args)
                self.assertEqual(result["status"],"ok")
                self.assertEqual(ingest.call_count,2)
                for call in ingest.call_args_list:
                    self.assertEqual(call.kwargs["observed_at"],raw["observedAt"])
                chrome.assert_not_called(); collect.assert_not_called()
                self.assertEqual(report.call_args.args[2],"done")

    def test_ingest_sql_keeps_newest_and_equal_is_noop(self):
        root=Path(__file__).resolve().parents[2]
        db=sqlite3.connect(":memory:")
        schema=(root/"functions/_lib/hotel-calendar.js").read_text()
        db.execute("CREATE TABLE IF NOT EXISTS hotel_calendar_observations"+schema.split("CREATE TABLE IF NOT EXISTS hotel_calendar_observations",1)[1].split("`",1)[0])
        js=(root/"functions/api/hotel/ingest.js").read_text()
        sql=js.split("`INSERT INTO hotel_calendar_observations",1)[1].split("`",1)[0]
        sql="INSERT INTO hotel_calendar_observations"+sql
        def put(points, at):
            return db.execute(sql,("HAMSHCI","2027-01-15","2027-01",2,points,"standard",500000,0,6.5,1,"HILTON_CDP",at,at)).rowcount
        new="2026-12-24T03:00:00.000Z"; old="2026-12-23T03:00:00.000Z"
        self.assertEqual(put(75000,new),1)
        self.assertEqual(put(99000,old),0)
        self.assertEqual(put(99000,new),0)
        self.assertEqual(db.execute("SELECT points,observed_at FROM hotel_calendar_observations").fetchone(),(75000,new))
