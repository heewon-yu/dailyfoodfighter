#!/bin/bash
# 힐튼 웹큐 워커 원클릭 설치(집 아이맥) — 클론/풀 · 자체검증 · launchd 등록까지 한 번에.
#
#   bash hotel/scripts/imac/install_hilton_worker.sh
#   bash hotel/scripts/imac/install_hilton_worker.sh --dry-run     # 미리보기(아무것도 바꾸지 않음)
#   HILTON_ROOT=~/hilton-automation bash hotel/scripts/imac/install_hilton_worker.sh
#
# 이미 dailyfoodfighter 저장소 안에서 실행하면 그 작업본을 그대로 쓴다(클론 생략).
# 설치 후 이 작업본은 launchd 가 아니라 **5분마다 도는 마일지도 워치독의 git pull** 로 갱신되므로,
# 코드가 바뀌면 워커만 재시작하면 된다:
#   launchctl kickstart -k gui/$(id -u)/com.hilton.queue-worker
set -euo pipefail

REPO_URL=${HILTON_REPO:-https://github.com/heewon-yu/dailyfoodfighter.git}
LABEL=com.hilton.queue-worker
PLIST_SRC="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/$LABEL.plist"
DRY_RUN=0
for arg in "$@"; do
  [ "$arg" = "--dry-run" ] && DRY_RUN=1
done

# 1) 작업본 — 이 스크립트가 저장소 안에 있으면 그 루트를 그대로 쓴다.
SELF_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
if [ -d "$SELF_ROOT/.git" ] && [ -f "$SELF_ROOT/hotel/scripts/hilton_queue_worker.py" ]; then
  ROOT=$SELF_ROOT
else
  ROOT=${HILTON_ROOT:-$HOME/hilton-automation}
  if [ $DRY_RUN -eq 0 ]; then
    if [ -d "$ROOT/.git" ]; then
      git -C "$ROOT" pull --rebase --autostash origin main
    else
      git clone --depth 1 "$REPO_URL" "$ROOT"
    fi
  fi
fi
SCRIPTS="$ROOT/hotel/scripts"

# 2) 파이썬 — playwright 가 설치된 인터프리터(마일지도 venv 재사용)
PYTHON=${HILTON_PYTHON:-${MILEMAP_PYTHON:-}}
if [ -z "$PYTHON" ] || [ ! -x "$PYTHON" ]; then
  for candidate in "$HOME/milemap-automation/.venv-stable/bin/python" \
                   "$HOME/milemap-collector/.venv-stable/bin/python" \
                   "$ROOT/.venv-stable/bin/python" \
                   "/opt/homebrew/bin/python3" "/usr/local/bin/python3" "/usr/bin/python3"; do
    if [ -x "$candidate" ] && "$candidate" -c 'import playwright' >/dev/null 2>&1; then
      PYTHON="$candidate"; break
    fi
  done
fi
if [ -z "$PYTHON" ] || [ ! -x "$PYTHON" ]; then
  echo "STOP: PLAYWRIGHT_PYTHON_MISSING — 마일지도 venv 를 찾지 못했습니다(HILTON_PYTHON=... 로 지정)" >&2
  exit 2
fi

echo "작업본 : $ROOT"
echo "파이썬 : $PYTHON"
echo "커밋   : $(git -C "$ROOT" log -1 --oneline 2>/dev/null || echo '(확인 불가)')"
echo

# 3) 자체검증 — 판독 규칙 + 워커 로직(네트워크·브라우저 없이)
if [ $DRY_RUN -eq 0 ]; then
  "$PYTHON" "$SCRIPTS/hilton_calendar_collector.py" --self-test
  ( cd "$SCRIPTS" && "$PYTHON" test_hilton_calendar_collector.py )
fi

# 4) launchd 등록
TARGET="$HOME/Library/LaunchAgents/$LABEL.plist"
if [ $DRY_RUN -eq 1 ]; then
  echo "(dry-run) sed 로 __HILTON_ROOT__=$ROOT 치환 → $TARGET"
  echo "(dry-run) launchctl bootout/bootstrap gui/$(id -u)/$LABEL"
  exit 0
fi
mkdir -p "$ROOT/hotel/scripts/.runtime" "$HOME/Library/LaunchAgents"
sed "s#__HILTON_ROOT__#$ROOT#g" "$PLIST_SRC" > "$TARGET"
chmod 600 "$TARGET"
plutil -lint "$TARGET" >/dev/null

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl enable "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$TARGET"
launchctl kickstart -k "gui/$(id -u)/$LABEL" 2>/dev/null || true
sleep 2

echo
echo "== 등록 상태 =="
launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null | grep -E "state|pid|last exit" | head -5 || echo "(launchctl print 실패)"
echo
echo "== 최근 로그 =="
tail -n 12 "$SCRIPTS/.runtime/stdout.log" 2>/dev/null || echo "(로그 없음)"
echo
echo "== 웹큐 상태(공개) =="
curl -s https://dailyfoodfighter.com/api/hotel/worker-status | head -c 400; echo
echo
echo "완료. 마일지도 웹큐가 바쁘면 힐튼은 대기하다가, 비는 시간에 1건씩 수집합니다."
echo "코드 갱신 후 재시작: launchctl kickstart -k gui/$(id -u)/$LABEL"
