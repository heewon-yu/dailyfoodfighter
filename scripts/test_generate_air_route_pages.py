"""Offline route generator contract, including staged candidate vs Git HEAD."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


SOURCE = Path(__file__).resolve().parent
ACTIVE = "aaaaaaaaaaaaaaaa"
RETAINED = "bbbbbbbbbbbbbbbb"
DEC, JAN = "2026-12", "2027-01"


class RouteGeneratorTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.scripts = self.root / "scripts"
        self.scripts.mkdir()
        for name in ("generate_air_route_pages.py", "air_route_notes.py", "air_page_parts.py"):
            shutil.copyfile(SOURCE / name, self.scripts / name)
        self.preview = self.root / "air/data/preview"
        self.preview.mkdir(parents=True)
        self.route = self.root / "air/route"
        self.route.mkdir()
        self.hub = self.route / "index.html"
        self.hub.write_text(
            '<html><head>\n</head><body><!-- ROUTE-INDEX-START -->old<!-- ROUTE-INDEX-END --></body></html>\n',
            encoding="utf-8",
        )
        for name in ("airports.json", "award-chart.json", "peak-season.json"):
            shutil.copyfile(SOURCE.parent / "air/data" / name, self.preview.parent / name)
        chart = json.loads((self.preview.parent / "award-chart.json").read_text())
        regular = [r for r in chart["routes"] if not {"CNX", "MEL"} & {r["o"], r["d"]}]
        self.legs = sorted({(r["o"], r["d"]) for r in regular} | {(r["d"], r["o"]) for r in regular})
        self.assertEqual(len(self.legs), 108)
        self.candidate = [self.shard(ACTIVE, DEC, self.legs, when="2026-12-09T18:00:00Z"),
                          self.shard(ACTIVE, JAN, [("ICN", "LAX")], when="2026-12-09T18:30:00Z")]
        self.previous = [self.shard(RETAINED, DEC, self.legs, when="2026-12-06T18:00:00Z", status="available"),
                         self.shard(RETAINED, JAN, [("ICN", "HKG")], when="2026-12-06T18:00:00Z", status="available")]
        self.pointer(RETAINED, self.previous)
        # The historical selection bug only manifested if the retained pointer
        # also existed in HEAD and its directory was still present.
        for command in (
            ("init", "-q"),
            ("add", "air/data/preview/index.json"),
            ("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "previous index"),
        ):
            subprocess.run(("git", *command), cwd=self.root, check=True, capture_output=True)
        self.pointer(ACTIVE, self.candidate)

    def shard(self, id, month, legs, when, status="unavailable"):
        path = f"snapshots/{id}/china/{month}.json"
        target = self.preview / path
        target.parent.mkdir(parents=True, exist_ok=True)
        items = [
            dict(origin=o, destination=d, departure_date=f"{month}-01",
                 cabin="business", status=status, collected_at=when)
            for o, d in legs
        ]
        target.write_text(json.dumps(dict(region="china", month=month, total=len(items), items=items)))
        return dict(region="china", month=month, total=len(items), path=path)

    def pointer(self, id, files):
        index = dict(
            mode="production", snapshot=id, files=files, total=sum(f["total"] for f in files),
            generated_at="2026-12-14T10:00:00+00:00", last_success_at="2026-12-14T10:00:00+00:00",
            collection=dict(months=[DEC, JAN], routes=[f"{o}-{d}" for o, d in self.legs]),
        )
        (self.preview / "index.json").write_text(json.dumps(index))

    def generate(self, *args):
        return subprocess.run((sys.executable, "-B", str(self.scripts / "generate_air_route_pages.py"), *args),
                              cwd=self.root, text=True, capture_output=True)

    def test_candidate_beats_head_and_retained_snapshot(self):
        before = self.generate("--check")
        self.assertEqual(before.returncode, 1, before.stderr)
        self.assertIn("109/109 stale", before.stderr)
        self.assertEqual(len(list(self.route.glob("*/index.html"))), 0)
        generated = self.generate()
        self.assertEqual(generated.returncode, 0, generated.stderr)
        self.assertEqual(len(list(self.route.glob("*/index.html"))), 108)
        self.assertIn("108 pages (54 outbound + 54 return)", generated.stdout)
        self.assertFalse(any("cnx" in p.name or "mel" in p.name for p in self.route.iterdir()))
        px = (self.route / "icn-hkg/index.html").read_text()
        self.assertIn(f'<meta name="milemap-snapshot" content="{ACTIVE}">', self.hub.read_text())
        self.assertIn(f'<meta name="milemap-snapshot" content="{ACTIVE}">', px)
        self.assertNotIn(RETAINED, px)
        self.assertIn('"datePublished": "2026-12-01"', px)
        self.assertIn('"dateModified": "2026-12-10"', px)   # actual latest collection converted UTC → KST
        self.assertIn("12월 10일 03:30 KST", px)
        self.assertIn("좌석 없음", px)
        self.assertIn("확인 2026.12.10", px)
        self.assertRegex(px, r'2027년 1월.*자료 없음')
        # 반대 방향(귀국편) 페이지와 상호 링크
        self.assertIn('href="/air/route/hkg-icn/"', px)
        rx = (self.route / "hkg-icn/index.html").read_text()
        self.assertIn(f'<meta name="milemap-snapshot" content="{ACTIVE}">', rx)
        self.assertIn("<title>대한항공 홍콩→인천 귀국편 마일리지 좌석 |", rx)
        self.assertIn("<h1>대한항공 홍콩→인천 귀국편 마일리지 좌석 조회</h1>", rx)
        self.assertIn("<strong>홍콩→인천</strong> 귀국편 기준입니다", rx)
        self.assertIn('href="/air/route/icn-hkg/"', rx)
        self.assertIn("<th scope=\"col\">홍콩→인천<br>프레스티지</th>", rx)
        self.assertIn('"datePublished": "2026-12-20"', rx)
        self.assertIn('"dateModified": "2026-12-10"', rx)
        self.assertNotIn(RETAINED, rx)
        self.assertIn("좌석 없음", rx)
        self.assertIn("확인 2026.12.10", rx)
        self.assertRegex(rx, r'2027년 1월.*자료 없음')
        self.assertIn('"name": "홍콩→인천 귀국편 프레스티지 보너스 좌석은', rx)
        hub = self.hub.read_text()
        self.assertIn('href="/air/route/icn-hkg/"', hub)
        self.assertIn('href="/air/route/hkg-icn/"', hub)
        self.assertIn("출발편 — 인천·김포 출발 54개 노선", hub)
        self.assertIn("귀국편 — 인천·김포 도착 54개 노선", hub)
        self.assertEqual(self.generate("--check").returncode, 0)
        self.assertIn("0 files changed", self.generate().stdout)

    def test_manifest_explicit_older_shard_is_used(self):
        self.pointer(ACTIVE, [self.candidate[0], self.previous[1]])
        generated = self.generate()
        self.assertEqual(generated.returncode, 0, generated.stderr)
        px = (self.route / "icn-hkg/index.html").read_text()
        self.assertIn(f'<meta name="milemap-snapshot" content="{ACTIVE}">', px)
        self.assertIn("이 노선은 최신 수집 스냅샷에 포함되지 않아", px)
        self.assertIn(RETAINED, px)
        rx = (self.route / "hkg-icn/index.html").read_text()
        self.assertIn("이 노선은 최신 수집 스냅샷에 포함되지 않아", rx)
        self.assertIn(RETAINED, rx)
        self.assertRegex(self.hub.read_text(), r'href="/air/route/icn-hkg/"[^<]*>[^<]+</a>.*?1개월 · 1일</td>')

    def test_missing_referenced_json_fails_before_rendering(self):
        (self.preview / self.candidate[1]["path"]).unlink()
        generated = self.generate()
        self.assertNotEqual(generated.returncode, 0)
        self.assertIn("FileNotFoundError", generated.stderr)
        self.assertEqual(len(list(self.route.glob("*/index.html"))), 0)


if __name__ == "__main__":
    unittest.main()
