"""Build and deliver saved daily observations without starting a browser."""
from __future__ import annotations

import json
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from hotel_locations_common import (
    TRACKED_OUTPUTS, UpdateError, atomic_write_json, changed_paths,
    ensure_clean_main, load_json, preserve_previous_cash, run, validate_app_data, validate_observation,
)


from hotel_calendar_backup import BACKUP_PATH, update_backup

PUBLISH_ORIGIN = "https://github.com/heewon-yu/dailyfoodfighter.git"


def observation_time(payload: dict) -> datetime:
    try:
        parsed = datetime.fromisoformat(payload["meta"]["collectedAt"])
        if parsed.utcoffset() is None:
            raise ValueError
        return parsed
    except (KeyError, TypeError, ValueError) as exc:
        raise UpdateError("수집시각 없음 또는 시간대 미확인") from exc


RETRY_LIMIT = 3
RETRY_TTL = timedelta(hours=48)
RETRY_INTERVAL = timedelta(minutes=30)
DEPLOYMENT_PENDING = "AWAITING_CLOUDFLARE_VERIFICATION"


def publish_receipt(runtime: Path, day: str, state: str, **fields) -> None:
    atomic_write_json(runtime / "pending-publish.json", {
        "date": day, "state": state,
        "createdAt": datetime.now(timezone.utc).isoformat(), "attempts": 0, **fields,
    })


def retry_saved_receipt(runtime: Path, python: str, now=None) -> dict:
    """One bounded retry. It never calls the collector or the public website."""
    path = runtime / "pending-publish.json"
    if not path.exists():
        return {"result": "NO_PENDING_PUBLISH"}
    receipt = load_json(path)
    if receipt.get("state") != "PENDING":
        return {"result": receipt.get("state") or "INVALID_PUBLISH_RECEIPT"}
    now = now or datetime.now(timezone.utc)
    try:
        created = datetime.fromisoformat(receipt["createdAt"])
        last = datetime.fromisoformat(receipt.get("lastAttemptAt", receipt["createdAt"]))
        attempts = receipt["attempts"]
        day = receipt["date"]
        if created.utcoffset() is None or last.utcoffset() is None or type(attempts) is not int or attempts < 0:
            raise ValueError
    except (TypeError, ValueError, KeyError) as exc:
        raise UpdateError("게시 재시도 기록 오류") from exc
    if attempts >= RETRY_LIMIT or now - created > RETRY_TTL:
        receipt["state"] = "PUBLISH_RETRY_EXHAUSTED"
        atomic_write_json(path, receipt)
        return {"result": receipt["state"], "date": day, "attempts": attempts}
    if now - last < RETRY_INTERVAL:
        return {"result": "WAITING_FOR_RETRY_WINDOW", "date": day, "attempts": attempts}
    receipt.update(lastAttemptAt=now.isoformat(), attempts=attempts+1)
    atomic_write_json(path, receipt)  # counts even if process exits mid-retry
    try:
        result = publish_saved_snapshot(runtime, day, python, False)
    except Exception as exc:
        receipt["lastErrorClass"] = type(exc).__name__
        if receipt["attempts"] >= RETRY_LIMIT:
            receipt["state"] = "PUBLISH_RETRY_EXHAUSTED"
        atomic_write_json(path, receipt)
        return {"result": ("PUBLISH_RETRY_FAILED" if receipt["state"] == "PENDING" else receipt["state"]),
                "date": day, "attempts": receipt["attempts"], "errorClass": type(exc).__name__}
    receipt.update(state=DEPLOYMENT_PENDING, commit=result.get("commit"), delivery=result["result"])
    atomic_write_json(path, receipt)
    return {**result, "attempts": receipt["attempts"]}


def comparable_artifact(payload: dict) -> dict:
    if isinstance(payload.get("meta"), dict):
        payload["meta"].pop("generatedAt", None)
    return payload


def publish_saved_snapshot(runtime: Path, day: str, python: str, no_push: bool) -> dict:
    """Replay the saved observation, never launch Chrome or modify the live checkout."""
    try:
        if date.fromisoformat(day).isoformat() != day:
            raise ValueError
    except ValueError as exc:
        raise UpdateError("날짜는 YYYY-MM-DD 형식이어야 함") from exc
    source = runtime / "snapshots" / (day + ".json")
    saved = load_json(source)
    collected_at = observation_time(saved)
    if str(saved["meta"]["collectedAt"])[:10] != day:
        raise UpdateError("스냅숏 파일 날짜와 실제 수집 날짜가 다름")
    with tempfile.TemporaryDirectory(prefix="hotel-publish-", dir=runtime) as work:
        repo = Path(work) / "repo"
        run(["git", "clone", "--branch", "main", "--single-branch", "--depth=1",
             "--filter=blob:none", "--sparse", PUBLISH_ORIGIN, str(repo)], cwd=Path(work))
        # scripts/: 호텔 정적 요약 생성기(scripts/hotel_static_summary.py)를 쓰기 위해서다.
        run(["git", "sparse-checkout", "set", "hotel", "scripts"], cwd=repo)
        ensure_clean_main(repo)
        scripts = repo / "hotel/scripts"
        data = scripts / "data"
        master = load_json(data / "hotels_luxury.json")
        expected = {str(h["code"]).upper() for h in master["hotels"] if h.get("status") == "open"}
        known = {str(h["code"]).upper() for h in master["hotels"]}
        payload = validate_observation(source, expected, known)

        observed = data / "observed_locations.json"
        current = load_json(observed)
        current_at = observation_time(current)
        if current_at > collected_at:
            raise UpdateError("원격 main에 더 최신 관측값이 있어 덮어쓰지 않음")
        payload = preserve_previous_cash(payload, current)
        if current_at == collected_at:
            # Older snapshots predate the diagnostic-only coverage metadata.
            current.setdefault('meta', {}).setdefault('cashCoverage', payload['meta']['cashCoverage'])
            if current != payload:
                raise UpdateError("수집시각은 같지만 원격 관측 내용이 달라 덮어쓰지 않음")
            # Main already contains this exact source. Still allow repair of a
            # missing/stale derived file by rebuilding deterministically below.

        derived = [repo / TRACKED_OUTPUTS[0], repo / TRACKED_OUTPUTS[1]]
        originals = {p: p.read_bytes() for p in derived if p.is_file()}
        if current != payload:
            atomic_write_json(observed, payload)
        run([python, str(scripts / "build_hotel_data.py"), "--observed", str(observed)], cwd=repo)
        validate_app_data(derived[0], expected)
        # 같은 스냅숏으로 hotel/index.html 초기 HTML(요약 표·폴백 날짜)도 다시 쓴다.
        # JS 로딩 전 크롤러·초기 렌더가 이전 날짜를 보지 않게 같은 커밋에 포함한다.
        summary = repo / "scripts/hotel_static_summary.py"
        if not summary.is_file():
            raise UpdateError("호텔 정적 요약 생성기 없음: scripts/hotel_static_summary.py")
        run([python, str(summary)], cwd=repo)
        run([python, str(summary), "--check"], cwd=repo)
        for path, original in originals.items():
            if comparable_artifact(load_json(path)) == comparable_artifact(json.loads(original)):
                path.write_bytes(original)
        # Merge the previously collected month records into the same daily Pages
        # publish; no extra D1 query, browser run, or deploy schedule.
        update_backup(runtime.parent / "repo/hotel/scripts/.runtime/runs",
                      repo / BACKUP_PATH, known)
        run(["git", "diff", "--check"], cwd=repo)
        changed = changed_paths(repo)
        if not changed <= set(TRACKED_OUTPUTS):
            raise UpdateError(f"예상 밖 파일 변경: {sorted(map(str, changed - set(TRACKED_OUTPUTS)))}")
        if not changed:
            sha = run(["git", "rev-parse", "HEAD"], cwd=repo).stdout.strip()
            return {"result": "REPLAY_ALREADY_ON_MAIN", "date": day, "commit": sha,
                    "deploymentStatus": DEPLOYMENT_PENDING}
        if no_push:
            return {"result": "REPLAY_VALIDATED_NO_PUSH", "date": day,
                    "changed": sorted(map(str, changed))}
        run(["git", "add", *map(str, sorted(changed))], cwd=repo)
        run(["git", "commit", "-m", f"chore(hotel): replay validated locations snapshot {day}"], cwd=repo)
        # No force or conflict overwrite. Another writer advancing main makes
        # this fail; re-running starts from the new main and repeats validation.
        run(["git", "push", "origin", "HEAD:main"], cwd=repo)
        sha = run(["git", "rev-parse", "HEAD"], cwd=repo).stdout.strip()
        return {"result": "REPLAY_PUSHED", "date": day, "commit": sha,
                "deploymentStatus": DEPLOYMENT_PENDING}
