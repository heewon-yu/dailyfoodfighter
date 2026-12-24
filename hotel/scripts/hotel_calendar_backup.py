"""Last-known valid month observations, published without any D1 read or new collection."""
from __future__ import annotations

import json
import math
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from hotel_locations_common import atomic_write_json

KST = timezone(timedelta(hours=9))
BACKUP_PATH = Path("hotel/data/calendar-backup.json")


def stamp(value):
    try:
        result = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return result if result.tzinfo is not None else None
    except (TypeError, ValueError):
        return None


def number(value):
    return value if type(value) in (int, float) and math.isfinite(value) else None


def normalize(payload, *, known=None, now=None):
    """Exact hotel/month/adult scope, verified collection time, no fabricated days."""
    if not isinstance(payload, dict):
        return None
    now = now or datetime.now(KST)
    code, month, adults = payload.get("hotelCode"), payload.get("month"), payload.get("adults")
    observed = stamp(payload.get("observedAt"))
    if not (isinstance(code,str) and re.fullmatch(r"[A-Z0-9]{5,8}", code)
            and (known is None or code in known)
            and isinstance(month,str) and re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])",month)
            and type(adults) is int and 1 <= adults <= 8 and observed
            and observed <= now + timedelta(minutes=5)):
        return None
    days = payload.get("days")
    if not isinstance(days,list) or not 0 < len(days) <= 31:
        return None
    seen, result = set(), []
    for raw in days:
        if not isinstance(raw,dict):
            return None
        key, reward = raw.get("date"), raw.get("rewardType")
        try:
            day = date.fromisoformat(key)
        except (TypeError, ValueError):
            return None
        if key in seen or not key.startswith(month+"-") or reward not in {"standard","premium","sold_out","unknown"}:
            return None
        seen.add(key)
        if day < now.astimezone(KST).date():
            continue
        points = number(raw.get("points"))
        points = round(points) if points is not None and points > 0 else None
        if reward in {"standard","premium"} and points is None:
            return None
        if reward in {"sold_out","unknown"}:
            points = None
        extra = number(raw.get("extraKrw")) or 0
        cash = number(raw.get("cashKrw"))
        source = payload.get("meta") if isinstance(payload.get("meta"),dict) else {}
        # Mirror the ingest guard. Never restate a non-KRW/unverified cash quote.
        if (cash is None or not 80000 <= cash <= 20000000 or raw.get("currency") != "KRW"
                or source.get("cashVerified") is False):
            cash = None
        if cash is not None and points and not 1.5 <= (cash-extra)/points <= 40:
            cash = None
        result.append({"date":key,"points":points,"cashKrw":cash,"extraKrw":extra,
                       "valuePerPoint":round((cash-extra)/points,2) if cash and points else None,
                       "rewardType":reward,"currency":"KRW","taxIncluded":raw.get("taxIncluded") is True,
                       "observedAt": observed.isoformat(), "source":"HILTON_CDP_BACKUP"})
    if not result:
        return None
    return {"hotelCode":code,"month":month,"adults":adults,
            "observedAt":observed.isoformat(),"days":sorted(result,key=lambda d:d["date"])}


def read_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def update_backup(runs: Path, destination: Path, known: set[str], now=None):
    """Merge only newer matching scopes. Existing backup survives missing/corrupt raw files."""
    old = read_json(destination) or {}
    if not isinstance(old,dict): old = {}
    calendars = {}
    def add(raw):
        entry = normalize(raw, known=known, now=now)
        if not entry:
            return
        key = f'{entry["hotelCode"]}|{entry["month"]}|{entry["adults"]}'
        prior = calendars.get(key)
        if prior is None or stamp(entry["observedAt"]) > stamp(prior["observedAt"]):
            calendars[key] = entry
    previous = old.get("calendars")
    for raw in (previous if isinstance(previous,dict) else {}).values():
        add(raw)
    for path in sorted(runs.glob("*.json")):
        add(read_json(path))
    if not calendars:
        return 0
    output = {"version":1,"calendars":dict(sorted(calendars.items()))}
    if old != output:
        atomic_write_json(destination, output, indent=None)
    return len(calendars)
