#!/usr/bin/env python3
"""_data/sitemap_lastmod.yml 생성 — 사이트맵 lastmod를 콘텐츠 기준 날짜로 유지한다.

배경 (2026-12-08 GSC 점검)
    예전 sitemap.xml 은 static_lastmod 상수 하나를 정적 페이지 184개에 모두 찍었다.
    상수를 한 번 올리면 184개 URL의 lastmod 가 같은 날짜로 바뀌어, 구글이 lastmod 신호를
    믿지 않게 된다(369건 중 184건이 12-05, 150건이 12-06에 몰려 바뀐 상태였다).
    그래서 글(_posts)은 front matter 의 last_modified_at 을 그대로 쓰고,
    나머지 HTML 은 "그 파일을 마지막으로 고친 커밋 시각"을 lastmod 로 쓴다.

사용법
    python3 scripts/sitemap_lastmod.py             # _data/sitemap_lastmod.yml 갱신
    python3 scripts/sitemap_lastmod.py --check     # 갱신이 필요한 URL 이 있으면 실패(CI)

한계
    _layouts·_includes 만 고쳐 모든 페이지의 표시가 바뀐 경우는 개별 파일 시각이 그대로다.
    그런 전면 변경을 했다면 이 스크립트를 실행한 뒤 커밋 메시지에 이유를 남긴다.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "_data" / "sitemap_lastmod.yml"
EXCLUDE_FILE = ROOT / "_data" / "sitemap_exclude.yml"

# 사이트맵에 들어가지 않는 디렉터리 (_config.yml exclude 및 내부 문서·소스와 같은 기준)
SKIP_DIRS = {
    ".git",
    "_site",
    "_includes",
    "_layouts",
    "_posts",
    "_templates",
    "assets",
    "apps",
    "docs",
    "node_modules",
    "tests",
    "tools",
    "scripts",
    "supabase",
    "functions",
    "scalping-king-android",
}
SKIP_FILES = {"404.html", "offline.html", "index.html.orig"}
VERIFICATION_FILE = re.compile(r"^(google|naver)[0-9a-f]{8,}\.html$")

HEADER = """\
# 자동 생성 파일입니다. 직접 고치지 말고 `python3 scripts/sitemap_lastmod.py` 를 실행하세요.
# 값 = 그 페이지 원본 파일을 마지막으로 수정한 커밋 시각(콘텐츠 기준 날짜).
# 글(_posts)은 front matter 의 last_modified_at 을 쓰므로 여기에 없다.
"""


def excluded_urls() -> set[str]:
    text = EXCLUDE_FILE.read_text(encoding="utf-8")
    return set(re.findall(r"^-\s*url:\s*(\S+)\s*$", text, re.M))


def url_for(rel: str) -> str:
    if rel == "index.html":
        return "/"
    if rel.endswith("/index.html"):
        return "/" + rel[: -len("index.html")]
    return "/" + rel[: -len(".html")]


def front_matter(path: Path) -> tuple[str | None, bool]:
    """(permalink, noindex) — front matter 가 없으면 (None, False)."""
    text = path.read_text(encoding="utf-8", errors="replace")[:4000]
    if not text.startswith("---"):
        return None, False
    block = text.split("---", 2)[1]
    permalink = re.search(r"^permalink:\s*(\S+)\s*$", block, re.M)
    noindex = re.search(r"^noindex:\s*true\s*$", block, re.M)
    return (permalink.group(1) if permalink else None), bool(noindex)


def html_files() -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for name in sorted(filenames):
            if not name.endswith(".html"):
                continue
            path = Path(dirpath) / name
            rel = path.relative_to(ROOT).as_posix()
            if rel in SKIP_FILES or VERIFICATION_FILE.match(name):
                continue
            permalink, noindex = front_matter(path)
            if noindex:
                continue
            found.append((permalink or url_for(rel), rel))
    return found


def commit_dates() -> dict[str, str]:
    """HEAD에서 뒤로 훑어 파일별 마지막 커밋 시각을 한 번에 모은다."""
    # --no-renames: 리네임 판정은 blob 내용(유사도)을 읽어야 해서 CI의 부분 클론에서 blob을
    # 원격으로 받다가 느려지거나 실패한다(2026-12-18 실행 50400393240, exit 128).
    # 파일별 마지막 커밋 경로만 필요하므로 리네임 판정을 끄고 트리만 읽게 한다.
    result = subprocess.run(
        ["git", "-C", str(ROOT), "-c", "core.quotepath=false", "log", "--format=C%cI", "--name-only", "--no-renames"],
        capture_output=True,
        text=True,
        check=True,
    )
    dates: dict[str, str] = {}
    current: str | None = None
    for line in result.stdout.splitlines():
        if line.startswith("C"):
            current = line[1:].strip()
        elif line and current:
            dates.setdefault(line, current)
    return dates


def build() -> dict[str, str]:
    excluded = excluded_urls()
    dates_by_file = commit_dates()
    dates: dict[str, str] = {}
    for url, rel in html_files():
        if url in excluded:
            continue
        date = dates_by_file.get(rel)
        if date is None:
            print(f"SKIP: 커밋 기록이 없는 파일 — {rel}", file=sys.stderr)
            continue
        dates[url] = date
    return dict(sorted(dates.items()))


def render(dates: dict[str, str]) -> str:
    lines = [HEADER]
    for url, date in dates.items():
        lines.append(f"'{url}': '{date}'")
    return "\n".join(lines) + "\n"


def read_existing() -> dict[str, str]:
    if not DATA_FILE.exists():
        return {}
    text = DATA_FILE.read_text(encoding="utf-8")
    return dict(re.findall(r"^'([^']+)':\s*'([^']+)'$", text, re.M))


def main(argv: list[str]) -> int:
    dates = build()
    if "--check" in argv:
        existing = read_existing()
        missing = sorted(set(dates) - set(existing))
        stale = sorted(url for url in dates if url in existing and existing[url] != dates[url])
        extra = sorted(set(existing) - set(dates))
        problems = 0
        if missing:
            problems += len(missing)
            print(f"FAIL: _data/sitemap_lastmod.yml 에 없는 URL {len(missing)}개")
            for url in missing:
                print(f"  - {url}")
        if stale:
            problems += len(stale)
            print(f"FAIL: lastmod 갱신이 필요한 URL {len(stale)}개")
            for url in stale:
                print(f"  - {url}  ({existing[url]} → {dates[url]})")
        if extra:
            problems += len(extra)
            print(f"FAIL: 사이트맵에 없는 URL 이 남아 있음 {len(extra)}개")
            for url in extra:
                print(f"  - {url}")
        if problems:
            print("\n`python3 scripts/sitemap_lastmod.py` 를 실행해 갱신하세요.")
            return 1
        print(f"OK: sitemap_lastmod {len(dates)}개 URL 이 최신입니다.")
        return 0

    DATA_FILE.write_text(render(dates), encoding="utf-8")
    print(f"_data/sitemap_lastmod.yml 갱신: {len(dates)}개 URL")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
