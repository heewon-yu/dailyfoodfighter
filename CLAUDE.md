# 작업 규칙

## 작업이 끝나면 정리한다

요청받은 작업을 마치면, 그 작업에서 만든 임시 파일·복사본·테스트 출력·worktree와 `main`에 합쳐진 작업 브랜치를 정리한 뒤 끝낸다. 지운 것과 남긴 것을 짧게 알린다.

이번 작업에서 직접 만들지 않은 것은 먼저 목록(용량, 마지막 수정일, 사용 여부)을 보여 주고 확인받는다. 지울 때는 영구 삭제하지 말고 휴지통으로 옮긴다.

### 지우지 않는 것

- GitHub에 올리지 않은 변경, 커밋, stash가 있는 폴더
- 실행 중인 프로세스나 launchd 예약 작업이 쓰는 폴더. 이름만 보고 복사본으로 판단하지 말고 `launchctl list`와 `~/Library/LaunchAgents/*.plist`의 경로를 확인한다.
- 비밀키, 토큰, 설정 파일

아이맥에서 수집기가 쓰는 위치 (저장소 복사본처럼 보여도 남긴다):

- `~/milemap-automation`, `~/milemap-collector` (힐튼 워커도 이 안의 Python 환경을 쓴다)
- `~/hilton-automation`
- `~/.milemap-chrome-stable`, `~/.hilton-chrome-stable`, `~/.hilton-chrome`
- `~/.config/milemap`
- `~/service-health-monitor`
