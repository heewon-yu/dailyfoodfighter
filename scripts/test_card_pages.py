"""이달의 카드지도 주제 페이지 회귀 테스트 (2026-12-14 전수 감사에서 나온 오류).

실행: python scripts/test_card_pages.py  (Windows는 PYTHONUTF8=1 권장)
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from card_topics import TOPICS  # noqa: E402

failures: list[str] = []


def check(ok: bool, label: str) -> None:
    print(("PASS  " if ok else "FAIL  ") + label)
    if not ok:
        failures.append(label)


def read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


# 1) 허브(card/index.html)를 고치고 재생성을 빠뜨리면 주제 페이지가 다른 카드를 보여 준다.
proc = subprocess.run([sys.executable, "scripts/build_card_pages.py", "--check"], cwd=ROOT,
                      capture_output=True, text=True, encoding="utf-8")
check(proc.returncode == 0, "주제 페이지·card-data.json이 허브 원본과 일치 (build_card_pages --check)")

for slug in TOPICS:
    page = read(f"card/{slug}/index.html")
    # 2) 재생성으로 사이트 공통 head 삽입물이 사라지지 않는다.
    check("/assets/analytics.js" in page and "everyday-zip-relief-192.png" in page,
          f"{slug}: 파비콘·애널리틱스 유지")
    # 3) 손으로 관리하는 국제브랜드 페이지도 모든 주제 페이지에서 연결된다.
    check('href="/card/network-benefits/"' in page, f"{slug}: 국제브랜드 등급 혜택 링크")
    # 4) 제목·설명의 'N장'이 표의 카드 수와 같다.
    items = re.findall(r'"numberOfItems":(\d+)', page)
    head = (re.search(r"<title>(.*?)</title>", page).group(1)
            + re.search(r'name="description" content="([^"]*)"', page).group(1))
    claims = set(re.findall(r"(\d+)장", head))
    if items and claims:
        check(claims == {items[0]}, f"{slug}: 제목·설명 카드 수 {sorted(claims)} = 표 {items[0]}장")

# 5) 이름이 바뀐 스타일시트를 301 경유로 불러오지 않는다.
for rel in ["card/picking/index.html", "scripts/build_picking.py"]:
    check("milemap-app.css" not in read(rel), f"{rel}: 옛 milemap-app.css 경로 없음")

# 5-1) 피킹 계산기도 사이트 공통 애널리틱스·파비콘을 유지한다(118장 릴리스 재생성 때 빠졌던 회귀).
picking = read("card/picking/index.html")
check("/assets/analytics.js" in picking and "everyday-zip-relief-192.png" in picking, "picking: 파비콘·애널리틱스 유지")
check("ANALYTICS" in read("scripts/build_picking.py"), "build_picking.py: 애널리틱스를 직접 출력")
check(not (ROOT / "card" / "topic-data.js").exists(), "참조 없는 card/topic-data.js 제거")

# 6) 기본 적립은 무실적이고 특정 혜택만 실적이 필요한 호텔 카드는 무실적 페이지에 남고 조건을 함께 적는다.
nospend = read("card/no-spending/index.html")
for name, cond in [("힐튼 아너스 아멕스 프리미엄", "공항라운지만 50만원 이상"),
                   ("메리어트 본보이™ 더 베스트 신한카드", "특별 적립은 국내 30만원 이상"),
                   ("메리어트 본보이 더 프레스티지™ 삼성카드", "추가 적립 100만원")]:
    check(name in nospend and cond in nospend, f"무실적 페이지: {name} + '{cond}'")

# 7) 허브 TOP5 45장: 공식 대조 결과와 어긋났던 표기
hub = read("card/index.html")
check("모두의카드 삼성카드" in hub and "<h4>K-패스 삼성카드</h4>" not in hub, "허브: K-패스 삼성카드 → 모두의카드 삼성카드")
check("국내 49,000원 / 해외 51,000원" in hub, "허브: Air One 해외겸용 연회비 51,000원")
for name in ["하나 스카이패스 아멕스 플래티늄 카드", "DIGILOCA SKYPASS", "카드의정석 EVERY MILE SKYPASS", "JADE Classic", "삼성 iD GLOBAL 카드"]:
    check(name in nospend, f"무실적 페이지: 핵심 혜택 무실적 {name}")

# 8) 유형별 TOP5는 편집 선정이다. 금액(피킹률) 순위나 플랫폼 인기순처럼 소개하지 않는다.
check("실질 피킹률로 비교" not in hub, "허브: TOP5를 '실질 피킹률로 비교'라고 소개하지 않음")
check("플랫폼 인기순·금액순 아님" in hub, "허브: TOP5 순서 기준(편집 선정) 표기")

# 9) 공식 페이지 대조로 고친 TOP5 표기
check("정기결제·구독 10%" in hub and "생활 요금·이동통신 요금 10%" not in hub, "허브: 알파벳카드R 10% 영역 공식 표기")
check("소비관리 보너스 매월 최대 1만 포인트" not in hub, "허브: 신한 처음 보너스 구간별 한도")
check("특별 적립 2~3P는 50만원 이상" in hub, "허브: ALL Premium 특별 적립 실적 조건")

# 10) 2026-12-14 공식 원문 대조(감사 문서 §10)로 고친 표기
check("통합 월 2,000마일 한도, 전월실적 무관" in hub, "허브: &MILEAGE PLATINUM 추가 적립 통합 월 2,000마일 한도")
check("DIGILOCA SKYPASS" in hub and "Mastercard 해외 월 2,000마일 한도 이후" in hub and "<h4>THE 1 (스카이패스)</h4>" not in hub, "허브: 1월 마일리지 추천 교체 및 브랜드별 추가 적립 한도")
check("스트리밍 10%(월 2,000P) 적립은 전월 30만원 이상일 때" in hub and "카카오페이에서만 신청 가능" in hub, "허브: 카카오페이 신용카드 통신·스트리밍 실적 조건·신청 채널")
check("스타벅스 50% 할인(커피 패키지 선택 시 월 1만원 한도)" in hub, "허브: taptap O 스타벅스·교통 월 한도")
check("구 K-패스 삼성카드" not in hub and "‘K-패스’가 적힌 디자인으로 발급될 수 있음" in hub, "허브: 모두의카드 개명 표기를 공식 문구로")
check("<h4>NOL 카드</h4>" not in hub and "<h4>카드의정석2 SHOPPER</h4>" in hub, "허브: 발급 종료 구 NOL 카드 교체")
check("10만 MR" not in hub and "연 1회 85만원 상당 바우처" in hub, "허브: Amex Platinum Ed2 연간 혜택은 85만원 상당 바우처")
check("첫해 400만원, 이후 전년 4,000만원 이상 이용 시" in hub, "허브: the Purple 바우처 이용 조건")
check("해외 1,000원당 2마일은 전월 50만원 이상일 때" in hub, "허브: 스카이패스 아멕스 해외 2마일 실적 조건")
check("통합 월 5만 하나머니 한도" in hub, "허브: 트래블로그 3% 영역 통합 월 5만 하나머니")
check("백화점 결제 포함" not in hub and "FLEX 영역(신세계백화점·아울렛·면세점·W컨셉) 이용금액은 실적 제외" in hub, "허브: SEVEN FLEX FLEX 영역 실적 제외")
check("카드론·마케팅 추가 동의 3만원 별도" in hub and "리볼빙 1만 제외" in hub, "허브: 행사의 기본액 및 추가 조건 분리")
check('<td class="num best">24.5</td>' not in hub and "모니모페이카드 24.5만" not in hub, "허브: 추가 채널 표 실수령에서 조건부 3만원 제외")
for slug in ["events", "cashback"]:
    check("카드론·마케팅 추가 동의 3만원 별도" in read(f"card/{slug}/index.html"), f"{slug}: 조건부 3만원 분리 반영")

check("<h4>신한카드 The ACE BLUE LABEL</h4>" not in hub and "<h4>신한카드 The ACE Elite</h4>" in hub, "허브: 에블라 단종 반영")
check("<h4>트래블로그 SKYPASS 신용카드</h4>" not in hub and "<h4>카드의정석 EVERY MILE SKYPASS</h4>" in hub, "허브: 트래블로그 발급 종료 반영")
check("5개 플랫폼 동일 · LOCA LIKIT 1.5" not in hub and "지정 간편결제 일시불 25만원" in hub and "추가 10만원 할부" in hub, "허브: 잘못된 이전 이벤트 최고액·할부 조건")
check("The ACE BLUE LABEL</a>" not in read("card/network-benefits/index.html"), "국제브랜드: 단종 신규 모집 제외")

# 11) 12/22 플랫폼 캐시백 상세 재검증: 10개 발급사·80칸, 참고값 최고액 금지.
for rel in ["card/index.html", "card/cashback/index.html"]:
    page = read(rel)
    matrices = [re.search(r'id="' + matrix + r'".*?<tbody>(.*?)</tbody>', page, re.S).group(1)
                for matrix in ["rate-matrix", "rate-matrix-extra"]]
    for matrix, cols in zip(matrices, [6, 4]):
        rows = re.findall(r"<tr>.*?</tr>", matrix, re.S)
        check(len(rows) == 10 and all(len(re.findall(r"<td\b", row)) == cols for row in rows),
              f"{rel}: 캐시백 비교표 10개 카드사 모두 표시")
        check("확인 중" not in matrix and not re.search(r'<td class="num best">(?:(?!</td>).)*(?:†|원문 미확인)', matrix, re.S),
              f"{rel}: 미완성 표시 제거 및 참고값 최고액 제외")
    check(all(f"card-gorilla.com/event/detail/{eid}" in matrices[0] for eid in [1,2,3,4,5,7,8,9,10,32]),
          f"{rel}: 카드고릴라 10개 공식 행사 링크")

print()
if failures:
    print(f"{len(failures)} FAILED")
    raise SystemExit(1)
print("ALL CARD PAGE TESTS PASSED")
