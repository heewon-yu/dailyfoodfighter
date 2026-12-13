"""마일지도 메인 초기 HTML 요약 생성기 계약 테스트 (2026-12-12).

검증하는 것
  1) 저장소의 실제 스냅숏으로 블록이 만들어지고, 같은 입력이면 두 번 돌려도 결과가 같다(멱등).
  2) 블록이 '대한항공 보너스좌석 조회'·'대한항공 마일리지좌석 조회'를 초기 HTML에 담는다.
  3) 비JS 방문자에게 '불러오는 중' 같은 빈 문구를 남기지 않는다.
  4) 노선 링크가 실제 생성된 /air/route/{slug}/ 디렉터리와 일치한다.
  5) 좌석 수를 만들어 내지 않는다 — 표 칸은 '일/표식 없음/미조회/자료 없음'만 쓴다.
"""
import re
import sys
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS))

import generate_air_home_summary as gen  # noqa: E402


class HomeSummaryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.block = gen.build_block()

    def test_block_is_deterministic(self):
        self.assertEqual(self.block, gen.build_block())

    def test_markers_wrap_block(self):
        self.assertTrue(self.block.startswith(gen.START))
        self.assertTrue(self.block.rstrip().endswith(gen.END))
        self.assertEqual(self.block.count(gen.START), 1)
        self.assertEqual(self.block.count(gen.END), 1)

    def test_big_keywords_present(self):
        self.assertIn("대한항공 보너스좌석 조회", self.block)
        self.assertIn("대한항공 국제선 직항의 마일리지 좌석 현황", self.block)

    def test_no_empty_loading_text(self):
        for banned in ("불러오는 중", "데이터 불러오는 중"):
            self.assertNotIn(banned, self.block)

    def test_route_links_exist(self):
        links = set(re.findall(r'href="/air/route/([a-z]{3}-[a-z]{3})/"', self.block))
        self.assertGreaterEqual(len(links), 20)
        for slug in links:
            self.assertTrue(
                (gen.AIR / "route" / slug / "index.html").is_file(),
                f"{slug} 노선 페이지가 없습니다",
            )

    def test_no_invented_seat_counts(self):
        # 표 칸은 날짜 수·상태만 쓴다. 'N석·잔여 N' 같은 좌석 수 표기가 없어야 한다.
        cells = re.findall(r"<td[^>]*>(.*?)</td>", self.block, re.S)
        self.assertTrue(cells)
        for cell in cells:
            self.assertIsNone(re.search(r"\d\s*석", cell), cell[:80])

    def test_home_page_has_markers_and_style(self):
        home = (gen.AIR / "index.html").read_text(encoding="utf-8")
        self.assertIn(gen.START, home)
        self.assertIn(gen.END, home)
        self.assertIn(gen.NOTE_START, home)
        self.assertIn(gen.NOTE_END, home)
        self.assertIn(".air-summary__table", home)
        self.assertEqual(home.count(gen.START), 1)
        self.assertEqual(home.count(gen.NOTE_START), 1)

    def test_data_note_carries_snapshot_time(self):
        note = gen.build_note()
        self.assertTrue(note.startswith(gen.NOTE_START))
        self.assertTrue(note.endswith(gen.NOTE_END))
        self.assertIn("KST", note)
        self.assertIn("수집 스냅숏", note)

    def test_apply_block_replaces_only_block(self):
        home = (
            '<html><body>before\n' + gen.START + 'old' + gen.END + '\n'
            '<p id="air-updated">' + gen.NOTE_START + 'old note' + gen.NOTE_END + '</p>\n'
            'after</body></html>'
        )
        out = gen.apply_block(self.block, home)
        self.assertIn("before", out)
        self.assertIn("after", out)
        self.assertNotIn("old", out)
        self.assertNotIn("old note", out)
        self.assertIn("대한항공 보너스좌석 조회", out)
        self.assertEqual(out.count(gen.NOTE_START), 1)


if __name__ == "__main__":
    unittest.main()
