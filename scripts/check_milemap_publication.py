#!/usr/bin/env python3
"""Read-only MileMap snapshot/Pages consistency check. No external dependencies.

Default validates the local snapshot only. --public also checks the two priority
routes; --all-routes expands this to all 54. --all-files compares every live
snapshot JSON byte-for-byte, not just the files containing the priority routes.
A snapshot marker is a release identity check, not a browser/seat-booking test.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

ROOT = Path(__file__).resolve().parent.parent
ORIGIN = "https://dailyfoodfighter.com"
PREFIX = "/air/data/preview/"
EXCLUDED = {"CNX", "MEL"}
PRIORITY = ("icn-hkg", "icn-lax")
ROUTE_RE = re.compile(r"^/air/route/([a-z]{3}-[a-z]{3})/$")
IATA = re.compile(r"[A-Z]{3}")
MONTH = re.compile(r"\d{4}-(?:0[1-9]|1[0-2])")
SNAPSHOT = re.compile(r"[0-9a-f]{16}")
REGION = re.compile(r"[a-z]+(?:-[a-z]+)*")
KST = timezone(timedelta(hours=9))


class Mismatch(ValueError):
    """Source or publication contract was not satisfied."""


def require(cond, message):
    if not cond:
        raise Mismatch(message)


def manifest(raw, legs):
    index = json.loads(raw)
    snapshot = index.get("snapshot", "")
    require(index.get("mode") == "production" and index.get("schema_version") == 3
            and isinstance(snapshot, str) and SNAPSHOT.fullmatch(snapshot),
            "Unexpected production index schema or snapshot ID")
    collected = datetime.fromisoformat(index["generated_at"].replace("Z", "+00:00"))
    require(collected.utcoffset() is not None, "Snapshot timestamp lacks timezone")
    info = index["collection"]
    declared = info["routes"]
    require(len(declared) == len(legs) and set(declared) == legs, "Index route set mismatch")
    months = info["months"]
    require(months and len(months) == len(set(months)) and all(MONTH.fullmatch(m) for m in months),
            "Invalid or duplicate index collection months")
    files = {}
    for f in index["files"]:
        region, month, path, count = (f[k] for k in ("region", "month", "path", "total"))
        require(REGION.fullmatch(region) and month in months and
                path == f"snapshots/{snapshot}/{region}/{month}.json",
                f"Unexpected snapshot file path: {path!r}")
        require((region, month) not in files and type(count) is int and count > 0,
                f"Duplicate file or invalid count: {path}")
        files[region, month] = (path, count)
    regions = {region for region, _ in files}
    require(regions and set(files) == {(r, m) for r in regions for m in months},
            "Index is missing a region/month file")
    require(type(index["total"]) is int and index["total"] == sum(n for _, n in files.values()),
            "Index total disagrees with file totals")
    return index, files, collected


def routes(root, expected=54):
    result = set()
    for node in json.loads((root / "air/data/award-chart.json").read_bytes())["routes"]:
        o, d = node["o"], node["d"]
        if {o, d} & EXCLUDED:
            continue
        require(IATA.fullmatch(o) and IATA.fullmatch(d) and o in {"ICN", "GMP"} and
                d not in {"ICN", "GMP"}, "Unexpected award chart route")
        slug = f"{o.lower()}-{d.lower()}"
        require(slug not in result, f"Duplicate route {slug}")
        result.add(slug)
    require(len(result) == expected, f"Award chart has {len(result)} public routes; expected {expected}")
    return result


def all_directions(slugs):
    """정방향 54개 노선의 출발편·귀국편 108개 슬러그."""
    out = set()
    for slug in slugs:
        o, d = slug.split("-")
        out.update((slug, f"{d}-{o}"))
    return out


def check_local(root, slugs):
    legs = set()
    for slug in slugs:
        o, d = slug.upper().split("-")
        legs.update((f"{o}-{d}", f"{d}-{o}"))
    directory = root / "air/data/preview"
    raw = (directory / "index.json").read_bytes()
    index, files, collected = manifest(raw, legs)
    kst_day = collected.astimezone(KST).date()
    seen, active_legs, files_by_leg, digests = set(), set(), {}, {}
    counts = {"business": 0, "first": 0}
    for (region, month), (rel, total) in files.items():
        local = (directory / rel).resolve()
        require(local.is_relative_to(directory.resolve()) and local.is_file(), f"Missing or unsafe file: {rel}")
        data = local.read_bytes()
        obj = json.loads(data)
        require((obj.get("mode"), obj.get("region"), obj.get("month"), obj.get("total")) ==
                ("production", region, month, total) and len(obj["items"]) == total,
                f"JSON bucket metadata/count mismatch: {rel}")
        digests[rel] = hashlib.sha256(data).hexdigest()
        for row in obj["items"]:
            leg = f"{row['origin']}-{row['destination']}"
            day = date.fromisoformat(row["departure_date"])
            cabin, state = row["cabin"], row["status"]
            require(leg in legs and day.isoformat()[:7] == month and cabin in counts and
                    state in {"available", "unavailable", "unknown"}, f"Invalid seat row: {rel}, {leg}, {day}")
            # Full-month files may have unobserved padding beyond the booking window.
            require(state == "unknown" or day <= kst_day + timedelta(days=360),
                    f"Observed seats beyond +360 days: {leg}, {day}")
            key = leg, day, cabin
            require(key not in seen, f"Duplicate seat row: {key}")
            seen.add(key)
            active_legs.add(leg)
            files_by_leg.setdefault(leg, set()).add(rel)
            counts[cabin] += 1
    require(active_legs == legs, f"Missing observed route records: {sorted(legs - active_legs)}")
    return index, collected, digests, files_by_leg, counts


class RouteHTML(HTMLParser):
    def __init__(self, raw):
        super().__init__()
        self.markers = []
        self.links = set()
        self.feed(raw.decode("utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "meta" and a.get("name") == "milemap-snapshot":
            self.markers.append(a.get("content"))
        if tag == "a" and (m := ROUTE_RE.fullmatch(urlsplit(a.get("href") or "").path)):
            self.links.add(m[1])


def route_matches(raw, snapshot, links=None):
    doc = RouteHTML(raw)
    return doc.markers == [snapshot] and (links is None or doc.links == links)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def get(path, refresh=False):
    headers = {"User-Agent": "MileMapPublicationCheck/1.0"}
    if refresh:
        headers.update({"Cache-Control": "no-cache", "Pragma": "no-cache"})
    with build_opener(NoRedirect).open(Request(ORIGIN + path, headers=headers), timeout=12) as resp:
        require(resp.status == 200, f"Unexpected HTTP {resp.status}: {path}")
        data = resp.read(8 * 1024 * 1024 + 1)
        require(len(data) <= 8 * 1024 * 1024, f"Unexpectedly large response: {path}")
        return data, resp.headers.get("CF-Cache-Status")


def verify_live(path, matches, fetch=get):
    def attempt(refresh=False):
        try:
            data, cache = fetch(path, refresh)
        except HTTPError as exc:
            if exc.code not in (404, 410):
                raise
            return False, exc.code, exc.headers.get("CF-Cache-Status") if exc.headers else None
        try:
            return matches(data), 200, cache
        except (ValueError, TypeError, AttributeError):
            return False, 200, cache

    valid, status, cache = attempt()
    if valid:
        return {"path": path, "state": "matches", "http_status": status, "cache": cache}
    fresh, fresh_status, fresh_cache = attempt(True)
    return {"path": path, "state": "revalidation_difference" if fresh else "mismatch",
            "http_status": status, "cache": cache, "revalidation_http_status": fresh_status,
            "revalidation_cache": fresh_cache}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, default=ROOT)
    ap.add_argument("--public", action="store_true", help="Read public MileMap production only")
    ap.add_argument("--local-routes", action="store_true", help="Require matching generated HTML markers")
    ap.add_argument("--all-routes", action="store_true")
    ap.add_argument("--all-files", action="store_true")
    args = ap.parse_args(argv)
    if (args.all_routes or args.all_files) and not args.public:
        ap.error("--all-routes/--all-files require --public")
    report = {}
    try:
        slugs = routes(args.root)
        index, collected, hashes, files_by_leg, counts = check_local(args.root, slugs)
        snap = index["snapshot"]
        report.update(snapshot=snap, generated_at_kst=collected.astimezone(KST).isoformat(),
                      routes=len(slugs), directions=len(files_by_leg), files=len(hashes), rows=counts)
        if args.local_routes:
            pages = all_directions(slugs)
            for page in ("", *sorted(pages)):
                f = args.root / "air/route" / page / "index.html"
                require(route_matches(f.read_bytes(), snap, pages if not page else None),
                        f"Local route HTML does not match snapshot: {page or 'list'}")
        if args.public:
            pages = all_directions(slugs)
            checks = report["public"] = []
            checks.append(verify_live(PREFIX + "index.json", lambda b: json.loads(b) == index))
            checks.append(verify_live("/air/route/", lambda b: route_matches(b, snap, pages)))
            for slug in sorted(pages) if args.all_routes else PRIORITY:
                checks.append(verify_live(f"/air/route/{slug}/", lambda b: route_matches(b, snap)))
            paths = sorted(hashes) if args.all_files else sorted(
                {max(files_by_leg[slug.upper()]) for slug in PRIORITY}
            )
            for rel in paths:
                checks.append(verify_live(PREFIX + rel, lambda b: hashlib.sha256(b).hexdigest() == hashes[rel]))
            if any(r["state"] != "matches" for r in checks):
                raise Mismatch("Production content does not match on ordinary requests")
    except (ValueError, UnicodeError, TypeError, KeyError, AttributeError) as exc:
        report.update(status="mismatch", error=str(exc))
        print(json.dumps(report, ensure_ascii=False))
        return 1
    except (OSError, URLError) as exc:
        report.update(status="unverified", error=str(exc))
        print(json.dumps(report, ensure_ascii=False))
        return 2
    report["status"] = "ok"
    print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
