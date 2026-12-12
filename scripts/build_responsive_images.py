#!/usr/bin/env python3
"""블로그 글 대표 이미지의 WebP 축소본을 만들고 목록(_data/responsive_images.yml)을 갱신한다.

배경 (2026-12-12): 글 첫 화면의 대표 이미지(가장 큰 콘텐츠, LCP)가 1200px JPEG 120~420KB라
휴대폰에서도 원본을 통째로 받는다. 같은 그림을 WebP 800px·1200px로 만들어 두면
_plugins/responsive_post_images.rb 가 빌드할 때 <picture>로 감싸 화면 폭에 맞는 파일을 고르게 한다.
원본 JPEG와 og:image는 그대로 두므로, 축소본이 없는 새 이미지는 지금처럼 JPEG로 나간다.

사용:
  python3 scripts/build_responsive_images.py          # 빠진 축소본만 만들고 목록 갱신
  python3 scripts/build_responsive_images.py --check  # 글에 쓰인 이미지 중 축소본이 없는 것을 보고(종료 코드 1)

새 글 이미지를 올린 뒤 이 스크립트를 한 번 돌려 커밋하면 그 글도 WebP로 나간다. (Pillow 필요)
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POSTS = ROOT / "_posts"
SOURCE_DIR = ROOT / "assets" / "images"
OUT_DIR = SOURCE_DIR / "responsive"
MANIFEST = ROOT / "_data" / "responsive_images.yml"

WIDTHS = (800, 1200)
WEBP_QUALITY = 78
IMG_SRC = re.compile(r'<img\b[^>]*\bsrc="/assets/images/([a-z0-9-]+)\.jpg"')


def used_images() -> list[str]:
    """글 본문 <img>에 쓰인 /assets/images/*.jpg 이름 (og:image 전용 이미지는 제외)."""
    names: set[str] = set()
    for post in POSTS.glob("*.md"):
        names.update(IMG_SRC.findall(post.read_text(encoding="utf-8")))
    return sorted(n for n in names if (SOURCE_DIR / f"{n}.jpg").exists())


def variant_path(name: str, width: int) -> Path:
    return OUT_DIR / f"{name}-{width}.webp"


def target_widths(source_width: int) -> list[int]:
    """원본보다 큰 축소본은 만들지 않는다. 원본이 가장 작은 폭보다 작으면 원본 폭 하나만."""
    widths = [w for w in WIDTHS if w <= source_width]
    return widths or [source_width]


def build_one(name: str) -> list[int]:
    from PIL import Image  # 지연 import: --check 는 Pillow 없이 돈다

    src = SOURCE_DIR / f"{name}.jpg"
    with Image.open(src) as im:
        im = im.convert("RGB")
        widths = target_widths(im.width)
        for width in widths:
            out = variant_path(name, width)
            if out.exists() and out.stat().st_mtime >= src.stat().st_mtime:
                continue
            height = round(im.height * width / im.width)
            resized = im if width == im.width else im.resize((width, height), Image.LANCZOS)
            out.parent.mkdir(parents=True, exist_ok=True)
            resized.save(out, "WEBP", quality=WEBP_QUALITY, method=6)
    return widths


def existing_widths(name: str) -> list[int]:
    found = []
    for path in OUT_DIR.glob(f"{name}-*.webp"):
        suffix = path.stem[len(name) + 1:]
        if suffix.isdigit():
            found.append(int(suffix))
    return sorted(found)


def render_manifest(entries: dict[str, list[int]]) -> str:
    lines = [
        "# scripts/build_responsive_images.py 가 만드는 파일입니다. 직접 고치지 마세요.",
        "# 이미지 이름: WebP 축소본 폭 목록 (/assets/images/responsive/<이름>-<폭>.webp)",
    ]
    lines += [f"{name}: [{', '.join(str(w) for w in widths)}]" for name, widths in sorted(entries.items())]
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="파일을 만들지 않고 빠진 축소본만 보고")
    args = ap.parse_args()

    names = used_images()
    if args.check:
        missing = [n for n in names if not existing_widths(n)]
        stale = MANIFEST.read_text(encoding="utf-8") if MANIFEST.exists() else ""
        expected = render_manifest({n: existing_widths(n) for n in names if existing_widths(n)})
        for n in missing:
            print(f"축소본 없음: /assets/images/{n}.jpg")
        if stale != expected:
            print("_data/responsive_images.yml 이 실제 축소본과 다릅니다")
        return 1 if missing or stale != expected else 0

    entries = {name: build_one(name) for name in names}
    MANIFEST.write_text(render_manifest(entries), encoding="utf-8")
    print(f"이미지 {len(entries)}개, 목록 {MANIFEST.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
