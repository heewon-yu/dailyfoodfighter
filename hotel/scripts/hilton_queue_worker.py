#!/usr/bin/env python3
"""힐튼 웹큐 워커 — `/hotel/` 월별 달력 요청 1건씩 수집·적재 (집 아이맥)

마일지도(대한항공) 웹큐 워커와 **같은 브라우저를 쓰되 동시에 돌지 않는다.**
2026-12-02 유희원 님 지시: "마일지도 큐 우선, 마일지도 pending 0 이거나 30분 쿨다운/휴지 중일 때만
힐튼 큐를 1건씩" 처리한다.

한 바퀴
  1) **마일지도 상태 확인** — 아래 셋 중 하나면 힐튼 차례다.
       a) `/api/air/worker-status` 의 pending·processing 이 모두 0
       b) 마일지도 로컬 런타임에 `daily-not-before.json`(25건마다 30분 휴지) 또는
          `schedule-ledger.json` 의 not_before 가 미래 → 지금은 크롤하지 않는 시간
       c) 마일지도 워커가 상태를 못 알려 주더라도(b)가 확인되면 진행
     그 밖(대기 있음 + 휴지 아님)에는 **아무것도 하지 않고 쉰다**(마일지도 우선).
  2) 마일지도의 `schedule.lock` 이 존재하면 **그 잠금을 빌려** 힐튼 크롤을 하는 동안
     09:05 증분·큐가 같은 브라우저를 동시에 건드리지 않게 한다(없으면 잠그지 않는다).
  3) `GET /api/hotel/refresh-queue` 로 pending 1건을 가져온다.
  4) 이미 24시간 안에 확인된 건이면 브라우저를 열지 않고 done 보고.
  5) `hilton_calendar_collector.collect_month` 로 그 호텔·월을 읽어 `POST /api/hotel/ingest`.
  6) `POST /api/hotel/refresh-queue` 로 done/failed 보고(실패는 서버가 최대 3회 재시도).
  7) 403·429·캡차는 **힐튼 전용** 30분 쿨다운(`.runtime/hilton-cooldown.json`)을 남기고 멈춘다.
     마일지도의 쿨다운·잠금 파일은 절대 건드리지 않는다.

사용
    python3 hotel/scripts/hilton_queue_worker.py --once --dry-run     # 상태·대기만 확인(네트워크 읽기만)
    python3 hotel/scripts/hilton_queue_worker.py --once               # 1건 처리
    python3 hotel/scripts/hilton_queue_worker.py                      # 상주(launchd)
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import hilton_calendar_collector as collector  # noqa: E402

KST = timezone(timedelta(hours=9))
RUNTIME = HERE / ".runtime"
COOLDOWN_FILE = RUNTIME / "hilton-cooldown.json"
LOCK_FILE = RUNTIME / "hilton-worker.lock"
STATUS_LOG = RUNTIME / "hilton-worker-status.json"
# 수집기 코드 파일의 mtime — 바뀌면 워커가 스스로 재시작한다(깃허브 푸시만으로 반영).
CODE_FILE = Path(collector.__file__).resolve()
CODE_MTIME = CODE_FILE.stat().st_mtime if CODE_FILE.exists() else 0.0
RESTART_MARGIN_SECONDS = 1.0

API_BASE = os.environ.get("HILTON_API_BASE", "https://dailyfoodfighter.com/api/hotel")
AIR_STATUS_URL = os.environ.get("MILEMAP_STATUS_URL", "https://dailyfoodfighter.com/api/air/worker-status")
CDP = os.environ.get("HILTON_CDP", "http://127.0.0.1:9223")
COOLDOWN_SECONDS = 30 * 60
DEFAULT_IDLE_SECONDS = 120
BROWSER_UA = collector.BROWSER_UA

# 마일지도 로컬 런타임 후보 — 설치 경로가 달라도 하나는 잡힌다.
MILEMAP_RUNTIME_CANDIDATES = (
    Path.home() / "milemap-automation/scripts/live_dom_collector/.runtime",
    Path.home() / "milemap-collector/scripts/live_dom_collector/.runtime",
    Path.home() / "milemap/scripts/live_dom_collector/.runtime",
)


def now_kst() -> datetime:
    return datetime.now(KST).replace(microsecond=0)


def log(message: str) -> None:
    print(f"[{now_kst().strftime('%H:%M:%S')}] {message}", flush=True)


# ─────────────────────────────────────────────────────── 힐튼 전용 쿨다운/잠금
def cooldown_until() -> datetime | None:
    """힐튼 쿨다운 종료 시각. 없거나 지났으면 None."""
    try:
        payload = json.loads(COOLDOWN_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    try:
        moment = datetime.fromisoformat(str(payload.get("not_before")))
    except (TypeError, ValueError):
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=KST)
    return moment if moment > now_kst() else None


def write_cooldown(reason: str, seconds: int = COOLDOWN_SECONDS) -> str:
    """403·429·캡차 — 마일지도와 분리된 힐튼 전용 30분 쿨다운을 남긴다."""
    not_before = (now_kst() + timedelta(seconds=seconds)).isoformat()
    RUNTIME.mkdir(parents=True, exist_ok=True)
    collector_payload = {"not_before": not_before, "reason": str(reason)[:200],
                         "at": now_kst().isoformat(), "channel": "hilton"}
    temp = COOLDOWN_FILE.with_suffix(".json.tmp")
    temp.write_text(json.dumps(collector_payload, ensure_ascii=False, indent=1), encoding="utf-8")
    temp.replace(COOLDOWN_FILE)
    return not_before


def clear_cooldown() -> None:
    try:
        COOLDOWN_FILE.unlink()
    except OSError:
        pass


@contextmanager
def borrow_schedule_lock(paths, wait_seconds: int = 120):
    """마일지도의 schedule.lock 을 빌려 같은 브라우저를 동시에 쓰지 않게 한다.

    잠금 파일이 하나도 없으면(마일지도 미설치) 아무것도 잠그지 않고 진행한다.
    잠금을 잡지 못하면(지금 마일지도가 크롤 중) `False` 를 내보내 이번 차례를 건너뛴다.
    """
    handle = None
    for candidate in paths:
        try:
            if pathlib.Path(candidate).is_file():
                handle = open(candidate, "a")
                break
        except OSError:
            continue
    if handle is None:
        yield True
        return
    deadline = time.monotonic() + max(0, wait_seconds)
    acquired = False
    try:
        while True:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                acquired = True
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    break
                time.sleep(5)
        yield acquired
    finally:
        if acquired:
            try:
                fcntl.flock(handle, fcntl.LOCK_UN)
            except OSError:
                pass
        handle.close()


# ─────────────────────────────────────────────────────────── 마일지도 우선 확인
def cdp_ready(url: str, timeout: float = 2.0) -> bool:
    """전용 Chrome(CDP)이 응답하는지 — 마일지도가 쓰는 같은 브라우저를 재사용한다."""
    try:
        with urllib.request.urlopen(url.rstrip("/") + "/json/version", timeout=timeout) as response:
            json.load(response)
        return True
    except Exception:
        return False


def ensure_chrome(url: str, log=log, wait_seconds: int = 30) -> bool:
    """재부팅 뒤 Chrome 이 없으면 한 번 띄워 본다(마일지도와 같은 프로필·포트)."""
    if cdp_ready(url):
        return True
    if sys.platform != "darwin":
        log("  BROWSER Chrome 응답 없음 — macOS 가 아니라 자동 시작을 건너뜀")
        return False
    port = urllib.parse.urlsplit(url).port or 9223
    profile = os.environ.get("HILTON_CHROME_PROFILE") or str(Path.home() / ".milemap-chrome-stable")
    log(f"  BROWSER 전용 Chrome 시작(port {port}, profile {profile})")
    try:
        subprocess.run(["open", "-na", "Google Chrome", "--args",
                        f"--remote-debugging-port={port}", "--remote-debugging-address=127.0.0.1",
                        f"--user-data-dir={profile}"], check=False,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError) as exc:
        log(f"  BROWSER 시작 실패 {type(exc).__name__}")
        return False
    deadline = time.monotonic() + max(5, wait_seconds)
    while time.monotonic() < deadline:
        if cdp_ready(url):
            log("  BROWSER 준비됨")
            return True
        time.sleep(1)
    return False


def read_json(path) -> dict:
    try:
        value = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def code_changed(mtime: float | None = None, margin: float = RESTART_MARGIN_SECONDS) -> bool:
    """수집기 코드가 임포트 뒤에 바뀌었는지 — 5분 pull 로 파일만 갱신되고 프로세스가

    옛 코드를 들고 도는 일을 막는다(2026-12-02 유희원 님: "깃허브로 명령 줘서 못함?").
    """
    try:
        current = CODE_FILE.stat().st_mtime
    except OSError:
        return False
    return current > (mtime if mtime is not None else CODE_MTIME) + margin


def restart_for_new_code(log=log) -> None:
    """새 코드로 자기 자신을 다시 실행한다(launchd KeepAlive 가 같은 프로세스를 이어받는다)."""
    log(f"  RELOAD {CODE_FILE.name} 변경 감지 — 워커 재시작")
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    except Exception:
        pass
    os.execv(sys.executable, [sys.executable, *sys.argv])


def milemap_runtime() -> Path | None:
    for candidate in MILEMAP_RUNTIME_CANDIDATES:
        if candidate.is_dir():
            return candidate
    env = os.environ.get("MILEMAP_RUNTIME")
    if env and Path(env).is_dir():
        return Path(env)
    return None


def milemap_rest_until(runtime: Path | None) -> datetime | None:
    """마일지도가 스스로 쉬는 중인지 — 25건마다 30분 휴지·예약 원장의 not_before."""
    if runtime is None:
        return None
    latest = None
    for name in ("daily-not-before.json", "schedule-ledger.json"):
        value = read_json(runtime / name).get("not_before")
        if not value:
            continue
        try:
            moment = datetime.fromisoformat(str(value))
        except (TypeError, ValueError):
            continue
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=KST)
        if moment > now_kst() and (latest is None or moment > latest):
            latest = moment
    return latest


def milemap_status(url: str = AIR_STATUS_URL, timeout: int = 12) -> dict | None:
    """마일지도 워커 상태(공개 GET). 실패하면 None."""
    status, payload = collector.http_json(url, None, None, timeout=timeout, retries=1)
    if status != 200 or not payload.get("ok"):
        return None
    return payload


def milemap_blocked(status: dict | None) -> bool:
    """마일지도에 아직 할 일이 있는지(pending·processing > 0)."""
    if not status:
        return False
    pending = status.get("pending")
    processing = status.get("processing")
    return bool((isinstance(pending, int) and pending > 0) or
                (isinstance(processing, int) and processing > 0))


def hilton_turn(status: dict | None, rest_until: datetime | None) -> tuple[bool, str]:
    """힐튼 큐를 처리해도 되는지 판단한다. (가능?, 사유)"""
    if rest_until is not None:
        return True, f"MILEMAP_RESTING until {rest_until.isoformat(timespec='seconds')}"
    if status is None:
        return False, "MILEMAP_STATUS_UNAVAILABLE"
    if milemap_blocked(status):
        return False, (f"MILEMAP_BUSY pending={status.get('pending')} "
                       f"processing={status.get('processing')}")
    return True, f"MILEMAP_IDLE pending={status.get('pending', 0)}"


# ───────────────────────────────────────────────────────────── 큐 인출·보고
def queue_url(path: str = "") -> str:
    return API_BASE.rstrip("/") + "/refresh-queue" + path


def claim(token: str) -> tuple[int, dict]:
    return collector.http_json(queue_url(), None, token)


def peek(token: str, limit: int = 5) -> tuple[int, dict]:
    return collector.http_json(queue_url(f"?peek=1&limit={limit}"), None, token)


def report(token: str, item_id: int, status: str, reason: str | None = None,
           note: str | None = None) -> tuple[int, dict]:
    body = {"id": int(item_id), "status": status}
    if reason:
        body["reason"] = str(reason)[:300]
    if note:
        body["note"] = str(note)[:300]
    return collector.http_json(queue_url(), body, token)


def post_status(token: str | None, state: str, reason: str | None = None,
                detail: str | None = None, pending: int | None = None,
                processing: int | None = None) -> int | None:
    """워커 상태 보고(실패해도 워커를 막지 않는다)."""
    if not token:
        return None
    body = {"state": state, "protocol": 1}
    if reason:
        body["reason"] = str(reason)[:120]
    if detail:
        body["detail"] = str(detail)[:300]
    if isinstance(pending, int):
        body["pending"] = pending
    if isinstance(processing, int):
        body["processing"] = processing
    status, _ = collector.http_json(API_BASE.rstrip("/") + "/worker-status", body, token,
                                    timeout=12, retries=1)
    try:
        RUNTIME.mkdir(parents=True, exist_ok=True)
        STATUS_LOG.write_text(json.dumps({"at": now_kst().isoformat(), "state": state,
                                          "reason": body.get("reason"), "http": status},
                                         ensure_ascii=False), encoding="utf-8")
    except OSError:
        pass
    return status


# ───────────────────────────────────────────────────────────── 한 건 처리
def handle_item(item: dict, fresh: dict | None, token: str, args, schedule_paths) -> dict:
    """큐 1건 → {'status':'ok|failed|blocked', 'reason':…}. 수집·적재·보고까지."""
    hotel = str(item.get("hotelCode") or "").upper()
    month = str(item.get("month") or "")
    adults = int(item.get("adults") or 2)
    label = f"{hotel} {month} (성인 {adults})"

    if isinstance(fresh, dict) and fresh.get("fresh") is True:
        log(f"  FRESH {label} — 24시간 안에 확인됨({fresh.get('hours')}시간 전) · 브라우저 생략")
        status, _ = report(token, item["id"], "done",
                           note=f"skipped_fresh collected_at={fresh.get('collected_at')}")
        return {"status": "ok" if status == 200 else "failed",
                "reason": None if status == 200 else f"QUEUE_REPORT_{status}"}

    log(f"  COLLECT {label} — 1건 수집 시작")
    with borrow_schedule_lock(schedule_paths, wait_seconds=int(args.lock_wait_seconds)) as borrowed:
        if not borrowed:
            log("  WAIT milemap schedule.lock 사용 중 — 이번 건은 다음 차례로")
            return {"status": "deferred", "reason": "MILEMAP_LOCK_BUSY"}
        if not ensure_chrome(args.attach, log):
            report(token, item["id"], "failed", reason="CHROME_NOT_READY")
            return {"status": "failed", "reason": "CHROME_NOT_READY"}
        result = collector.collect_and_ingest(
            hotel, month, adults, args.attach, token, args.api_base,
            dry_run=args.dry_run, timeout_ms=args.timeout_ms,
            json_out=str(RUNTIME / "runs" / f"{now_kst().strftime('%Y%m%d-%H%M%S')}-{hotel}-{month}.json"),
            log=log)

    if result.get("status") == "ok":
        meta = result.get("meta") or {}
        note = (f"days={result.get('days')} standard={meta.get('standard')} "
                f"premium={meta.get('premium')} soldOut={meta.get('soldOut')} "
                f"cur={meta.get('cashCurrency') or '-'} fx={meta.get('fxRate')}")
        if meta.get("cashGuard"):
            note += f" guard={meta.get('cashGuard')}({meta.get('cashDropped')})"
        log(f"  INGEST ok {label} — {note}")
        if args.dry_run:
            return {"status": "ok", "reason": "DRY_RUN", "report": result}
        status, _ = report(token, item["id"], "done", note=note)
        if status != 200:
            return {"status": "failed", "reason": f"QUEUE_REPORT_{status}"}
        return {"status": "ok", "reason": None, "report": result}

    reason = str(result.get("reason") or "COLLECT_FAILED")
    log(f"  FAIL {label} — {reason} {result.get('detail') or ''}")
    status, payload = report(token, item["id"], "failed", reason=reason,
                             note=str(result.get("detail") or "")[:200] or None)
    if result.get("blocked"):
        return {"status": "blocked", "reason": reason, "detail": result.get("detail")}
    if status != 200:
        return {"status": "failed", "reason": f"QUEUE_REPORT_{status}"}
    return {"status": "failed", "reason": reason,
            "requeued": bool(payload.get("requeued"))}


def run_round(token: str, args) -> dict:
    """한 차례: 마일지도 확인 → (가능하면) 힐튼 1건."""
    runtime = milemap_runtime()
    rest_until = milemap_rest_until(runtime)
    status = milemap_status()
    allowed, why = hilton_turn(status, rest_until)
    if not allowed:
        log(f"  WAIT {why} — 마일지도 우선, 힐튼은 쉰다")
        post_status(token, "running", reason=why)
        return {"status": "waited", "reason": why}

    schedule_paths = [runtime / "schedule.lock"] if runtime else []

    code, payload = claim(token)
    if code in (401, 403):
        log(f"STOP: 큐 인증 실패(HTTP {code}) — 토큰 파일 확인")
        post_status(token, "stopped", reason=f"QUEUE_AUTH_{code}")
        return {"status": "stop", "reason": f"QUEUE_AUTH_{code}"}
    if code != 200:
        log(f"  QUEUE HTTP {code} {payload.get('error') or ''}")
        return {"status": "failed", "reason": f"QUEUE_HTTP_{code}"}

    item = payload.get("item")
    counts = payload.get("counts") or {}
    if not item:
        log(f"  IDLE 힐튼 대기 0건 (pending {counts.get('pending', 0)}) — {why}")
        post_status(token, "running", pending=counts.get("pending"),
                    processing=counts.get("processing"))
        return {"status": "idle", "reason": why}

    log(f"  CLAIM #{item.get('id')} {item.get('hotelCode')} {item.get('month')} "
        f"(재시도 {item.get('retryCount', 0)}) · {why}")
    outcome = handle_item(item, payload.get("fresh"), token, args, schedule_paths)

    if outcome["status"] == "blocked":
        not_before = write_cooldown(outcome["reason"])
        log(f"STOP: {outcome['reason']} — 힐튼 30분 쿨다운 until {not_before}(마일지도와 분리)")
        post_status(token, "stopped", reason=outcome["reason"],
                    detail=outcome.get("detail"))
        return {"status": "cooldown", "reason": outcome["reason"], "not_before": not_before}

    if outcome["status"] == "deferred":
        # 잠금을 못 잡았다 — 큐는 processing 인 채로 두면 30분 뒤 자동 복구된다.
        return outcome

    post_status(token, "running", pending=counts.get("pending"),
                processing=counts.get("processing"))
    return outcome


def main(argv: list[str] | None = None) -> int:
    global COOLDOWN_SECONDS
    parser = argparse.ArgumentParser(description="힐튼 웹큐 워커(월별 달력 · 아이맥)")
    parser.add_argument("--once", action="store_true", help="한 차례만 실행")
    parser.add_argument("--max-items", type=int, default=0, help="이번 실행에서 처리할 최대 건수(0=무제한)")
    parser.add_argument("--dry-run", action="store_true", help="상태만 확인(업로드 없이 수집)")
    parser.add_argument("--attach", default=CDP, help="Chrome CDP 주소")
    parser.add_argument("--api-base", default=API_BASE)
    parser.add_argument("--token-file", default=None)
    parser.add_argument("--idle-seconds", type=int, default=DEFAULT_IDLE_SECONDS)
    parser.add_argument("--cooldown-seconds", type=int, default=COOLDOWN_SECONDS)
    parser.add_argument("--timeout-ms", type=int, default=60000)
    parser.add_argument("--lock-wait-seconds", type=int, default=120)
    parser.add_argument("--peek", action="store_true", help="대기 목록만 출력")
    parser.add_argument("--no-self-restart", action="store_true",
                        help="수집기 코드가 바뀌어도 재시작하지 않는다(시험용)")
    args = parser.parse_args(argv)

    COOLDOWN_SECONDS = max(60, int(args.cooldown_seconds))

    token = collector.read_token(args.token_file)

    if args.peek:
        if not token:
            print("STOP: 토큰 없음(HILTON_INGEST_TOKEN · ~/.config/milemap/air-ingest-token)", file=sys.stderr)
            return 3
        code, payload = peek(token, 10)
        print(json.dumps({"http": code, **payload}, ensure_ascii=False, indent=1))
        return 0 if code == 200 else 1

    runtime = milemap_runtime()
    rest_until = milemap_rest_until(runtime)
    status = milemap_status()
    allowed, why = hilton_turn(status, rest_until)

    if args.dry_run:
        print(json.dumps({
            "mode": "dry-run",
            "milemap": {"runtime": str(runtime) if runtime else None,
                        "status": status, "rest_until": rest_until.isoformat() if rest_until else None,
                        "turn": allowed, "why": why},
            "hilton": {"api": args.api_base, "attach": args.attach,
                       "cooldown_until": cooldown_until().isoformat() if cooldown_until() else None,
                       "token": "present" if token else "missing"},
            "network_writes": 0
        }, ensure_ascii=False, indent=1))
        return 0

    if not token:
        print("STOP: HILTON_INGEST_TOKEN / AIR_INGEST_TOKEN 토큰을 찾지 못했다", file=sys.stderr)
        return 3

    RUNTIME.mkdir(parents=True, exist_ok=True)
    with open(LOCK_FILE, "a") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("STOP: RUN_ALREADY_ACTIVE — 다른 힐튼 워커가 돌고 있다", file=sys.stderr)
            return 3

        processed = 0
        while True:
            if not args.no_self_restart and code_changed():
                restart_for_new_code()
            until = cooldown_until()
            if until is not None:
                remaining = max(1, int((until - now_kst()).total_seconds()))
                if args.once:
                    log(f"COOLDOWN 힐튼 30분 쿨다운 — until {until.isoformat(timespec='seconds')}")
                    return 0
                log(f"COOLDOWN 힐튼 쿨다운 남은 {remaining}초 — until {until.isoformat(timespec='seconds')}")
                time.sleep(min(300, remaining))
                continue

            result = run_round(token, args)
            state = result.get("status")
            if state in ("stop", "cooldown"):
                print(json.dumps(result, ensure_ascii=False))
                if state == "cooldown":
                    if args.once:
                        return 0
                    time.sleep(min(300, COOLDOWN_SECONDS))
                    continue
                return 3
            if state in ("ok", "failed"):
                processed += 1
            if args.once:
                print(json.dumps(result, ensure_ascii=False))
                return 0
            if args.max_items and processed >= args.max_items:
                return 0
            time.sleep(max(10, int(args.idle_seconds)))


if __name__ == "__main__":
    sys.exit(main())
