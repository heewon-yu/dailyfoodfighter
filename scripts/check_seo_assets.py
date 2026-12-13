#!/usr/bin/env python3
"""Offline tests for CSS fingerprint, responsive image preloads and RSS discovery."""
from argparse import ArgumentParser
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET


class Assets(HTMLParser):
    def __init__(self, file):
        super().__init__()
        self.links = []
        self.webp_sources = set()
        self.feed(file.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "link":
            self.links.append(attrs)
        if tag == "source" and attrs.get("type") == "image/webp":
            self.webp_sources.add((attrs.get("srcset"), attrs.get("sizes")))

    def select_links(self, **criteria):
        return [link for link in self.links if all(link.get(k) == v for k, v in criteria.items())]


def check(site):
    css = "/assets/css/style.css"
    fingerprint = sha256((site / css.lstrip("/")).read_bytes()).hexdigest()[:16]
    korean = list((site / "posts").glob("*/index.html"))
    english = list((site / "en/posts").glob("*/index.html"))
    assert korean and english, "Expected Korean and English posts in the build"
    responsive = 0
    for file in korean + english:
        page = Assets(file)
        for link in page.select_links(rel="preload", **{"as": "image"}):
            if link.get("imagesrcset"):
                assert link.get("type") == "image/webp" and not link.get("href"), file
                assert (link["imagesrcset"], link.get("imagesizes")) in page.webp_sources, file
                for variant in link["imagesrcset"].split(","):
                    path, width = variant.split()
                    assert width.endswith("w") and (site / path.lstrip("/")).is_file(), (file, path)
                responsive += 1
            elif urlsplit(link.get("href", "")).path.endswith(".jpg"):
                # The manifest may not include this particular original; check that any
                # WebP sources are not variants of the preloaded JPEG.
                stem = Path(urlsplit(link["href"]).path).stem
                assert not any(f"/{stem}-" in (sources or "") for sources, _ in page.webp_sources), file
        assert page.select_links(rel="stylesheet", href=f"{css}?v={fingerprint}"), file
    assert responsive, "Responsive image support was not rendered"

    for file, expected in (("index.html", {"/feed.xml", "/feed-ko.xml"}),
                           ("en/index.html", {"/feed.xml"})):
        page = Assets(site / file)
        feeds = page.select_links(rel="alternate", type="application/rss+xml")
        assert {urlsplit(feed["href"]).path for feed in feeds} == expected, file
        assert len(feeds) == len(expected), file
        assert all("Korean & English" in feed["title"] for feed in feeds
                   if urlsplit(feed["href"]).path == "/feed.xml"), file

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
    assert any((item.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or "").strip()
               for item in ko.findall("item"))
    print(f"SEO asset checks passed: {len(korean + english)} posts, {responsive} responsive preloads, 2 feeds")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path, help="Directory of the built Jekyll site")
    check(parser.parse_args().site)
