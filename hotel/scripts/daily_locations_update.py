#!/usr/bin/env python3
"""매일 Hilton Locations 스냅숏을 검증한 뒤 GitHub main에 반영한다.

LLM/API 호출 없이 Python, 실제 Chrome, Git만 사용한다. 전체 8페이지와 영업 중
호텔 119곳이 모두 새로 관측된 경우에만 앱 JSON을 교체하고 커밋한다. 차단,
캡차, 부분 수집, Git 충돌이 있으면 기존 데이터와 원격 저장소를 그대로 둔다.
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path


SCRIPT_DIR = Path(__file__).resolve().parent
REPO = SCRIPT_DIR.parent.parent
DATA = SCRIPT_DIR / "data"
EXPECTED_PAGES = 8
TRACKED_OUTPUTS = (
    Path("hotel/data/hotels.json"),
    Path("hotel/scripts/data/hotels_points_summary.json"),
    Path("hotel/scripts/data/observed_locations.json"),
)

# 2026-11-28 #28 오염 재발 방지 가드
CASH_POINT_TOL = 10      # |cashAmount - points| 가 이보다 작으면 오염으로 본다
CASH_COVERAGE_MIN = 0.9  # 포인트가 관측된 호텔 중 현금가까지 읽힌 비율의 하한


class UpdateError(RuntimeError):
    pass


def run(cmd: list[str], *, cwd: Path = REPO, check: bool = True) -> subprocess.CompletedProcess:
    proc = subprocess.run(cmd, cwd=cwd, text=True, capture_output=True)
    if check and proc.returncode:
        detail = (proc.stderr or proc.stdout or "").strip()[-2000:]
        raise UpdateError(f"명령 실패({proc.returncode}): {' '.join(cmd)}\n{detail}")
    return proc


def atomic_copy(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=target.name + ".", dir=target.parent)
    try:
        with os.fdopen(fd, "wb") as dst, source.open("rb") as src:
            shutil.copyfileobj(src, dst)
            dst.flush()
            os.fsync(dst.fileno())
        os.replace(tmp_name, target)
    except Exception:
        try:
            os.unlink(tmp_name)
        except FileNotFoundError:
            pass
        raise


def load_json(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise UpdateError(f"JSON 읽기 실패: {path}: {exc}") from exc


def expected_open_codes() -> set[str]:
    master = load_json(DATA / "hotels_luxury.json")
    return {str(h["code"]).upper() for h in master["hotels"] if h.get("status") == "open"}


def master_codes() -> set[str]:
    master = load_json(DATA / "hotels_luxury.json")
    return {str(h["code"]).upper() for h in master["hotels"]}


def atomic_write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=path.name + ".", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=1)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except FileNotFoundError:
            pass
        raise


def find_cash_point_collisions(records, tol: int = CASH_POINT_TOL) -> list[tuple[str, int, int]]:
    """현금가가 포인트와 같아진 레코드(2026-11-28 #28 오염) 목록."""
    hits: list[tuple[str, int, int]] = []
    for r in records or []:
        points, cash = r.get("points"), r.get("cashAmount")
        try:
            if points and cash and abs(int(cash) - int(points)) < tol:
                hits.append((str(r.get("code") or r.get("name") or "?"), int(points), int(cash)))
        except (TypeError, ValueError):
            continue
    return hits


def assert_no_cash_point_collision(records) -> None:
    """한 건이라도 현금가=포인트면 실패 — 오염된 스냅숏은 절대 배포하지 않는다."""
    hits = find_cash_point_collisions(records)
    if hits:
        detail = ", ".join(f"{code}:points={pts},cash={cash}" for code, pts, cash in hits[:8])
        raise UpdateError(f"현금가 오염 의심 {len(hits)}건 — points와 cashAmount가 같음({detail})")


def assert_cash_coverage(records, minimum: float = CASH_COVERAGE_MIN) -> None:
    """포인트가 읽힌 호텔의 현금가가 대부분 같이 읽혔는지 확인한다(전면 미판독 스냅숏 방지)."""
    with_points = [r for r in records if r.get("points")]
    with_cash = [r for r in with_points if r.get("cashAmount")]
    if not with_points:
        return
    ratio = len(with_cash) / len(with_points)
    if ratio < minimum:
        raise UpdateError(
            f"현금가 판독률 저조로 중단: {len(with_cash)}/{len(with_points)} ({ratio:.0%}) < {minimum:.0%}"
        )


def validate_observation(path: Path, expected: set[str], known=None) -> dict:
    payload = load_json(path)
    meta = payload.get("meta") or {}
    if meta.get("halted"):
        raise UpdateError(f"수집 안전 중단: {meta['halted']}")
    pages = meta.get("pages") or []
    if len(pages) != EXPECTED_PAGES:
        raise UpdateError(f"부분 수집: 페이지 {len(pages)}/{EXPECTED_PAGES}")
    warnings = meta.get("warnings") or []
    bad = [w for w in warnings if str(w).startswith(("ERROR ", "HALT "))]
    if bad:
        raise UpdateError("수집 오류: " + " | ".join(bad[-3:]))

    records = payload.get("records") or []
    codes = {str(r.get("code") or "").upper() for r in records if r.get("code")}
    missing = sorted(expected - codes)
    unknown = sorted(codes - (known or expected))
    if missing or unknown:
        raise UpdateError(
            f"호텔 전수 검증 실패: records={len(records)} expected={len(expected)} "
            f"missing={missing[:8]} unknown={unknown[:8]}"
        )
    records = [r for r in records if str(r.get("code") or "").upper() in expected]
    if len(records) != len(expected):
        raise UpdateError(f"영업 호텔 레코드 수 불일치: {len(records)}/{len(expected)}")
    assert_no_cash_point_collision(records)
    assert_cash_coverage(records)
    payload["records"] = records
    payload["meta"]["observedScope"] = f"브랜드 디렉터리 8페이지 자동 순회로 영업 중 {len(records)}곳 전수 관측"
    observed = {r.get("observedAt") for r in records}
    if None in observed or len(observed) != 1:
        raise UpdateError("모든 호텔의 관측시각이 이번 실행으로 일치하지 않음")
    return payload


def validate_app_data(path: Path, expected: set[str]) -> None:
    payload = load_json(path)
    meta = payload.get("meta") or {}
    counts = meta.get("counts") or {}
    if meta.get("masterCount") != len(expected):
        raise UpdateError("앱 데이터 masterCount 불일치")
    if counts.get("open") != len(expected) or counts.get("unobserved", 0) != 0:
        raise UpdateError(f"앱 데이터 전수 검증 실패: {counts}")
    hotels = [h for h in payload.get("hotels", []) if h.get("status") == "open"]
    if len(hotels) != len(expected) or any(not h.get("observedAt") for h in hotels):
        raise UpdateError("앱 데이터에 미관측 영업 호텔이 있음")
    assert_no_cash_point_collision(hotels)


def ensure_clean_main(repo: Path = REPO) -> None:
    """전용 체크아웃이 깨끗한 main 인지 확인한다(수집 전 필수 조건)."""
    status = run(["git", "status", "--porcelain"], cwd=repo).stdout.strip()
    if status:
        raise UpdateError("전용 체크아웃이 깨끗하지 않아 중단: " + status[:500])
    branch = run(["git", "branch", "--show-current"], cwd=repo).stdout.strip()
    if branch != "main":
        raise UpdateError(f"main 브랜치가 아님: {branch or '(detached HEAD)'}")


def pull_latest_main(repo: Path = REPO) -> dict:
    """수집 시작 전에 GitHub `main` 최신 코드로 맞춘다(사실상 `git pull --ff-only origin main`).

    로컬 작업트리가 깨끗하지 않거나, 브랜치가 main 이 아니거나, fetch·fast-forward 가 실패하면
    `UpdateError` 로 중단하고 파일은 하나도 건드리지 않는다. 수정된 수집기가 아니라
    구버전 코드로 하루치를 돌리는 사고를 막기 위한 장치다.
    """
    ensure_clean_main(repo)
    before = run(["git", "rev-parse", "HEAD"], cwd=repo).stdout.strip()
    try:
        run(["git", "fetch", "origin", "main"], cwd=repo)
    except UpdateError as exc:
        raise UpdateError(f"git fetch 실패로 pull 중단: {exc}") from exc
    remote = run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()
    if before != remote:
        proc = run(["git", "merge", "--ff-only", "origin/main"], cwd=repo, check=False)
        if proc.returncode:
            detail = (proc.stderr or proc.stdout or "").strip()[-800:]
            raise UpdateError(f"git pull --ff-only origin main 실패로 중단: {detail}")
    after = run(["git", "rev-parse", "HEAD"], cwd=repo).stdout.strip()
    remote_after = run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()
    if after != remote_after:
        raise UpdateError(f"pull 후 HEAD({after[:7]})가 origin/main({remote_after[:7]})과 다름")
    return {"updated": before != after, "before": before, "after": after}


def changed_paths(repo: Path = REPO) -> set[Path]:
    lines = run(["git", "status", "--porcelain"], cwd=repo).stdout.splitlines()
    return {Path(line[3:]) for line in lines if len(line) > 3}


def write_status(path: Path, result: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=path.name + ".", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(result, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except FileNotFoundError:
            pass
        raise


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
        run(["git", "sparse-checkout", "set", "hotel"], cwd=repo)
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
        if current_at == collected_at:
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
        for path, original in originals.items():
            if comparable_artifact(load_json(path)) == comparable_artifact(json.loads(original)):
                path.write_bytes(original)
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
        run(["git", "add", *map(str, TRACKED_OUTPUTS)], cwd=repo)
        run(["git", "commit", "-m", f"chore(hotel): replay validated locations snapshot {day}"], cwd=repo)
        # No force or conflict overwrite. Another writer advancing main makes
        # this fail; re-running starts from the new main and repeats validation.
        run(["git", "push", "origin", "HEAD:main"], cwd=repo)
        sha = run(["git", "rev-parse", "HEAD"], cwd=repo).stdout.strip()
        return {"result": "REPLAY_PUSHED", "date": day, "commit": sha,
                "deploymentStatus": DEPLOYMENT_PENDING}


def main() -> int:
    ap = argparse.ArgumentParser(description="Hilton Locations 일일 검증·GitHub 반영")
    ap.add_argument("--runtime-dir", required=True, help="잠금·로그·로컬 스냅숏 보관 폴더")
    ap.add_argument("--python", default=sys.executable, help="Playwright가 설치된 Python")
    ap.add_argument("--sleep", type=float, default=3.0)
    ap.add_argument("--no-push", action="store_true", help="검증용: 커밋·푸시하지 않음")
    ap.add_argument("--publish-only", metavar="YYYY-MM-DD", help="검증된 로컬 스냅숏 재게시 (브라우저 사용 안 함)")
    ap.add_argument("--retry-pending", action="store_true", help="저장된 대기 기록만 1회 점검; 수집하지 않음")
    args = ap.parse_args()
    if args.retry_pending and (args.publish_only or args.no_push):
        ap.error("--retry-pending cannot be combined with --publish-only or --no-push")

    runtime = Path(args.runtime_dir).expanduser().resolve()
    runtime.mkdir(parents=True, exist_ok=True)
    lock_path = runtime / "daily-update.lock"
    status_path = runtime / "last-status.json"
    if args.publish_only or args.retry_pending:
        status_path = runtime / "last-publish-retry.json"
    started = datetime.now().astimezone().isoformat(timespec="seconds")

    with lock_path.open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            write_status(status_path, {"ok": False, "startedAt": started, "error": "ALREADY_RUNNING"})
            return 4

        try:
            if args.retry_pending:
                result = retry_saved_receipt(runtime, args.python)
                ok = result["result"] not in {"PUBLISH_RETRY_FAILED", "PUBLISH_RETRY_EXHAUSTED"}
                write_status(status_path, {"ok": ok, "startedAt": started, **result})
                return 0 if ok else 3
            if args.publish_only:
                result = publish_saved_snapshot(runtime, args.publish_only, args.python, args.no_push)
                write_status(status_path, {"ok": True, "startedAt": started, **result})
                return 0
            if not args.no_push:
                replay = retry_saved_receipt(runtime, args.python)
                if replay["result"] not in {"NO_PENDING_PUBLISH", DEPLOYMENT_PENDING}:
                    write_status(runtime / "last-publish-retry.json", {
                        "startedAt": started, **replay,
                    })
            # ① 수집 전에 항상 GitHub main 최신 코드로 맞춘다(깨끗한 main 인지도 여기서 확인).
            pulled = pull_latest_main()
            print(json.dumps({"event": "pull", **pulled}, ensure_ascii=False), flush=True)
            run([args.python, str(SCRIPT_DIR / "collect_locations.py"), "--self-test"])
            expected = expected_open_codes()
            known = master_codes()
            with tempfile.TemporaryDirectory(prefix="hilton-daily-", dir=runtime) as tmp:
                observed_tmp = Path(tmp) / "observed_locations.json"
                collected = run([
                    args.python,
                    str(SCRIPT_DIR / "collect_locations.py"),
                    "--launch",
                    "--sleep", str(args.sleep),
                    "--out", str(observed_tmp),
                ], check=False)
                if collected.returncode:
                    detail = (collected.stderr or collected.stdout or "").strip()[-2000:]
                    raise UpdateError(f"수집기 중단({collected.returncode}): {detail}")
                payload = validate_observation(observed_tmp, expected, known)
                atomic_write_json(observed_tmp, payload)

                day = str(payload["meta"]["collectedAt"])[:10]
                snapshot = runtime / "snapshots" / f"{day}.json"
                atomic_copy(observed_tmp, snapshot)
                if not args.no_push:
                    publish_receipt(runtime, day, "PENDING")
                    result = publish_saved_snapshot(runtime, day, args.python, False)
                    delivery = "PUSHED" if result["result"] == "REPLAY_PUSHED" else "NO_CHANGE"
                    publish_receipt(runtime, day, DEPLOYMENT_PENDING, commit=result["commit"], delivery=delivery)
                    write_status(status_path, {
                        "ok": True, "startedAt": started,
                        "finishedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
                        "result": delivery, "date": day, "commit": result["commit"],
                        "deploymentStatus": DEPLOYMENT_PENDING, "pulled": pulled,
                    })
                    return 0
                atomic_copy(observed_tmp, DATA / "observed_locations.json")

            run([
                args.python,
                str(SCRIPT_DIR / "build_hotel_data.py"),
                "--observed", str(DATA / "observed_locations.json"),
            ])
            validate_app_data(REPO / "hotel/data/hotels.json", expected)
            run(["git", "diff", "--check"])

            changed = changed_paths()
            allowed = set(TRACKED_OUTPUTS)
            if not changed:
                write_status(status_path, {"ok": True, "startedAt": started, "result": "NO_CHANGE",
                                           "pulled": pulled})
                return 0
            if not changed <= allowed:
                raise UpdateError(f"예상 밖 파일 변경: {sorted(map(str, changed - allowed))}")
            write_status(status_path, {
                "ok": True, "startedAt": started, "result": "VALIDATED_NO_PUSH",
                "changed": sorted(map(str, changed)), "pulled": pulled,
            })
            return 0
        except Exception as exc:
            write_status(status_path, {
                "ok": False, "startedAt": started,
                "finishedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
                "error": f"{type(exc).__name__}: {exc}",
            })
            print(f"STOPPED — {exc}", file=sys.stderr)
            return 3


if __name__ == "__main__":
    raise SystemExit(main())
