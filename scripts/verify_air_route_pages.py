#!/usr/bin/env python3
"""마일지도 노선별 정적 페이지 검증.

검사 항목
  1. 노선 페이지 수·슬러그가 운영 제외 공항(CNX·MEL)을 뺀 노선과 정확히 일치
  2. title·description·H1·canonical·og/twitter 메타 존재 및 중복 없음
  3. JSON-LD 파싱, WebPage·BreadcrumbList·FAQPage 존재, FAQ 문구가 본문에 그대로 있음
  4. 내부 링크(/air/route/... 등)가 실제 파일로 존재 — 고아 페이지 0
  5. 노선 목록 페이지(air/route/index.html)가 모든 노선을 링크
  6. 태그 균형·사이트맵 편입 조건(front matter 없음) 확인

문제가 있으면 종료 코드 1로 끝난다.
"""
from __future__ import annotations

import html
import json
import re
import sys
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AIR = ROOT / "air"
ROUTE = AIR / "route"
ORIGIN = "https://dailyfoodfighter.com"
EXCLUDED_AIRPORTS = {"CNX", "MEL"}

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


class Balance(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.errors = []

    def handle_starttag(self, tag, attrs):
        if tag in VOID:
            return
        self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if not self.stack:
            self.errors.append(f"닫는 태그만 있음: </{tag}>")
            return
        if self.stack[-1] == tag:
            self.stack.pop()
            return
        if tag in self.stack:
            while self.stack and self.stack[-1] != tag:
                self.errors.append(f"닫히지 않음: <{self.stack.pop()}> (</{tag}> 앞)")
            self.stack.pop()
        else:
            self.errors.append(f"짝 없는 닫는 태그: </{tag}>")

    def close(self):
        super().close()
        for tag in self.stack:
            self.errors.append(f"문서 끝까지 닫히지 않음: <{tag}>")


def text_of(fragment: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", fragment)).strip()


def main() -> int:
    chart = json.loads((AIR / "data" / "award-chart.json").read_text(encoding="utf-8"))
    airports = {a["code"]: a for a in json.loads((AIR / "data" / "airports.json").read_text(encoding="utf-8"))["airports"]}
    routes = [
        route for route in chart["routes"]
        if route["o"] not in EXCLUDED_AIRPORTS and route["d"] not in EXCLUDED_AIRPORTS
    ]
    expected = set()
    for r in routes:
        expected.add(f"{r['o'].lower()}-{r['d'].lower()}")
        expected.add(f"{r['d'].lower()}-{r['o'].lower()}")

    problems: list[str] = []
    pages = sorted(p for p in ROUTE.glob("*/index.html"))
    found = {p.parent.name for p in pages}

    if expected - found:
        problems.append(f"생성되지 않은 노선: {sorted(expected - found)}")
    if found - expected:
        problems.append(f"노선표에 없는 페이지: {sorted(found - expected)}")
    print(f"노선 페이지 {len(found)}개 / 노선표 {len(expected)}개(출발 {len(routes)}·귀국 {len(routes)})")

    titles, descriptions = Counter(), Counter()
    index_html = (ROUTE / "index.html").read_text(encoding="utf-8")

    for path in pages:
        slug = path.parent.name
        raw = path.read_text(encoding="utf-8")

        # 1) 메타
        title = re.search(r"<title>(.*?)</title>", raw, re.S)
        desc = re.search(r'<meta name="description" content="(.*?)">', raw, re.S)
        canonical = re.search(r'<link rel="canonical" href="(.*?)">', raw)
        h1 = re.search(r"<h1>(.*?)</h1>", raw, re.S)
        if not title:
            problems.append(f"{slug}: title 없음")
        else:
            titles[text_of(title.group(1))] += 1
            if len(title.group(1)) > 70:
                problems.append(f"{slug}: title 김({len(title.group(1))}자)")
        if not desc:
            problems.append(f"{slug}: description 없음")
        else:
            descriptions[desc.group(1)] += 1
            if not (80 <= len(desc.group(1)) <= 175):
                problems.append(f"{slug}: description 길이 {len(desc.group(1))}자")
        want = f"{ORIGIN}/air/route/{slug}/"
        if not canonical or canonical.group(1) != want:
            problems.append(f"{slug}: canonical 불일치({canonical.group(1) if canonical else '없음'})")
        if not h1:
            problems.append(f"{slug}: h1 없음")
        else:
            is_return = slug.split("-")[1] in ("icn", "gmp")
            if is_return:
                if "귀국편" not in h1.group(1):
                    problems.append(f"{slug}: 귀국편 h1에 '귀국편' 없음")
                if not title or "귀국편" not in title.group(1) or "→" not in title.group(1):
                    problems.append(f"{slug}: 귀국편 title이 방향을 나타내지 않음")
                if not desc or "귀국편" not in desc.group(1):
                    problems.append(f"{slug}: 귀국편 description에 '귀국편' 없음")
            a, b = slug.split("-")
            opposite = f"{b}-{a}"
            if f'href="/air/route/{opposite}/"' not in raw:
                problems.append(f"{slug}: 반대 방향 링크 없음(/air/route/{opposite}/)")
        for prop in ("og:title", "og:description", "og:image", "og:url", "twitter:card"):
            if f'property="{prop}"' not in raw and f'name="{prop}"' not in raw:
                problems.append(f"{slug}: {prop} 없음")
        # 2) JSON-LD may be emitted as separate blocks or a single @graph.
        blocks = re.findall(r'<script type="application/ld\+json">(.*?)</script>', raw, re.S)
        nodes = []
        for block in blocks:
            try:
                payload = json.loads(block)
            except json.JSONDecodeError as error:
                problems.append(f"{slug}: JSON-LD 파싱 실패 {error}")
                continue
            nodes.extend(payload.get("@graph", [payload]))
        for need in ("WebPage", "BreadcrumbList", "FAQPage"):
            if sum(n.get("@type") == need for n in nodes) != 1:
                problems.append(f"{slug}: {need} 누락 또는 중복")
        faq = next((n for n in nodes if n.get("@type") == "FAQPage"), None)
        if faq:
            entries = faq.get("mainEntity", [])
            view = re.search(r'<section class="air-section route-prose route-faq"[^>]*>(.*?)</section>', raw, re.S)
            visible = re.findall(r'<details>\s*<summary>(.*?)</summary>\s*<p>(.*?)</p>\s*</details>', view[1] if view else "", re.S)
            if len(entries) != 4 or len(visible) != 4:
                problems.append(f"{slug}: 펼침 질문 {len(visible)}개 / 구조화 데이터 {len(entries)}개(4 기대)")
            for entry, (q, a) in zip(entries, visible):
                if text_of(q) != text_of(entry.get("name", "")) or text_of(a) != text_of(entry.get("acceptedAnswer", {}).get("text", "")):
                    problems.append(f"{slug}: FAQ 구조화 데이터와 화면 문구가 다름 — {q[:40]}")
        breadcrumb = next((n for n in nodes if n.get("@type") == "BreadcrumbList"), None)
        if breadcrumb and len(breadcrumb.get("itemListElement", [])) != 4:
            problems.append(f"{slug}: Breadcrumb 단계 {len(breadcrumb.get('itemListElement', []))}")

        # 3) 태그 균형
        checker = Balance()
        checker.feed(raw)
        checker.close()
        for error in checker.errors[:3]:
            problems.append(f"{slug}: {error}")

        # 4) 내부 링크
        for href in re.findall(r'href="(/[^"#?]*)"', raw):
            if href in ("/",):
                continue
            if href.endswith("/"):
                target = ROOT / href.strip("/") / "index.html"
            else:
                target = ROOT / href.lstrip("/")
            if href.startswith("/air/route/") and href.strip("/").count("/") >= 2:
                if not target.exists():
                    problems.append(f"{slug}: 깨진 링크 {href}")
            elif href.startswith("/air/") and href.count("/") == 2 and not target.exists():
                if not (ROOT / href.strip("/")).exists():
                    problems.append(f"{slug}: 없는 air 경로 {href}")

        # 5) 사이트맵 편입 조건: front matter가 없어야 static_files로 잡힌다
        if raw.startswith("---"):
            problems.append(f"{slug}: front matter 존재(정적 파일로 잡히지 않음)")

        # 6) 고아 방지: 목록 페이지에서 링크
        if f'href="/air/route/{slug}/"' not in index_html:
            problems.append(f"{slug}: /air/route/ 목록에서 링크 없음")

    for title, count in titles.items():
        if count > 1:
            problems.append(f"title 중복({count}): {title}")
    for desc, count in descriptions.items():
        if count > 1:
            problems.append(f"description 중복({count}): {desc[:50]}")

    # 목록 페이지 링크 수
    linked = set(re.findall(r'href="/air/route/([a-z]{3}-[a-z]{3})/"', index_html))
    print(f"목록 페이지 링크 {len(linked)}개")
    if expected - linked:
        problems.append(f"목록에 빠진 노선: {sorted(expected - linked)}")
    # 목록 페이지 자체 검사
    if index_html.count("<title>") != 1:
        problems.append("목록 페이지 title 개수 이상")

    if problems:
        print("\n문제 발견:")
        for item in problems[:80]:
            print(" -", item)
        print(f"총 {len(problems)}건")
        return 1

    print(f"OK: 노선 페이지 {len(found)}개 — 메타·JSON-LD·FAQ 일치·내부링크·목록 링크 이상 없음")
    return 0


if __name__ == "__main__":
    sys.exit(main())
