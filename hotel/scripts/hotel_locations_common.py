"""Shared hotel daily snapshot validation and local file/Git primitives."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path


SCRIPT_DIR = Path(__file__).resolve().parent
REPO = SCRIPT_DIR.parent.parent
DATA = SCRIPT_DIR / "data"
EXPECTED_PAGES = 8
TRACKED_OUTPUTS = (
    Path("hotel/data/hotels.json"),
    Path("hotel/scripts/data/hotels_points_summary.json"),
    Path("hotel/scripts/data/observed_locations.json"),
    # 2026-12-23: 초기 HTML 폴백 날짜·요약을 같은 스냅숏으로 함께 갱신한다(scripts/hotel_static_summary.py).
    Path("hotel/index.html"),
    Path("hotel/data/calendar-backup.json"),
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


def atomic_write_json(path: Path, payload: dict, *, indent: int = 1) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=path.name + ".", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=indent)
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


def cash_coverage(records) -> dict:
    with_points = [r for r in records if r.get("points")]
    read = sum(bool(r.get("cashAmount")) for r in with_points)
    return {"read": read, "eligible": len(with_points),
            "belowTarget": bool(with_points and read / len(with_points) < CASH_COVERAGE_MIN)}


def preserve_previous_cash(payload: dict, previous: dict) -> dict:
    """Keep a previously verified price with its original timestamp, never as today's price."""
    by_code = {str(r.get("code") or "").upper(): r for r in previous.get("records", [])}
    for record in payload["records"]:
        if record.get("cashAmount"):
            continue
        old = by_code.get(str(record.get("code") or "").upper(), {})
        amount, currency = old.get("cashAmount"), old.get("cashCurrency")
        at = old.get("cashObservedAt") or old.get("observedAt")
        if type(amount) is not int or amount <= 0 or not currency or not at:
            continue
        try:
            if datetime.fromisoformat(at) >= datetime.fromisoformat(record["observedAt"]):
                continue
        except (ValueError, TypeError):
            continue
        candidate = {**record, "cashAmount": amount}
        if find_cash_point_collisions([candidate]):
            continue
        record.update(cashAmount=amount, cashCurrency=currency, cashBasis=old.get("cashBasis"),
                      cashObservedAt=at, cashCarriedForward=True)
    return payload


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
    payload["meta"]["cashCoverage"] = cash_coverage(records)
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
    atomic_write_json(path, result, indent=2)
