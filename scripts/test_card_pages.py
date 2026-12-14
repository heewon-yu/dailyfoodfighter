"""이달의 카드지도 주제 페이지 회귀 테스트 (2026-12-14 전수 감사에서 나온 오류).

실행: python scripts/test_card_pages.py  (Windows는 PYTHONUTF8=1 권장)
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from card_topics import TOPICS  # noqa: E402

failures: list[str] = []


def check(ok: bool, label: str) -> None:
    print(("PASS  " if ok else "FAIL  ") + label)
    if not ok:
        failures.append(label)


def read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


# 1) 허브(card/index.html)를 고치고 재생성을 빠뜨리면 주제 페이지가 다른 카드를 보여 준다.
proc = subprocess.run([sys.executable, "scripts/build_card_pages.py", "--check"], cwd=ROOT,
                      capture_output=True, text=True, encoding="utf-8")
check(proc.returncode == 0, "주제 페이지·card-data.json이 허브 원본과 일치 (build_card_pages --check)")

for slug in TOPICS:
    page = read(f"card/{slug}/index.html")
    # 2) 재생성으로 사이트 공통 head 삽입물이 사라지지 않는다.
    check("/assets/analytics.js" in page and "everyday-zip-relief-192.png" in page,
          f"{slug}: 파비콘·애널리틱스 유지")
    # 3) 손으로 관리하는 국제브랜드 페이지도 모든 주제 페이지에서 연결된다.
    check('href="/card/network-benefits/"' in page, f"{slug}: 국제브랜드 등급 혜택 링크")
    # 4) 제목·설명의 'N장'이 표의 카드 수와 같다.
    items = re.findall(r'"numberOfItems":(\d+)', page)
    head = (re.search(r"<title>(.*?)</title>", page).group(1)
            + re.search(r'name="description" content="([^"]*)"', page).group(1))
    claims = set(re.findall(r"(\d+)장", head))
    if items and claims:
        check(claims == {items[0]}, f"{slug}: 제목·설명 카드 수 {sorted(claims)} = 표 {items[0]}장")

# 5) 이름이 바뀐 스타일시트를 301 경유로 불러오지 않는다.
for rel in ["card/picking/index.html", "scripts/build_picking.py"]:
    check("milemap-app.css" not in read(rel), f"{rel}: 옛 milemap-app.css 경로 없음")

# 6) 기본 적립은 무실적이고 특정 혜택만 실적이 필요한 호텔 카드는 무실적 페이지에 남고 조건을 함께 적는다.
nospend = read("card/no-spending/index.html")
for name, cond in [("힐튼 아너스 아멕스 프리미엄", "공항라운지만 50만원 이상"),
                   ("메리어트 본보이™ 더 베스트 신한카드", "특별 적립은 국내 30만원 이상"),
                   ("메리어트 본보이 더 프레스티지™ 삼성카드", "추가 적립 100만원")]:
    check(name in nospend and cond in nospend, f"무실적 페이지: {name} + '{cond}'")

print()
if failures:
    print(f"{len(failures)} FAILED")
    raise SystemExit(1)
print("ALL CARD PAGE TESTS PASSED")
