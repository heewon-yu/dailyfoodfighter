#!/usr/bin/env python3
"""Offline tests for the CSS fingerprint link and the two RSS feeds."""
from argparse import ArgumentParser
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET

# 빌드 결과에서 페이지가 아닌 산출물(앱 소스·내부 문서·소유확인 파일).
SKIP_PREFIXES = ("assets/", "apps/", "docs/", "benefits/app/", "_")
# 오류 페이지는 레이아웃 대신 자체 <style>을 쓰는 단독 파일이다.
SKIP_FILES = {"404.html"}


def skip_page(rel):
    return rel in SKIP_FILES or rel.startswith(SKIP_PREFIXES)


class Assets(HTMLParser):
    def __init__(self, file):
        super().__init__()
        self.links = []
        self.feed(file.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "link":
            self.links.append(attrs)

    def select_links(self, **criteria):
        return [link for link in self.links if all(link.get(k) == v for k, v in criteria.items())]


def page_files(site):
    """공개 HTML 페이지 — 레이아웃을 거치지 않는 앱 화면·내부 문서·오류 페이지는 뺀다."""
    return [
        file
        for file in sorted(site.rglob("*.html"))
        if not skip_page(file.relative_to(site).as_posix())
    ]


def check(site):
    css = "/assets/css/style.css"
    fingerprint = sha256((site / css.lstrip("/")).read_bytes()).hexdigest()[:16]
    pages = page_files(site)
    # 공용 스타일을 걸어 둔 페이지는 모두 지금 CSS의 지문을 써야 한다(브라우저 캐시 무효화).
    linked = 0
    for file in pages:
        for link in Assets(file).links:
            if urlsplit(link.get("href") or "").path != css:
                continue
            assert link["href"] == f"{css}?v={fingerprint}", (file, link["href"])
            linked += 1
    assert linked > 10, linked

    home = Assets(site / "index.html")
    feeds = home.select_links(rel="alternate", type="application/rss+xml")
    assert {urlsplit(feed["href"]).path for feed in feeds} == {"/feed.xml", "/feed-ko.xml"}, "index.html"
    assert all("title" in feed for feed in feeds), "index.html"

    for name in ("feed-ko.xml", "feed.xml"):
        file = site / name
        items = ET.parse(file).findall("./channel/item")
        links = [item.findtext("link") for item in items]
        assert 0 < file.stat().st_size < 10_000_000 and items, name
        assert all(urlsplit(link or "").netloc == "dailyfoodfighter.com" for link in links), name
        assert len(links) == len(set(links)), name
        assert all(item.findtext("title") and item.findtext("description") for item in items), name
    ko = ET.parse(site / "feed-ko.xml").find("channel")
    assert ko.findtext("language") == "ko" and "Everyday.zip" in ko.findtext("title", "")
    print(f"SEO asset checks passed: {len(pages)} pages, {linked} fingerprint links, 2 feeds")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path, help="Directory of the built Jekyll site")
    check(parser.parse_args().site)
