#!/bin/sh
# 힐튼 웹큐 워커 실행 래퍼 — launchd(com.hilton.queue-worker) 또는 손으로 부를 때 모두 이 파일 하나만 쓴다.
#   sh hotel/scripts/imac/run_hilton_worker.sh --dry-run
#   sh hotel/scripts/imac/run_hilton_worker.sh --once
#   sh hotel/scripts/imac/run_hilton_worker.sh            (계속 돌기 — launchd 가 이 형태로 부른다)
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
SCRIPTS="$ROOT/hotel/scripts"
mkdir -p "$SCRIPTS/.runtime"

# 1) 운영자가 지정한 파이썬
PYTHON=${MILEMAP_PYTHON:-${HILTON_PYTHON:-}}

# 2) 마일지도 venv(playwright 설치됨) 재사용 — 새로 설치할 것이 없다
if [ -z "$PYTHON" ] || [ ! -x "$PYTHON" ]; then
  for candidate in "$HOME/milemap-automation/.venv-stable/bin/python" \
                   "$HOME/milemap-collector/.venv-stable/bin/python" \
                   "$ROOT/.venv-stable/bin/python" \
                   "/opt/homebrew/bin/python3" "/usr/local/bin/python3" "/usr/bin/python3"; do
    if [ -x "$candidate" ] && "$candidate" -c 'import playwright' >/dev/null 2>&1; then
      PYTHON="$candidate"
      break
    fi
  done
fi
if [ -z "$PYTHON" ] || [ ! -x "$PYTHON" ]; then
  echo "STOP: PLAYWRIGHT_PYTHON_MISSING — 마일지도 venv(.venv-stable/bin/python)나 HILTON_PYTHON 을 지정하세요" >&2
  exit 2
fi

export TZ=Asia/Seoul
export PYTHONUNBUFFERED=1
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
cd "$ROOT"

exec "$PYTHON" "$SCRIPTS/hilton_queue_worker.py" "$@"
