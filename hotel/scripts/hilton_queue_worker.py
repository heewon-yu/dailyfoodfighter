#!/usr/bin/env python3
"""힐튼 웹큐 워커 — `/hotel/` 월별 달력 요청 1건씩 수집·적재 (집 아이맥)

2026-12-02 유희원 님 지시: **마일지도와 완전히 독립해서 동시에 돈다.**
마일지도가 크롤 중이든 휴지 중이든 상관하지 않고, 힐튼 큐에 요청이 있으면 바로 처리한다.
(예전의 `MILEMAP_BUSY` 대기·`schedule.lock` 차용은 없앴다. 브라우저 프로필도
 `~/.hilton-chrome-stable` 로 분리해 두 워커가 같은 Chrome 세션을 공유하지 않는다.)

2026-12-02 추가 지시: **CDP 포트도 분리한다.** 마일지도 Chrome 이 `9223` 을 쓰므로
힐튼 기본 포트를 `9224` 로 올렸다. 두 워커가 같은 시각에 돌아도 포트를 다투지 않는다.
(`HILTON_CDP` 환경변수를 주면 그 값이 항상 우선한다.)

한 바퀴
  1) `GET /api/hotel/refresh-queue` 로 pending 1건을 가져온다.
  2) 이미 12시간 안에 확인된 건이면 브라우저를 열지 않고 done 보고.
  3) `hilton_calendar_collector.collect_month` 로 그 호텔·월을 읽어 `POST /api/hotel/ingest`.
  4) `POST /api/hotel/refresh-queue` 로 done/failed 보고(실패는 서버가 최대 3회 재시도).
  5) 403·429·캡차는 **힐튼 전용** 30분 쿨다운(`.runtime/hilton-cooldown.json`)을 남기고 멈춘다.
     마일지도의 쿨다운·잠금 파일은 절대 건드리지 않는다.
  6) 수집기·워커 코드가 바뀌면 스스로 재시작한다(깃허브 푸시만으로 5분 내 반영).

사용
    python3 hotel/scripts/hilton_queue_worker.py --once --dry-run     # 상태·대기만 확인(네트워크 쓰기 없음)
    python3 hotel/scripts/hilton_queue_worker.py --once               # 1건 처리
    python3 hotel/scripts/hilton_queue_worker.py                      # 상주(launchd)
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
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
D1_PAUSE_FILE = RUNTIME / "hilton-d1-queue-pause.json"
IDLE_HEARTBEAT_SECONDS = 300
_last_idle_heartbeat = None
CDP_RECOVERY_FILE = RUNTIME / "hilton-cdp-recovery.json"
CDP_RECOVERY_LIMIT = 3
# 수집기·워커 코드 파일의 mtime — 바뀌면 워커가 스스로 재시작한다(깃허브 푸시만으로 반영).
CODE_FILE = Path(collector.__file__).resolve()
WORKER_FILE = Path(__file__).resolve()
CODE_MTIME = CODE_FILE.stat().st_mtime if CODE_FILE.exists() else 0.0
WORKER_MTIME = WORKER_FILE.stat().st_mtime if WORKER_FILE.exists() else 0.0
RESTART_MARGIN_SECONDS = 1.0

API_BASE = os.environ.get("HILTON_API_BASE", "https://dailyfoodfighter.com/api/hotel")
# 힐튼 전용 CDP 포트 — 마일지도(9223)와 겹치지 않게 9224 를 기본값으로 쓴다.
# (기존 9223 Chrome/plist 로 돌던 아이맥은 새 코드 pull 시 자동 재시작되며 9224 로 뜬다.)
DEFAULT_CDP_PORT = 9224


def cdp_url(env=None) -> str:
    """CDP 주소 — `HILTON_CDP` 환경변수가 있으면 항상 그 값이 이기고, 없으면 9224."""
    env = os.environ if env is None else env
    return env.get("HILTON_CDP") or f"http://127.0.0.1:{DEFAULT_CDP_PORT}"


CDP = cdp_url()
# 힐튼 전용 Chrome 프로필 — 마일지도(~/.milemap-chrome-stable)와 같은 세션을 쓰지 않는다.
DEFAULT_PROFILE = Path.home() / ".hilton-chrome-stable"
COOLDOWN_SECONDS = 30 * 60
DEFAULT_IDLE_SECONDS = 120
BROWSER_UA = collector.BROWSER_UA


def now_kst() -> datetime:
    return datetime.now(KST).replace(microsecond=0)


def log(message: str) -> None:
    print(f"[{now_kst().strftime('%H:%M:%S')}] {message}", flush=True)


# ─────────────────────────────────────────────────────── 힐튼 전용 쿨다운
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


# ─────────────────────────────────────────────────────────── 전용 Chrome
def chrome_profile() -> str:
    """힐튼 전용 Chrome 프로필 — HILTON_CHROME_PROFILE 이 있으면 그쪽이 우선."""
    return os.environ.get("HILTON_CHROME_PROFILE") or str(DEFAULT_PROFILE)


def cdp_ready(url: str, timeout: float = 2.0) -> bool:
    """전용 Chrome(CDP)이 응답하는지 — 힐튼 워커만 쓰는 브라우저 세션."""
    try:
        with urllib.request.urlopen(url.rstrip("/") + "/json/version", timeout=timeout) as response:
            json.load(response)
        return True
    except Exception:
        return False


def ensure_chrome(url: str, log=log, wait_seconds: int = 30) -> bool:
    """재부팅 뒤 Chrome 이 없으면 한 번 띄워 본다(힐튼 전용 프로필·포트)."""
    if cdp_ready(url):
        return True
    if sys.platform != "darwin":
        log("  BROWSER Chrome 응답 없음 — macOS 가 아니라 자동 시작을 건너뜀")
        return False
    port = urllib.parse.urlsplit(url).port or DEFAULT_CDP_PORT
    profile = chrome_profile()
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


def _write_runtime_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    temp.replace(path)


def cdp_connect_failure(reason: str | None, detail: str | None) -> bool:
    """HTTP 200과 구분되는 실제 Playwright CDP 연결 Timeout만 복구 대상으로 삼는다."""
    text = f"{reason or ''} {detail or ''}".lower()
    return "connect_over_cdp" in text and "timeout" in text


def clear_cdp_recovery() -> None:
    """실제 수집·INGEST 성공 뒤에만 동일 장애의 복구 횟수를 초기화한다."""
    try:
        CDP_RECOVERY_FILE.unlink()
    except OSError:
        pass


def restart_hotel_chrome(url: str, log=log, wait_seconds: int = 30) -> dict:
    """힐튼 프로필 Chrome만 종료·재기동한다. 항공 Chrome/워커에는 손대지 않는다."""
    try:
        state = json.loads(CDP_RECOVERY_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        state = {}
    attempts = int(state.get("attempts") or 0)
    if attempts >= CDP_RECOVERY_LIMIT:
        state.update(status="MANUAL_REQUIRED", updated_at=now_kst().isoformat())
        _write_runtime_json(CDP_RECOVERY_FILE, state)
        log(f"  CDP RECOVERY 자동 복구 {attempts}회 실패 — 수동 확인 필요")
        return {"status": "MANUAL_REQUIRED", "attempts": attempts}

    attempts += 1
    state = {"status": "RECOVERING", "attempts": attempts,
             "started_at": now_kst().isoformat(), "profile": chrome_profile(), "cdp": url}
    _write_runtime_json(CDP_RECOVERY_FILE, state)
    if sys.platform != "darwin":
        state.update(status="UNSUPPORTED_PLATFORM", updated_at=now_kst().isoformat())
        _write_runtime_json(CDP_RECOVERY_FILE, state)
        return state

    # 전용 user-data-dir 인자가 있는 Chrome만 TERM한다. 포트만으로 다른 Chrome을 종료하지 않는다.
    pattern = f"--user-data-dir={chrome_profile()}"
    stopped = subprocess.run(["pkill", "-TERM", "-f", pattern], check=False,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if stopped.returncode not in (0, 1):
        state.update(status="TERMINATE_FAILED", updated_at=now_kst().isoformat())
        _write_runtime_json(CDP_RECOVERY_FILE, state)
        return state
    deadline = time.monotonic() + 10
    while cdp_ready(url) and time.monotonic() < deadline:
        time.sleep(1)
    if cdp_ready(url):
        state.update(status="MANUAL_REQUIRED", reason="HILTON_CHROME_STILL_RESPONDING",
                     updated_at=now_kst().isoformat())
        _write_runtime_json(CDP_RECOVERY_FILE, state)
        return state
    ready = ensure_chrome(url, log=log, wait_seconds=wait_seconds)
    state.update(status="BROWSER_RESTARTED" if ready else "RESTART_FAILED",
                 browser_ready=ready, updated_at=now_kst().isoformat())
    _write_runtime_json(CDP_RECOVERY_FILE, state)
    return state


def _mtime_changed(path: Path, baseline: float, margin: float) -> bool:
    try:
        return path.stat().st_mtime > baseline + margin
    except OSError:
        return False


def code_changed(code_mtime: float | None = None, worker_mtime: float | None = None,
                 margin: float = RESTART_MARGIN_SECONDS) -> bool:
    """수집기 또는 워커 코드가 임포트 뒤에 바뀌었는지 — 5분 pull 로 파일만 갱신되고

    프로세스가 옛 코드를 들고 도는 일을 막는다(2026-12-02 유희원 님: "깃허브로 명령 줘서 못함?").
    """
    return (_mtime_changed(CODE_FILE, CODE_MTIME if code_mtime is None else code_mtime, margin) or
            _mtime_changed(WORKER_FILE, WORKER_MTIME if worker_mtime is None else worker_mtime, margin))


def restart_for_new_code(log=log) -> None:
    """새 코드로 자기 자신을 다시 실행한다(launchd KeepAlive 가 같은 프로세스를 이어받는다)."""
    changed = WORKER_FILE.name if _mtime_changed(
        WORKER_FILE, WORKER_MTIME, RESTART_MARGIN_SECONDS) else CODE_FILE.name
    log(f"  RELOAD {changed} 변경 감지 — 워커 재시작")
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    except Exception:
        pass
    os.execv(sys.executable, [sys.executable, *sys.argv])


# ───────────────────────────────────────────────────────────── 큐 인출·보고
def queue_url(path: str = "") -> str:
    return API_BASE.rstrip("/") + "/refresh-queue" + path


def claim(token: str) -> tuple[int, dict]:
    # The main loop owns retries; do not send three requests per failed poll.
    return collector.http_json(queue_url(), None, token, retries=0)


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
def handle_item(item: dict, fresh: dict | None, token: str, args) -> dict:
    """큐 1건 → {'status':'ok|failed|blocked', 'reason':…}. 수집·적재·보고까지."""
    hotel = str(item.get("hotelCode") or "").upper()
    month = str(item.get("month") or "")
    adults = int(item.get("adults") or 2)
    label = f"{hotel} {month} (성인 {adults})"

    if isinstance(fresh, dict) and fresh.get("fresh") is True:
        log(f"  FRESH {label} — 12시간 안에 확인됨({fresh.get('hours')}시간 전) · 브라우저 생략")
        status, _ = report(token, item["id"], "done",
                           note=f"skipped_fresh collected_at={fresh.get('collected_at')}")
        return {"status": "ok" if status == 200 else "failed",
                "reason": None if status == 200 else f"QUEUE_REPORT_{status}"}

    # One durable receipt path per queue id. A recovered claim replays the
    # original collected observation without a new browser request.
    path = RUNTIME / "runs" / f"queue-{int(item['id'])}-{hotel}-{month}-{adults}.json"
    from hotel_calendar_backup import normalize, read_json, stamp
    saved = read_json(path) if not args.dry_run else None
    valid = normalize(saved)
    if (valid and valid["hotelCode"] == hotel and valid["month"] == month and valid["adults"] == adults
            and now_kst() - stamp(valid["observedAt"]) < timedelta(hours=48)):
        log(f"  REPLAY {label} — 저장된 원본 시각 {valid['observedAt']}")
        status, payload = collector.post_ingest(hotel, month, adults, saved["days"], token,
                                               args.api_base, observed_at=saved["observedAt"])
        result = {"status":"ok" if status == 200 and payload.get("ok") else "failed",
                  "reason":None if status == 200 and payload.get("ok") else f"INGEST_HTTP_{status}",
                  "detail":" ".join(str(payload.get(k) or "") for k in ("error","detail","message"))[:500],
                  "blocked":status in (401,403), "days":len(saved["days"]), "meta":saved.get("meta"),
                  "json_out":str(path), "ingest_http":status}
    else:
        log(f"  COLLECT {label} — 1건 수집 시작")
        if not ensure_chrome(args.attach, log):
            report(token, item["id"], "failed", reason="CHROME_NOT_READY")
            return {"status": "failed", "reason": "CHROME_NOT_READY"}
        result = collector.collect_and_ingest(
            hotel, month, adults, args.attach, token, args.api_base,
            dry_run=args.dry_run, timeout_ms=args.timeout_ms,
            json_out=None if args.dry_run else str(path),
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
        clear_cdp_recovery()
        return {"status": "ok", "reason": None, "report": result}

    reason = str(result.get("reason") or "COLLECT_FAILED")
    if reason.startswith("INGEST_HTTP_") and re.search(
            r"d1_daily_(quota|read_limit|write_limit)|daily row (read|write) limit",
            str(result.get("detail") or ""), re.I):
        # No failed report/retry storm on exhausted D1. Stale claim recovery
        # will reclaim this id after the reset and replay the saved payload.
        now = datetime.now(timezone.utc)
        retry_at = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        write_d1_pause(retry_at)
        return {"status":"quota_wait","reason":"D1_DAILY_QUOTA","retry_at":retry_at.isoformat()}
    log(f"  FAIL {label} — {reason} {result.get('detail') or ''}")
    status, payload = report(token, item["id"], "failed", reason=reason,
                             note=str(result.get("detail") or "")[:200] or None)
    if result.get("blocked"):
        return {"status": "blocked", "reason": reason, "detail": result.get("detail")}
    if status != 200:
        return {"status": "failed", "reason": f"QUEUE_REPORT_{status}"}
    outcome = {"status": "failed", "reason": reason,
               "requeued": bool(payload.get("requeued"))}
    # 현재 요청의 failed 보고가 서버에 확정된 뒤에만 브라우저를 복구한다.
    # 실제 수집 경로에서 나온 CDP Timeout을 신호로 쓰므로 정상 Chrome에 별도 probe를 반복하지 않는다.
    if cdp_connect_failure(reason, result.get("detail")):
        outcome["cdp_recovery"] = restart_hotel_chrome(args.attach, log=log)
    return outcome


def idle_heartbeat_due(monotonic_now: float) -> bool:
    return _last_idle_heartbeat is None or monotonic_now - _last_idle_heartbeat >= IDLE_HEARTBEAT_SECONDS


def retry_at_utc(payload: dict) -> datetime | None:
    if payload.get("error") != "d1_daily_quota":
        return None
    try:
        raw = datetime.fromisoformat(str(payload.get("retry_at", "")).replace("Z", "+00:00"))
        now = datetime.now(timezone.utc)
        return raw if raw.tzinfo is not None and now < raw <= now + timedelta(days=1) else None
    except (ValueError, TypeError):
        return None


def write_d1_pause(retry_at: datetime) -> None:
    # Keep the confirmed quota pause across launchd or code reloads.
    try:
        tmp = D1_PAUSE_FILE.with_suffix(".tmp")
        tmp.write_text(retry_at.isoformat(), encoding="utf-8")
        tmp.replace(D1_PAUSE_FILE)
    except OSError:
        pass


def d1_pause_remaining() -> int:
    try:
        retry_at = datetime.fromisoformat(D1_PAUSE_FILE.read_text(encoding="utf-8"))
        remaining = (retry_at - datetime.now(timezone.utc)).total_seconds()
        return min(86400, max(0, int(remaining + 0.999)))
    except (OSError, ValueError, TypeError):
        return 0


def retry_delay(failures: int) -> int:
    return min(300, 60 * (2 ** min(3, max(0, failures - 1))))


def run_round(token: str, args) -> dict:
    """한 차례: 힐튼 큐에서 바로 1건. 마일지도 상태는 보지 않는다(완전 독립)."""
    global _last_idle_heartbeat
    code, payload = claim(token)
    if not isinstance(payload, dict):
        payload = {}
    if code in (401, 403):
        _last_idle_heartbeat = None
        log(f"STOP: 큐 인증 실패(HTTP {code}) — 토큰 파일 확인")
        post_status(token, "stopped", reason=f"QUEUE_AUTH_{code}")
        return {"status": "stop", "reason": f"QUEUE_AUTH_{code}"}
    if code != 200:
        log(f"  QUEUE HTTP {code} {payload.get('error') or ''}")
        _last_idle_heartbeat = None
        retry_at = retry_at_utc(payload)
        if retry_at:
            write_d1_pause(retry_at)
            return {"status": "quota_wait", "reason": "D1_DAILY_QUOTA", "retry_at": retry_at.isoformat()}
        return {"status": "queue_retry", "reason": f"QUEUE_HTTP_{code}"}

    item = payload.get("item")
    counts = payload.get("counts") or {}
    if not item:
        log(f"  IDLE 힐튼 대기 0건 (pending {counts.get('pending', 0)})")
        now = time.monotonic()
        if idle_heartbeat_due(now):
            _last_idle_heartbeat = now
            post_status(token, "running", pending=counts.get("pending"),
                        processing=counts.get("processing"))
        return {"status": "idle", "reason": "QUEUE_EMPTY"}

    _last_idle_heartbeat = None
    log(f"  CLAIM #{item.get('id')} {item.get('hotelCode')} {item.get('month')} "
        f"(재시도 {item.get('retryCount', 0)})")
    outcome = handle_item(item, payload.get("fresh"), token, args)

    if outcome["status"] == "blocked":
        not_before = write_cooldown(outcome["reason"])
        log(f"STOP: {outcome['reason']} — 힐튼 30분 쿨다운 until {not_before}(마일지도와 분리)")
        post_status(token, "stopped", reason=outcome["reason"],
                    detail=outcome.get("detail"))
        return {"status": "cooldown", "reason": outcome["reason"], "not_before": not_before}

    if outcome["status"] != "quota_wait":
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
    parser.add_argument("--peek", action="store_true", help="대기 목록만 출력")
    parser.add_argument("--no-self-restart", action="store_true",
                        help="수집기·워커 코드가 바뀌어도 재시작하지 않는다(시험용)")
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

    if args.dry_run:
        print(json.dumps({
            "mode": "dry-run",
            "independent": True,
            "browser": {"attach": args.attach, "profile": chrome_profile(),
                        "profile_env": bool(os.environ.get("HILTON_CHROME_PROFILE")),
                        "cdp_ready": cdp_ready(args.attach)},
            "hilton": {"api": args.api_base,
                       "cooldown_until": cooldown_until().isoformat() if cooldown_until() else None,
                       "token": "present" if token else "missing"},
            "watch": {"collector": CODE_FILE.name, "worker": WORKER_FILE.name},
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
        queue_failures = 0
        while True:
            if not args.no_self_restart and code_changed():
                restart_for_new_code()
            remaining_quota = d1_pause_remaining()
            if remaining_quota:
                log(f"D1_QUOTA_WAIT — 다음 확인까지 최대 {remaining_quota}초")
                if args.once:
                    return 0
                time.sleep(min(300, remaining_quota))
                continue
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
            if state in ("queue_retry", "quota_wait"):
                if args.once:
                    print(json.dumps(result, ensure_ascii=False))
                    return 0
                queue_failures += 1
                # The confirmed UTC reset takes precedence once the pause file is saved.
                if state == "quota_wait":
                    retry_at = datetime.fromisoformat(result["retry_at"])
                    pause = max(1, (retry_at - datetime.now(timezone.utc)).total_seconds())
                    time.sleep(min(300, pause) if d1_pause_remaining() else pause)
                else:
                    time.sleep(max(int(args.idle_seconds), retry_delay(queue_failures)))
                continue
            queue_failures = 0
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
