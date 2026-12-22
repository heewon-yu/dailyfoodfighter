#!/usr/bin/env python3
"""SUIT 확장 글꼴을 글자 묶음으로 나눈다. 화면에 나온 글자가 든 묶음만 내려받게 하기 위해서다.

    pip install fonttools brotli
    bundle exec jekyll build && python3 scripts/build_suit_slices.py _site

글자 모양·굵기 축은 원본(suit-variable-v2.woff2)과 같다. 홈 글꼴(packed-hangul-v1)에 이미 있는 글자는 뺀다.
마일지도에 나오는 글자를 앞 묶음에, 나머지는 사이트에서 자주 쓰는 순서로 담는다.
site-typography.css 의 SLICES 구간을 함께 다시 쓴다."""
import collections
import hashlib
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SITE = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "_site")
FONTS = ROOT / "assets/fonts"
SOURCE = FONTS / "travel/suit-variable-v2.woff2"
OUT = FONTS / "suit-slices"
CSS = ROOT / "assets/css/site-typography.css"
SIZE = 120


def hangul(code):
    return 0x1100 <= code <= 0x11FF or 0x3130 <= code <= 0x318F or 0xAC00 <= code <= 0xD7A3


def count(paths):
    total = collections.Counter()
    for path in paths:
        total.update(set(path.read_text(encoding="utf-8", errors="ignore")))
    return total


home = set(TTFont(FONTS / "editorial-home/packed-hangul-v1.woff2").getBestCmap())
codes = [c for c in TTFont(SOURCE).getBestCmap() if hangul(c) and c not in home]
air = count([*(SITE / "air").rglob("*.html"), *(SITE / "air/assets").glob("*.js"), SITE / "air/data/airports.json"])
site = count(SITE.rglob("*.html"))
order = sorted(codes, key=lambda c: (-(air[chr(c)]), -site[chr(c)], c))

OUT.mkdir(exist_ok=True)
for old in OUT.glob("*.woff2"):
    old.unlink()
faces = []
for start in range(0, len(order), SIZE):
    group = sorted(order[start:start + SIZE])
    options = subset.Options(flavor="woff2", layout_features=["*"])
    font = subset.load_font(str(SOURCE), options)
    tool = subset.Subsetter(options)
    tool.populate(unicodes=group)
    tool.subset(font)
    temp = OUT / "slice.tmp"
    subset.save_font(font, str(temp), options)
    name = f"suit-{start // SIZE:02d}-{hashlib.sha256(temp.read_bytes()).hexdigest()[:8]}.woff2"
    temp.rename(OUT / name)
    ranges = ",".join(f"U+{c:X}" for c in group)
    faces.append(f'@font-face{{font-family:"Packed Hangul Extended";src:url("/assets/fonts/suit-slices/{name}") format("woff2");'
                 f'font-style:normal;font-weight:100 900;font-display:swap;unicode-range:{ranges}}}')
css = CSS.read_text(encoding="utf-8")
css, changed = re.subn(r"(/\* SLICES-START[^\n]*\n).*?(/\* SLICES-END \*/)", lambda m: m[1] + "\n".join(faces) + "\n" + m[2], css, flags=re.S)
assert changed == 1
CSS.write_text(css, encoding="utf-8")
print(len(order), "글자", len(faces), "묶음", sum(p.stat().st_size for p in OUT.glob("*.woff2")) // 1024, "KB")
