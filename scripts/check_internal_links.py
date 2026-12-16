#!/usr/bin/env python3
"""내부 링크 전수 점검 — 빌드 결과(_site)의 HTML에서 사이트 안을 가리키는 링크가 실제 파일로 이어지는지 본다.

사용법:
    jekyll build
    python3 scripts/check_internal_links.py _site

검사 규칙
  - href/src/srcset/action/poster 중 사이트 내부 경로(/… 또는 사이트 주소)만 검사한다.
  - Cloudflare Pages가 /x.html → /x 로 308 이동시키므로 `/x`, `/x/`, `/x.html` 중 하나가 있으면 통과.
  - 외부 주소(https://다른도메인)·mailto·tel·javascript·data·해시(#)는 건너뛴다.
2026-12-16 영양 블로그 정리 때 옛 글 주소로 걸린 링크를 잡으려고 추가했다.
"""

from __future__ import annotations

import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ORIGIN = "https://dailyfoodfighter.com"


class Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.refs: list[tuple[str, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {key: (value or "") for key, value in attrs}
        for key in ("href", "src", "action", "poster", "srcset", "imagesrcset"):
            value = values.get(key)
            if not value:
                continue
            if key in ("srcset", "imagesrcset"):
                for part in value.split(","):
                    url = part.strip().split(" ")[0]
                    if url:
                        self.refs.append((tag, url))
            else:
                self.refs.append((tag, value))


def exists(site: Path, url: str) -> bool | None:
    """True=있음, False=없음, None=검사 대상 아님."""
    if url.startswith(("#", "mailto:", "tel:", "javascript:", "data:")):
        return None
    if url.startswith(ORIGIN):
        url = url[len(ORIGIN):] or "/"
    if url.startswith("//") or re.match(r"^[a-z][a-z0-9+.-]*:", url):
        return None
    path = unquote(urlsplit(url).path)
    if not path.startswith("/"):
        return None
    rel = path.lstrip("/")
    candidates = [site / rel / "index.html", site / rel, site / (rel + ".html")]
    if rel == "":
        candidates = [site / "index.html"]
    return any(candidate.is_file() for candidate in candidates)


def main(argv: list[str]) -> int:
    site = Path(argv[1] if len(argv) > 1 else "_site")
    broken: list[tuple[str, str, str]] = []
    pages = 0
    for path in sorted(site.rglob("*.html")):
        rel = path.relative_to(site).as_posix()
        if rel.startswith(("assets/", "apps/")):
            continue
        pages += 1
        parser = Links()
        parser.feed(path.read_text(encoding="utf-8", errors="replace"))
        for tag, url in parser.refs:
            if exists(site, url) is False:
                broken.append((rel, tag, url))

    print(f"검사한 HTML {pages}개 / 깨진 내부 링크 {len(broken)}건")
    for rel, tag, url in broken:
        print(f"  {rel}  <{tag}>  {url}")
    return 1 if broken else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
