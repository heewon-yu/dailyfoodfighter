"""Check that every public travel article can be discovered in a local Jekyll build."""
import argparse
from collections import Counter
from datetime import datetime
from pathlib import Path
import json
import re
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET


def check(root: Path) -> None:
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    entries = ET.parse(root / "sitemap.xml").findall("s:url", ns)
    sitemap = {entry.findtext("s:loc", namespaces=ns): entry.findtext(
        "s:lastmod", namespaces=ns) for entry in entries}
    hub = (root / "blog/index.html").read_text(encoding="utf-8")
    guides = set(re.findall(r'href="(/blog/[^"#]+/)"', hub))
    assert guides, "No article links in the travel hub"
    public = {urlsplit(url).path: url for url in sitemap
              if re.fullmatch(r"/blog/[^/]+/[^/]+/", urlsplit(url).path)}
    assert set(public) == guides, "Hub and sitemap article URLs differ"
    llms = (root / "llms.txt").read_text(encoding="utf-8")
    for feed in ("feed.xml", "feed-ko.xml"):
        links = Counter(item.findtext("link") for item in ET.parse(root / feed)
                        .findall("./channel/item"))
        for url in public.values():
            assert links[url] == 1, f"{feed}: expected one entry for {url}"
    for path, url in public.items():
        html = (root / path.lstrip("/") / "index.html").read_text(encoding="utf-8")
        data = [json.loads(raw) for raw in re.findall(
            r'<script type="application/ld\+json">\s*(.*?)\s*</script>', html, re.S)]
        article = next(item for item in data if item.get("@type") == "BlogPosting")
        crumbs = next(item for item in data if item.get("@type") == "BreadcrumbList")
        assert article["url"] == article["mainEntityOfPage"]["@id"] == url
        assert crumbs["itemListElement"][-1]["item"] == url
        assert sitemap[url] == article["dateModified"]
        assert datetime.fromisoformat(article["datePublished"]) <= datetime.fromisoformat(article["dateModified"])
        assert f'<link rel="canonical" href="{url}">' in html and url in llms
        assert not re.search(r'<meta name="robots" content="noindex', html)
    print(f"Travel discovery passed: {len(public)} articles in hub, sitemap, both RSS feeds and site guide.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build", type=Path)
    check(parser.parse_args().build)
