#!/usr/bin/env python3
"""매일 Hilton Locations 스냅숏을 검증한 뒤 GitHub main에 반영한다.

LLM/API 호출 없이 Python, 실제 Chrome, Git만 사용한다. 전체 8페이지와 영업 중
마스터에 등록된 호텔이 모두 새로 관측된 경우에만 앱 JSON을 교체하고 커밋한다. 차단,
캡차, 부분 수집, Git 충돌이 있으면 기존 데이터와 원격 저장소를 그대로 둔다.
"""
from __future__ import annotations

import argparse
import fcntl
import json
import sys
import tempfile
from datetime import datetime
from pathlib import Path

from hotel_locations_common import (
    CASH_COVERAGE_MIN, CASH_POINT_TOL, DATA, EXPECTED_PAGES, REPO, SCRIPT_DIR,
    TRACKED_OUTPUTS, UpdateError, assert_cash_coverage, assert_no_cash_point_collision,
    atomic_copy, atomic_write_json, changed_paths, ensure_clean_main, expected_open_codes,
    find_cash_point_collisions, load_json, master_codes, pull_latest_main, run,
    validate_app_data, validate_observation, write_status,
)
from hotel_locations_publish import (
    DEPLOYMENT_PENDING, RETRY_INTERVAL, RETRY_LIMIT, RETRY_TTL, comparable_artifact,
    observation_time, publish_receipt, publish_saved_snapshot, retry_saved_receipt,
)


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
                        "cashCoverage": payload["meta"]["cashCoverage"],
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
