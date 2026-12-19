#!/usr/bin/env python3
"""Offline regressions for the MileMap publication checker."""
import json
import tempfile
import unittest
from pathlib import Path
from urllib.error import HTTPError

from check_milemap_publication import all_directions, check_local, manifest, Mismatch, route_matches, routes, verify_live

SNAP = "ab12ab12ab12ab12"
MONTH = "2026-12"
SLUGS = {"icn-hkg"}
LEGS = {"ICN-HKG", "HKG-ICN"}


class Publication(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)
        self.base = self.root / "air/data/preview"
        self.rel = f"snapshots/{SNAP}/china/{MONTH}.json"
        self.path = self.base / self.rel
        self.path.parent.mkdir(parents=True)
        (self.base.parent / "award-chart.json").write_text(json.dumps({"routes": [
            {"o": "ICN", "d": "HKG"}, {"o": "ICN", "d": "CNX"}, {"o": "ICN", "d": "MEL"},
        ]}))
        self.index = {"mode": "production", "schema_version": 3, "snapshot": SNAP,
                      "generated_at": "2026-12-08T15:30:00Z", "total": 2,
                      "collection": {"routes": sorted(LEGS), "months": [MONTH]},
                      "files": [{"region": "china", "month": MONTH, "path": self.rel, "total": 2}]}
        self.bucket = {"mode": "production", "region": "china", "month": MONTH, "total": 2, "items": [
            {"origin": "ICN", "destination": "HKG", "departure_date": "2026-12-10",
             "cabin": "business", "status": "unavailable"},
            {"origin": "HKG", "destination": "ICN", "departure_date": "2026-12-10",
             "cabin": "first", "status": "unknown"},
        ]}
        self.write()

    def write(self):
        (self.base / "index.json").write_text(json.dumps(self.index))
        self.path.write_text(json.dumps(self.bucket))

    def test_local_snapshot_and_exclusions(self):
        self.assertEqual(routes(self.root, expected=1), SLUGS)
        x, _, digests, by_leg, counts = check_local(self.root, SLUGS)
        self.assertEqual(x["snapshot"], SNAP)
        self.assertEqual(set(by_leg), LEGS)
        self.assertEqual(set(digests), {self.rel})
        self.assertEqual(counts, {"business": 1, "first": 1})

    def test_rejects_stale_and_injection_paths(self):
        for invalid in ("../outside.json", "snapshots/fefefefefefefefe/china/2026-12.json"):
            self.index["files"][0]["path"] = invalid
            with self.assertRaisesRegex(Mismatch, "file path"):
                manifest(json.dumps(self.index), LEGS)

    def test_missing_bucket(self):
        self.path.unlink()
        with self.assertRaisesRegex(Mismatch, "Missing or unsafe"):
            check_local(self.root, SLUGS)

    def test_duplicate_row(self):
        self.bucket["items"][1] = self.bucket["items"][0].copy()
        self.write()
        with self.assertRaisesRegex(Mismatch, "Duplicate seat row"):
            check_local(self.root, SLUGS)

    def test_missing_month(self):
        self.index["collection"]["months"].append("2027-01")
        with self.assertRaisesRegex(Mismatch, "region/month"):
            manifest(json.dumps(self.index), LEGS)

    def test_marker_and_hub_link(self):
        self.assertEqual(all_directions(SLUGS), {"icn-hkg", "hkg-icn"})
        raw = f'<meta content="{SNAP}" name="milemap-snapshot"><a href="/air/route/icn-hkg/"></a><a href="/air/route/hkg-icn/"></a>'.encode()
        self.assertTrue(route_matches(raw, SNAP, all_directions(SLUGS)))
        self.assertFalse(route_matches(raw, SNAP, SLUGS | {"icn-cnx"}))
        self.assertFalse(route_matches(raw + raw, SNAP, all_directions(SLUGS)))

    def test_revalidation_only_on_mismatch(self):
        calls = []
        def fetch(path, refresh=False):
            calls.append(refresh)
            return (b"correct" if refresh else b"stale"), "HIT"
        self.assertEqual(verify_live("/air/", lambda b: b == b"correct", fetch)["state"],
                         "revalidation_difference")
        self.assertEqual(calls, [False, True])
        calls.clear()
        self.assertEqual(verify_live("/air/", lambda b: b == b"stale", fetch)["state"], "matches")
        self.assertEqual(calls, [False])


    def test_404_and_rate_limit(self):
        for code in (404, 429):
            calls = []
            def fetch(path, refresh=False):
                calls.append(refresh)
                if refresh:
                    return b"correct", "DYNAMIC"
                raise HTTPError(path, code, "HTTP error", {}, None)
            if code == 404:
                result = verify_live("/air/", lambda b: b == b"correct", fetch)
                self.assertEqual(result["state"], "revalidation_difference")
                self.assertEqual((result["http_status"], result["revalidation_http_status"]), (404, 200))
            else:
                with self.assertRaises(HTTPError):
                    verify_live("/air/", lambda b: True, fetch)
                self.assertEqual(calls, [False])


if __name__ == "__main__":
    unittest.main()
