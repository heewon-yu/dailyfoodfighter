"""118장 확정 혜택 / 조건부 최대 혜택 2층 구조 (2026-12-10 2차 상세 조사 반영).

각 카드의 혜택을 두 층으로 나눈다.
- 확정(confirmed): 전월실적을 충족하고, 가맹점·결제수단·건당금액·횟수 같은 상세 조건 없이
  업종 합계만으로 적용되는 기본 할인·적립.
- 조건부(conditional): 지정 가맹점·간편결제·건당 최소금액·횟수·영역 분산 등 상세 조건을
  모두 충족해야 받을 수 있는 추가 혜택. `conditional` 규칙은 그 업종에서 받을 수 있는
  최대 적용률(기본율 포함)을 적는다. 조건을 충족하지 못하면 확정층만 남는다.

`removeConfirmed`에 적은 업종은 기존 기본 규칙이 실제로는 지정 가맹점 전용이라
확정층에서 빼고 조건부층으로 옮긴다.

근거는 `/workspace/stage2-99/ALL_118_CARDS_REPORT.json`(2026-12-10, 카드사 공식 상품설명서·약관)이며,
카드별 공식 링크와 확인일은 각 카드의 detailUrl·verifiedOn을 따른다.
"""

from math import inf


from picking_point_values import ALL_WON, VALUES

def cat(rate, cap=None, group=None, group_cap=None, basis="", unlimited=None, stacking=False, minimum_spend=0):
    """업종 규칙 한 줄. cap=None + unlimited=True면 한도 없음, 둘 다 없으면 미확인(가정)이다."""
    rule = {
        "rate": rate,
        "cap": cap,
        "assumedCap": None,
        "basis": basis,
        "capAssumed": False,
        "group": group,
    }
    if stacking:
        rule["stacking"] = True
    if minimum_spend:
        rule["minimumSpend"] = minimum_spend
    if unlimited:
        rule["unlimited"] = True
    if group_cap is not None:
        rule["groupCap"] = group_cap
    return rule


NOTE_NO_COND = "전월실적 충족 가정 · 업종 합계에 그대로 적용되는 기본 혜택(지정 가맹점·건당 조건 없음)"

# Direct recurring payments and excluded bills/transit cannot be inferred as KB Pay.
KB_PAY_KEYS = ["cafe", "cvs", "dining", "delivery", "online", "mart", "dept", "fuel", "general"]


def jade_layers(special_cap, *, classic=False, prime=False):
    travel_keys = ("overseas",)
    special = {key: cat(1.5 if classic else 3, group="jade-special",
                        group_cap=special_cap, basis="해외 적격 가맹점 · 지정 항공·면세·여행과 공유")
               for key in travel_keys}
    if classic:
        # 해외는 전 가맹점 특별 적립 대상이다. 다른 한도의 소진 여부를
        # 월 합계로 확인할 수 없으므로 특별 한도 후 기본을 자동 합산하지 않는다.
        special["overseas"]["noResidual"] = True
        for key, name in (("mart", "마트"), ("dept", "백화점·아울렛"),
                          ("online", "온라인몰"), ("fuel", "주유소")):
            special[key] = cat(1.2, group="jade-special", group_cap=special_cap,
                               basis="공식 지정 " + name + "·채널")
        special["cafe"] = cat(50, cap=5000, basis="스타벅스 지정 직접 결제")
    if classic or prime:
        special["subscription"] = cat(50, cap=10000, basis="지정 디지털 콘텐츠 공식 자동납부")
    summary = (f"전월 50만원 · 해외 {1.5 if classic else 3}% 등 특별 월 {special_cap // 10000}만 하나머니"
               + (" · 지정 구독·스타벅스 별도" if classic else
                  " · 전월 200만원 국내 1.5%(월 10만)" + (" · 지정 구독 별도" if prime else "")))
    return {"checkedOn": "2026-12-12", "summary": summary, "conditional": special,
            **({} if classic else {"maximumBaseTier": {"rate": 1.5, "cap": 100_000}})}


LAYERS = {
    "JADE Classic": jade_layers(100_000, classic=True),
    "JADE Prime": jade_layers(50_000, prime=True),
    "JADE First": jade_layers(100_000),
    "JADE First Centum": jade_layers(200_000),
    # ── 현대카드 ────────────────────────────────────────────────────────────
    "알파벳카드S": {
        "tags": ["전월 40만↑", "지정 가맹점만", "기본 통합 1만/추가 5천"],
        "summary": "지정 온라인몰·마트·백화점 10% · 기본 통합 1만원",
        "conditional": {
            "online": cat(10, group="alpha-s-base", group_cap=10000, basis="지정 온라인몰 공식 홈·앱만(연결 사이트 제외)"),
            "mart": cat(10, group="alpha-s-base", group_cap=10000, basis="이마트·하나로마트·롯데마트 오프라인"),
            "dept": cat(10, group="alpha-s-base", group_cap=10000, basis="현대·롯데·신세계·갤러리아·프리미엄아울렛"),
            "cafe": cat(5, group="alpha-s-plus", group_cap=5000, basis="지정 커피전문점 직접 결제"),
            "cvs": cat(5, group="alpha-s-plus", group_cap=5000, basis="지정 편의점 현장 결제"),
            "transit": cat(5, group="alpha-s-plus", group_cap=5000, basis="시내버스·지하철·택시"),
        },
    },
    "알파벳카드R": {
        "tags": ["전월 40만↑", "정기결제만", "기본 통합 1만"],
        "summary": "생활요금·통신·구독 정기결제 10% · 통합 1만원",
        "conditional": {
            "rent": cat(10, group="alpha-r-base", group_cap=10000, basis="현대카드 정기결제 가능 단지 관리비"),
            "utility": cat(10, group="alpha-r-base", group_cap=10000, basis="도시가스·전기 정기결제"),
            "telecom": cat(10, group="alpha-r-base", group_cap=10000, basis="SKT·KT·LG U+ 정기결제(알뜰폰·결합 제외)"),
            "subscription": cat(10, group="alpha-r-base", group_cap=10000, basis="디지털 콘텐츠·멤버십 공식 정기결제"),
            "cafe": cat(5, group="alpha-r-plus", group_cap=5000, basis="지정 커피전문점"),
            "cvs": cat(5, group="alpha-r-plus", group_cap=5000, basis="지정 편의점 현장 결제"),
            "transit": cat(5, group="alpha-r-plus", group_cap=5000, basis="시내버스·지하철·택시"),
        },
    },
    "알파벳카드H": {
        "tags": ["전월 40만↑", "교육·병원 10%", "기본 통합 1만"],
        "summary": "학원·유치원·병원·약국 10% · 통합 1만원",
        "conditional": {
            "general": cat(10, group="alpha-h-base", group_cap=10000, basis="교육·병원·약국 업종(동물병원 제외)"),
            "telecom": cat(5, group="alpha-h-plus", group_cap=5000, basis="이동통신 정기결제"),
            "rent": cat(5, group="alpha-h-plus", group_cap=5000, basis="아파트관리비 정기결제"),
            "utility": cat(5, group="alpha-h-plus", group_cap=5000, basis="도시가스 정기결제"),
        },
    },
    "알파벳카드O": {
        "tags": ["전월 40만↑", "주유·정비 10%", "기본 통합 1만"],
        "summary": "주유·충전·정비·세차 10% · 통합 1만원",
        "conditional": {
            "fuel": cat(10, group="alpha-o-base", group_cap=10000, basis="주유소·LPG/전기/수소 충전소·정비·세차 업종"),
            "telecom": cat(5, group="alpha-o-plus", group_cap=5000, basis="이동통신 정기결제"),
            "rent": cat(5, group="alpha-o-plus", group_cap=5000, basis="아파트관리비 정기결제"),
            "utility": cat(5, group="alpha-o-plus", group_cap=5000, basis="도시가스 정기결제"),
        },
    },
    "알파벳카드B": {
        "tags": ["전월 40만↑", "뷰티·헬스·패션 10%", "기본 통합 1만"],
        "summary": "뷰티·헬스·패션 10% · 통합 1만원",
        "conditional": {
            "general": cat(10, group="alpha-b-base", group_cap=10000, basis="올리브영·미용실·헬스·요가·무신사 등 지정점"),
            "cafe": cat(5, group="alpha-b-plus", group_cap=5000, basis="지정 커피전문점(입점 제외)"),
            "cvs": cat(5, group="alpha-b-plus", group_cap=5000, basis="지정 편의점 현장 결제"),
            "transit": cat(5, group="alpha-b-plus", group_cap=5000, basis="시내버스·지하철·택시"),
        },
    },
    "현대카드M": {
        "tags": ["전월 100만↑", "온라인·음식점·해외 5%", "월 1만 M"],
        "summary": "기본 1.5% + 온라인·음식점·해외 5%(월 1만 M)",
        "conditional": {
            "online": cat(5 * 2 / 3, group="hyun-m", group_cap=10000 * 2 / 3, basis="네이버쇼핑·쿠팡·G마켓 등 5%(전월 100만↑) — M 2/3원 환산"),
            "dining": cat(5 * 2 / 3, group="hyun-m", group_cap=10000 * 2 / 3, basis="일반음식점 5%"),
            "overseas": cat(5 * 2 / 3, group="hyun-m", group_cap=10000 * 2 / 3, basis="해외 온·오프라인 5%"),
        },
    },
    "현대카드 Summit": {
        "tags": ["전월 100만↑", "교육·병원·여행·골프 5%", "월 2만 M"],
        "summary": "기본 1.5% + 교육·병원·여행·골프 5%(월 2만 M)",
        "conditional": {
            "general": cat(5 * 2 / 3, group="hyun-summit", group_cap=20000 * 2 / 3, basis="교육·병원·골프 5%(전월 100만↑)"),
            "dept": cat(5 * 2 / 3, group="hyun-summit", group_cap=20000 * 2 / 3, basis="특급호텔·여행사 5%"),
        },
    },
    "the Green Edition4": {
        "tags": ["전월 100만↑", "여행·해외·다이닝 5%", "영역별 5만/4만/1만"],
        "summary": "기본 1.5% + 여행 5%·해외 5%·다이닝 5%",
        "conditional": {
            "general": cat(5 * 2 / 3, group="green-travel", group_cap=50000 * 2 / 3, basis="국내 항공·여행사·특급호텔·면세 5%(월 5만 M)"),
            "dept": cat(5 * 2 / 3, group="green-travel", group_cap=50000 * 2 / 3, basis="면세점 업종 5%"),
            "overseas": cat(5 * 2 / 3, cap=40000 * 2 / 3, basis="해외 온·오프라인 5%(월 4만 M)"),
            "dining": cat(5 * 2 / 3, cap=10000 * 2 / 3, basis="국내 일반음식점 5%(월 1만 M)"),
        },
    },
    "현대카드 the Purple": {
        "tags": ["전월 100만↑", "여행·해외·다이닝 5%", "월 2만 M"],
        "summary": "기본 1.5% + 여행·해외·다이닝 5%",
        "conditional": {
            "general": cat(5 * 2 / 3, group="purple-extra", group_cap=20000 * 2 / 3, basis="여행·호텔·항공 5%(전월 100만↑)"),
            "overseas": cat(5 * 2 / 3, group="purple-extra", group_cap=20000 * 2 / 3, basis="해외 5%"),
            "dining": cat(5 * 2 / 3, group="purple-extra", group_cap=20000 * 2 / 3, basis="다이닝 5%"),
        },
    },
    "NOL 카드": {        "weight": 0.3,
        "tags": ["전월 40만↑", "4영역 분산", "월 2.5만/3.6만"],
        "summary": "4영역 각 10% · 최대 2.5만(80만↑ 3.6만)",
        "conditional": {
            "online": cat(10, group="nol-a", group_cap=10000, basis="NOL·인터파크투어·트리플, 쇼핑 지정점"),
            "dept": cat(10, group="nol-b", group_cap=15000, basis="현대·롯데·신세계 프리미엄아울렛·스타필드"),
            "cafe": cat(10, group="nol-b", group_cap=15000, basis="지정 커피전문점(입점·기프트카드 제외)"),
            "cvs": cat(10, group="nol-b", group_cap=15000, basis="GS25·CU·이마트24·세븐일레븐 현장만"),
            "subscription": cat(10, group="nol-b", group_cap=15000, basis="넷플릭스 등 공식 홈·앱 정기결제"),
            "transit": cat(10, group="nol-b", group_cap=15000, basis="시내버스·지하철"),
            "general": cat(10, group="nol-b", group_cap=15000, basis="CGV·롯데시네마·메가박스, 골프장·연습장"),
        },
    },
    "에너지플러스 현대카드": {
        "tags": ["GS칼텍스 전월실적 제외", "앱 바로주유 5%", "전월 40만↑"],
        "summary": "GS칼텍스 최저가 보장 + 앱 바로주유 5% · 주유는 실적 제외",
        "conditional": {
            "fuel": cat(5, group="energy", group_cap=15000, basis="GS칼텍스 대상 유종, 앱 바로주유 5% 추가(월 1.5만/3만)"),
            "general": cat(5, group="energy-plus", group_cap=5000, basis="주차·세차·정비 업종 5%"),
        },
    },
    "대한항공카드 300": {
        "tags": ["해외·지정 국내 각 월 6천 마일", "대한항공 직판 별도"],
        "summary": "전월 50만원 · 적격 해외·국내 오프라인 백화점 1천원당 3마일 · 각 월 6천 마일",
        "conditional": {
            "overseas": cat(3, cap=60_000, basis="해외 외화 결제 1천원당 3마일, 해외 월 6천 마일"),
            "dept": cat(3, cap=60_000, basis="국내 오프라인 백화점, 특급호텔·골프와 같은 월 6천 마일 한도"),
        },
    },
    "Hyundai Mobility(모빌리티) Platinum": {
        "tags": ["당월 50만/200만", "차량유지 4.5%"],
        "summary": "차량유지·모빌리티 최대 4.5% · 당월 인정액 구간",
        "conditional": {
            "fuel": cat(4.5, group="mobility", group_cap=20000, basis="차량유지관리 업종 최대 4.5%"),
            "transit": cat(3, group="mobility", group_cap=20000, basis="대중교통·쏘카·타다 최대 3%"),
        },
    },
    "현대카드 ZERO Up(할인형)": {
        "tags": ["건당 10만↑ 1.6%", "지정 5개 영역"],
        "summary": "지정 5개 영역 건당 10만원↑ 1.6% · 그 외 0.8%",
        "conditional": {
            "online": cat(1.6, unlimited=True, minimum_spend=100000, basis="네이버플러스·쿠팡·SSG·G마켓 공식 결제 건당 10만↑"),
            "mart": cat(1.6, unlimited=True, minimum_spend=100000, basis="이마트·하나로·롯데마트 현장 건당 10만↑"),
            "fuel": cat(1.6, unlimited=True, minimum_spend=100000, basis="등록 주유 업종 건당 10만↑"),
            "telecom": cat(1.6, unlimited=True, minimum_spend=100000, basis="SKT·KT·LG U+ 이동통신 정기결제 건당 10만↑"),
            "general": cat(1.6, unlimited=True, minimum_spend=100000, basis="등록 학원·유치원 건당 10만↑"),
        },
    },
    # ── 삼성카드 ────────────────────────────────────────────────────────────
    "모두의카드 삼성카드": {
        "tags": ["전월 40만↑", "영역별 4천/8천", "지정 가맹점만"],
        "summary": "교통 10%·카페/구독/온라인 20%/3% · 영역별 4~8천",
        "conditional": {
            "transit": cat(10, cap=5000, basis="시내버스·지하철 10%(전월 40만 5천/80만 1만)"),
            "cafe": cat(20, cap=4000, basis="지정 커피 20%(월 4천/8천)"),
            "subscription": cat(20, cap=4000, basis="지정 OTT·멤버십 20%"),
            "online": cat(3, cap=4000, basis="쿠팡·SSG·G마켓 등 지정 온라인몰 3%"),
        },
    },
    "삼성 iD SIMPLE 카드": {
        "removeConfirmed": ["rent", "utility"],
        "tags": ["건당 10만↑ 1%", "멤버십 50%", "관리비·공과금 제외"],
        "summary": "건당 10만↑ 1% · 멤버십 50% · 관리비·공과금 0%",
        "conditional": {
            "general": cat(1, minimum_spend=100000, basis="건당 10만원 이상 결제 1%(미만 0.7%)"),
            "subscription": cat(50, cap=5000, basis="쿠팡와우·컬리멤버스·네이버플러스 정기결제 50%"),
        },
    },
    "THE iD. 1st": {
        "tags": ["일상·쇼핑·여가 1.5%", "전월 50만↑"],
        "summary": "일상·쇼핑·여가 1.5% · 해외 3%",
        "conditional": {
            "general": cat(1.5, basis="일상(음식·편의점·커피·병원)·쇼핑·여가 업종 1.5%"),
        },
    },
    "카카오페이 신용카드": {
        "tags": ["카카오페이 2%", "통신·스트리밍", "전월 30만↑"],
        "summary": "카카오페이 2%·선물하기 3% · 통신 3천·스트리밍 10%",
        "conditional": {
            "online": cat(2, basis="카카오페이 간편결제 2%(선물하기 3%)"),
            "subscription": cat(10, cap=2000, basis="넷플릭스·웨이브·티빙·왓챠 10%(월 2천)"),
            "telecom": cat(0, cap=3000, basis="통신요금 건별 5만↑ 정기결제 3,000P(월 1회)"),
        },
    },
    "모니모페이카드": {
        "tags": ["모니모 앱 로그인 100%", "전월 30/60/100만", "모니모페이 전용"],
        "summary": "모니모페이 15% · 디지털 50% · 전월 구간 한도",
        "conditional": {
            "general": cat(15, group="monimo", group_cap=10000, basis="모니모페이 국내 온·오프라인 15%(로그인 100% 달성)"),
            "online": cat(15, group="monimo", group_cap=10000, basis="모니모페이 온라인 15%"),
            "subscription": cat(50, cap=5000, basis="지정 OTT·멤버십 직접 정기결제 50%"),
        },
    },
    "국민행복 삼성카드 V2": {
        "tags": ["전월 30/60/100만", "지정 쇼핑·보육·생활요금", "통합 1만/2만/4만"],
        "summary": "지정 쇼핑·보육·생활요금 7% · 통합 1만",
        "conditional": {
            "rent": cat(7, group="welfare", group_cap=10000, basis="아파트관리비 자동납부"),
            "utility": cat(7, group="welfare", group_cap=10000, basis="도시가스·전기 자동납부"),
            "telecom": cat(7, group="welfare", group_cap=10000, basis="통신 자동납부"),
            "dept": cat(7, group="welfare", group_cap=10000, basis="지정 백화점·프리미엄아울렛"),
            "mart": cat(7, group="welfare", group_cap=10000, basis="이마트·트레이더스·롯데마트·홈플러스"),
            "online": cat(7, group="welfare", group_cap=10000, basis="카드사 지정 온라인몰·컬리·오아시스"),
            "general": cat(7, group="welfare", group_cap=10000, basis="다이소·병의원·학원·어린이집"),
        },
    },
    "신한카드 Simple Plan+": {
        "verifiedOn": "2026-12-11",
        "summary": "적격 국내 1.5%·해외 2%, 실적·한도 없음 · 가족 분기/웰컴 캐시백 미산입",
    },
    # ── 신한카드 ────────────────────────────────────────────────────────────
    "신한카드 Air One": {
        "verifiedOn": "2026-12-11",
        "tags": ["전월 50만", "해외 추가 월 2천 마일"],
        "summary": "해외 일시불 1천원당 1마일 추가(월 2천 마일) · 국내 항공·면세는 입력에서 별도 구분 안 됨",
        "maximumMileage": {"keys": ["overseas"], "capMiles": 2000},
    },
    "신한카드 SOL트래블": {
        "verifiedOn": "2026-12-12",
        "maximumPrior": 400000,
        "maximumDomesticCap": 50000,
        "tags": ["국내·해외 기본 0.5%", "전월 국내 40만 시 대상 2%", "국내·해외 각각 월 5만P"],
        "summary": "국내·해외 적격 0.5% · 전월 국내 40만 가정 시 주중 지정 배달·주말 지정 외식 2%, 국내 기본·추가 통합 월 5만P",
        "conditional": {
            "delivery": cat(1.5, unlimited=True, stacking=True, basis="평일 지정 배달앱 앱 내 카드결제 1.5% 추가"),
            "dining": cat(1.5, unlimited=True, stacking=True, basis="토·일 국내 대상 음식점 현장결제 1.5% 추가"),
        },
    },
    "신한카드 Deep Store": {
        "verifiedOn": "2026-12-11",
        "tags": ["대상 생활쇼핑 10~15%", "전월 120만 시 통합 5만"],
        "summary": "대상 오프라인 생활쇼핑 10~15%·커피/주말 지정점 10% · 전월 120만 가정 월 5만",
        "maximumPrior": 1200000,
        "conditional": {
            "cvs": {**cat(10, cap=50000, group="store", group_cap=50000,
                       basis="대상 오프라인 편의점 10%·건당 5만원 이상 15%"),
                    "spendTiers": [[0, 10], [50000, 15]]},
            "mart": {**cat(10, cap=50000, group="store", group_cap=50000,
                        basis="대상 생활쇼핑 슈퍼 10~15% 또는 지정 대형마트 주말 10% · 적격 거래 가정"),
                     "spendTiers": [[0, 10], [50000, 15]]},
            "cafe": cat(10, cap=15000, group="store", group_cap=50000, minimum_spend=10000,
                        basis="대상 카페 10%·건당 1~5만원, 일 1·월 3회"),
        },
    },
    "신한카드 Deep Oil": {
        "verifiedOn": "2026-12-11",
        "maximumPrior": 700000,
        "tags": ["선택 정유사 1곳", "주유 실적 제외", "전월 70만 시 영역별 이용액 30만"],
        "summary": "전월 70만 가정 · 선택 주유 10% 최대 3만, 지정 편의점·커피 5% 통합 1.5만 · 차량·택시·영화는 입력에서 별도 구분 안 됨",
        "conditional": {
            "fuel": cat(10, cap=30000, basis="선택 정유사 1곳 휘발유·경유·등유, LPG 제외 · 전월 70만 시 이용액 30만"),
            "cvs": cat(5, group="oil-life", group_cap=15000, basis="GS25·CU 5% · 생활 한도 공유"),
            "cafe": cat(5, group="oil-life", group_cap=15000, basis="스타벅스·이디야 5% · 상품권·충전 제외, 생활 한도 공유"),
        },
    },
    "신한카드 처음(ANNIVERSE)": {
        "verifiedOn": "2026-12-12",
        "maximumPrior": 1000000,
        "tags": ["전월 100만 가정", "영역별 월 2만P", "적격 거래 기준"],
        "summary": "전월 100만 가정 · 오늘도·일상·정기 각 월 2만P · 멤버십·계획소비·즉시결제 별도",
        "conditional": {
            "dining": cat(5, group="anni-today", group_cap=20000, basis="대상 음식점 현장 5% · 건당 이용액 1만·공유 일 1천P, 배달 제외"),
            "cafe": cat(5, group="anni-today", group_cap=20000, basis="대상 카페 현장 또는 지정 스마트오더 5% · 건당 이용액 1만·공유 일 1천P"),
            "cvs": cat(5, group="anni-today", group_cap=20000, basis="4대 편의점 오프라인 5% · 건당 이용액 1만·공유 일 1천P"),
            "online": cat(5, group="anni-today", group_cap=20000, basis="쿠팡·컬리 이용 5% · 건당 이용액 1만·공유 일 1천P"),
            "overseas": cat(5, group="anni-life", group_cap=20000, basis="Mastercard 적격 해외 일시불 5% · 건당 이용액 5만원"),
            "telecom": cat(10, cap=3000, group="anni-sub", group_cap=20000, basis="통신 3사 순수요금 자동납부 월 1회 · 이용액 3만원"),
            "subscription": cat(15, group="anni-sub", group_cap=20000, basis="지정 OTT 공식 정기결제 15% · 정기결제 공유 한도, 멤버십 구분 불가"),
        },
    },
    "신한카드 Discount Plan+": {
        "verifiedOn": "2026-12-12",
        "maximumPrior": 1800000,
        "tags": ["전월 180만 가정", "시간 2만·생활 5만·정기 2만", "지정 시간·가맹점"],
        "summary": "전월 180만 가정 · 시간 2만·생활 5만·정기 2만 한도 · 매월 1일·영화·실적 리워드는 별도 조건",
        "conditional": {
            "rent": cat(10, group="disc-monthly", group_cap=20000, basis="대상 아파트관리비 자동납부 · 건당 이용액 5만"),
            "utility": cat(10, group="disc-monthly", group_cap=20000, basis="전기·도시가스 자동납부 · 건당 이용액 5만, 수도 제외"),
            "telecom": cat(10, cap=5000, group="disc-monthly", group_cap=20000, basis="3사 순수 통신료 첫 자동납부 월 1회 · 건당 이용액 5만"),
            "subscription": cat(20, group="disc-monthly", group_cap=20000, basis="지정 구독·멤버십 공식 정기결제 · 건당 이용액 1만"),
            "cafe": cat(10, group="disc-time", group_cap=20000, basis="07~15시 지정 카페 · 일 1회·건당 이용액 1만"),
            "dining": cat(10, group="disc-time", group_cap=20000, basis="07~15시 대상 음식점 · 일 1회·건당 이용액 1만"),
            "cvs": cat(10, group="disc-time", group_cap=20000, basis="18~22시 지정 편의점 · 일 1회·건당 이용액 1만"),
            "delivery": cat(10, group="disc-time", group_cap=20000, basis="18~22시 지정 배달 앱 내 카드결제 · 일 1회·건당 이용액 1만"),
            "online": cat(10, cap=25000, group="disc-daily", group_cap=50000, basis="지정 온라인몰 · 일 1회·월 5회·건당 이용액 5만"),
            "mart": cat(10, cap=25000, group="disc-daily", group_cap=50000, basis="지정 오프라인 마트 · 일 1회·월 5회·건당 이용액 5만"),
            "fuel": cat(5, cap=12500, group="disc-daily", group_cap=50000, basis="4사 적격 주유 · 일 1회·월 5회·건당 이용액 5만, LPG 제외"),
            "overseas": cat(5, cap=12500, group="disc-daily", group_cap=50000, basis="Mastercard 적격 해외 일시불 · 일 1회·월 5회·건당 이용액 5만"),
        },
    },
    "신한카드 Mr.Life": {
        "verifiedOn": "2026-12-11",
        "maximumPrior": 1000000,
        "tags": ["월납·시간대·주말", "전월 100만 시 1만·3만·1만"],
        "summary": "전월 100만 가정 · 월납·TIME·주말 한도 1만·3만·1만 · 승인시간·횟수 조건, 병원·택시·주유량 등 별도 확인",
        "conditional": {
            "utility": cat(10, group="life-bills", group_cap=10000, basis="전기·도시가스 10% · 수도 제외, 일 1회·건당 이용액 5만"),
            "telecom": cat(10, group="life-bills", group_cap=10000, basis="SKT·KT·LG U+ 10% · 일 1회·건당 이용액 5만, 월납 한도 공유"),
            "cvs": cat(10, cap=5000, group="life-time", group_cap=30000, basis="편의점 10% · 일 1회·월 5회, 건당 이용액 1만"),
            "online": cat(10, cap=10000, group="life-time", group_cap=30000, basis="21~09시 지정 온라인쇼핑 10% · 일 1회·월 10회, 건당 이용액 1만"),
            "dining": cat(10, cap=10000, group="life-time", group_cap=30000, basis="21~09시 대상 식음료 10% · 일 1회·월 10회, 건당 이용액 1만"),
            "mart": cat(10, group="life-weekend", group_cap=10000, basis="토·일 지정 마트 10% · 일 1회·건당 이용액 5만, 상품권 제외"),
        },
    },
    "신한카드 The CLASSIC-Y": {
        "verifiedOn": "2026-12-12",
        "tags": ["기본 0.7%", "해외 특별 4.3% 추가", "생활 전월 30만"],
        "summary": "기본 0.7% · 해외 특별 최대 5만P 추가 · 지정 커피 5%(생활 월 2만 공유), 주유·공항 등 별도",
        "conditional": {
            "cafe": cat(5, group="classic-life", group_cap=20000, basis="스타벅스·커피빈 대상 5% · 전월 30만원, 지정 생활 전체 월 2만원"),
        },
    },
    "신한 모두의카드": {
        "verifiedOn": "2026-12-11",
        "tags": ["교통 후불 터치", "생활·Pay 건당 2만↑", "전월 60만 시 통합 1.5만"],
        "summary": "버스·지하철 10%·대상 Pay/생활 5% · 전월 60만 가정 공유 1.5만",
        "maximumPrior": 600000,
        "conditional": {
            "transit": cat(10, group="modu", group_cap=15000, basis="후불 교통 버스·지하철 터치(RF) 10%, 택시 제외"),
            "online": cat(5, group="modu", group_cap=15000, minimum_spend=20000, basis="대상 국내 간편결제 5%"),
            "dining": cat(5, group="modu", group_cap=15000, minimum_spend=20000, basis="대상 국내 간편결제 5%"),
            "delivery": cat(5, group="modu", group_cap=15000, minimum_spend=20000, basis="지정 배달앱 직접 결제 5%"),
            "cvs": cat(5, group="modu", group_cap=15000, minimum_spend=20000, basis="GS25·CU 오프라인 또는 대상 Pay 5%"),
            "cafe": cat(5, group="modu", group_cap=15000, minimum_spend=20000, basis="지정 카페 또는 대상 Pay 5%"),
            "general": cat(5, group="modu", group_cap=15000, minimum_spend=20000, basis="대상 국내 간편결제 또는 지정 생활 가맹점 5%"),
            "subscription": cat(5, group="modu", group_cap=15000, minimum_spend=10000, basis="넷플릭스·유튜브 프리미엄 공식 정기결제 5%"),
            "telecom": cat(5, cap=3000, group="modu", group_cap=15000, minimum_spend=20000, basis="통신 3사 자동납부 월 1회, 이용액 6만원까지"),
            "mart": cat(5, group="modu", group_cap=15000, minimum_spend=20000, basis="대상 국내 간편결제 5%"),
            "dept": cat(5, group="modu", group_cap=15000, minimum_spend=20000, basis="대상 국내 간편결제 5%"),
            "fuel": cat(5, group="modu", group_cap=15000, minimum_spend=20000, basis="대상 국내 간편결제 5%"),
        },
    },
    "티머니 Pay & GO 신한카드": {
        "verifiedOn": "2026-12-12",
        "maximumPrior": 1000000,
        "tags": ["전월 100만 가정", "교통 1.8만·생활 1.5만", "앱·지정점 조건"],
        "summary": "전월 100만 가정 · 대상 버스·지하철 30%, 지정 생활 5% · 교통 1.8만·생활 1.5만 한도",
        "conditional": {
            "transit": cat(30, group="tmoney-traffic", group_cap=18000, basis="안드로이드 모바일티머니 후불 버스·지하철 · 교통 한도 공유"),
            "dept": cat(5, cap=10000, group="tmoney-life", group_cap=15000, basis="지정 백화점 오프라인 · 일 1·월 2회, 건당 이용액 10만"),
            "cvs": cat(5, cap=2500, group="tmoney-life", group_cap=15000, basis="지정 편의점 오프라인 · 일 1·월 5회, 건당 이용액 1만"),
            "telecom": cat(5, cap=5000, group="tmoney-life", group_cap=15000, basis="3사 순수 통신요금 자동납부 · 월 2회, 건당 이용액 5만"),
            "cafe": cat(5, cap=4000, group="tmoney-life", group_cap=15000, basis="지정 커피점 · 일 1·월 8회, 건당 이용액 1만"),
        },
    },
    "네이버페이 라인프렌즈 신한카드": {
        "verifiedOn": "2026-12-12",
        "tags": ["네이버 결제만 2%", "그 외 0.5%"],
        "summary": "네이버 쇼핑·콘텐츠 2% · 그 외 0.5%",
        "conditional": {
            "online": cat(2, unlimited=True, basis="네이버 쇼핑·점내 결제 2%(외부 가맹점 네이버페이 0.5%)"),
            "subscription": cat(2, unlimited=True, basis="네이버 디지털콘텐츠 2%"),
        },
    },
    # ── 하나카드 ────────────────────────────────────────────────────────────
    "하나 스카이패스 아멕스 플래티늄 카드": {
        "verifiedOn": "2026-12-14",
        "tags": ["해외 2마일", "해외 우대 무한도"],
        "summary": "기본 1마일 · 전월 인정액 50만원↑ 해외 2마일 무한도(중복 없음)",
        "maximumPointGroups": {
            "pointUnit": "skypass", "unit": 1000, "replaceBase": True, "rounding": "ceil",
            "groups": [{"keys": ["overseas"], "points": 2, "label": "적격 해외 2마일(전월 50만원 가정)"}],
        },
    },
    "원더카드 2.0 FREE": {
        "verifiedOn": "2026-12-14",
        "tags": ["기본 0.7%", "지정 할인 통합 5만원"],
        "summary": "기본 0.7% 무제한 · 지정 결제 1.2% 또는 쿠팡·마트 2%·버스/지하철 3% 통합 월 5만원",
        "conditional": {
            "general": cat(1.2, unlimited=True, basis="국내 적격 일반 소비를 하나Pay 결제로 가정"),
            "online": cat(2, group="hana-wonder-free", group_cap=50_000, basis="적격 쿠팡 직접 온라인 구매 가정"),
            "mart": cat(2, group="hana-wonder-free", group_cap=50_000, basis="공식 지정 마트 직영점 오프라인 가정"),
            "transit": cat(3, group="hana-wonder-free", group_cap=50_000, basis="적격 시내버스·지하철만 가정"),
        },
    },
    "MOVING카드 ALLDAY모드": {
        "tags": ["지정 쇼핑·교통", "특별 통합 5만", "무실적"],
        "summary": "지정 쇼핑·배달 2%·후불 시내교통 3% 통합 5만P · 2배는 일반·지정 온라인 간편결제만",
        "conditional": {
            "online": cat(2, group="moving-allday", group_cap=50000, basis="지정 온라인쇼핑·식품 2%(이 영역은 2배 대상 아님)"),
            "mart": cat(2, group="moving-allday", group_cap=50000, basis="지정 마트·슈퍼 2%"),
            "dept": cat(2, group="moving-allday", group_cap=50000, basis="신세계·현대·롯데백화점 현장 2%"),
            "delivery": cat(2, group="moving-allday", group_cap=50000, basis="지정 배달앱 2%"),
            "transit": cat(3, group="moving-allday", group_cap=50000, basis="후불 시내버스·지하철 3%"),
        },
    },
    "MOVING카드 ONLINE모드": {
        "tags": ["지정 구독 50%", "일반 0.5%", "푸드 통합 5천"],
        "summary": "전월 50만↑ AI 1만P·디지털 5천P·푸드 통합 5천P까지 50% · 간편결제 연속이용 최대 3%",
        "conditional": {
            "subscription": cat(50, cap=15000, basis="지정 AI(1만P)·디지털(5천P)에 각각 적격 구독이 있는 최대; 디지털만 5천P"),
            "cafe": cat(50, group="moving-online-food", group_cap=5000, basis="스타벅스 지정 결제 50%(패스트푸드와 한도 공유)"),
            "dining": cat(50, group="moving-online-food", group_cap=5000, basis="지정 패스트푸드 50%(스타벅스와 한도 공유)"),
            "online": cat(3, cap=30000, basis="지정 온라인 간편결제, 3일 연속 이용 후 2배 적용일 최대 3%"),
        },
    },
    "MOVING카드 LIFE모드": {
        "tags": ["전월 50만↑", "쇼핑 연속이용 2배", "생활요금 통합 1만"],
        "summary": "전월 50만↑ 쇼핑 10~20%·의료/학원·생활요금·주유 10%·제휴 EV/구독 30%",
        "conditional": {
            "online": cat(20, cap=10000, basis="지정 온라인쇼핑 10%, 3일 연속 이용 후 2배 적용일 20%"),
            "mart": cat(20, cap=10000, basis="지정 오프라인쇼핑 10%, 3일 연속 이용 후 2배 적용일 20%"),
            "general": cat(10, cap=20000, basis="기타 중 지정 의료·학원이 각각 있을 때 최대(각 1만P)"),
            "rent": cat(10, group="moving-life-bills", group_cap=10000, basis="대상 아파트관리비 자동납부 10%"),
            "utility": cat(10, group="moving-life-bills", group_cap=10000, basis="대상 전기·도시가스 자동납부 10%(수도 제외)"),
            "telecom": cat(10, group="moving-life-bills", group_cap=10000, basis="통신 3사 대상 자동납부 10%"),
            "fuel": cat(30, cap=10000, basis="제휴 EV 충전 30% 조건 충족 최대; 지정 일반 주유는 10%, 한도 공유"),
            "subscription": cat(30, cap=10000, basis="지정 디지털구독 자동납부 30%"),
        },
    },
    "MOVING카드 PLAY모드": {
        "tags": ["전월 50만↑", "커피·편의점 연속이용 2배", "모드 고정"],
        "summary": "전월 50만↑ 지정 커피·편의점 연속이용 2배 최대 60%·20% · 쇼핑·패션·배달 각 10%",
        "conditional": {
            "cafe": cat(60, cap=10000, basis="지정 카페 30%, 3일 연속 이용 후 2배 적용일 60%"),
            "cvs": cat(20, cap=10000, basis="지정 편의점 10%, 3일 연속 이용 후 2배 적용일 20%"),
            "online": cat(10, cap=20000, basis="지정 쇼핑·패션에 각각 소비가 있을 때 최대(각 1만P)"),
            "delivery": cat(10, cap=10000, basis="지정 배달앱 10%"),
            "subscription": cat(30, cap=10000, basis="지정 디지털구독 자동납부 30%"),
        },
    },
    "MOVING카드 GLOBAL모드": {
        "tags": ["지정 국내 1~2% 통합 3만", "해외 2% 월 30만", "무실적"],
        "summary": "무실적 · 해외 신용결제 2% 월 30만P · 지정 국내 연속이용 최대 2% 통합 3만P",
        "conditional": {
            "online": cat(2, group="moving-global", group_cap=30000, basis="지정 온라인쇼핑·간편결제 1%, 3일 연속 이용 후 2배 적용일 2%"),
            "mart": cat(2, group="moving-global", group_cap=30000, basis="지정 마트·슈퍼 2배 적용일 2%"),
            "cvs": cat(2, group="moving-global", group_cap=30000, basis="지정 편의점 2배 적용일 2%"),
            "fuel": cat(2, group="moving-global", group_cap=30000, basis="지정 주유·LPG 2배 적용일 2%"),
        },
    },
    # ── 우리카드 ────────────────────────────────────────────────────────────
    "ALL 우리카드 Premium": {
        "tags": ["전월 50만↑ 특별적립", "1P=€0.02", "월 2,000P"],
        "summary": "기본 1P/3천원 · 아코르·해외·커피 2~3P(월 2,000P)",
        "conditional": {
            # Compare only the additional points above the domestic 1P base.
            "general": cat(200 * ALL_WON / 3000, group="all-premium", group_cap=2000 * ALL_WON, stacking=True, basis="적격 아코르 3P 중 일반 기본 1P를 제외한 추가 2P"),
            "dept": cat(100 * ALL_WON / 3000, group="all-premium", group_cap=2000 * ALL_WON, stacking=True, basis="지정 백화점·애슬레저 2P 중 일반 기본 1P를 제외한 추가 1P"),
        },
    },
    "카드의정석2 SHOPPING+": {
        "tags": ["건당 5만원까지", "최대 전월 120만↑", "온라인 4대 PAY"],
        "summary": "전월 120만↑ 온라인 4대 PAY 15%(월 1.6만원)·지정 오프라인 10%(공유 월 2.4만원)",
        "conditional": {
            "online": cat(15, cap=16_000, basis="4대 PAY 대상 온라인 15%, 건당 5만원 단위로 나눠 결제 가정"),
            "mart": cat(10, group="woori-shop-offline", group_cap=24_000, basis="지정 마트·창고형 매장·슈퍼 10%, 건당 5만원까지"),
            "dept": cat(10, group="woori-shop-offline", group_cap=24_000, basis="지정 백화점·아울렛 10%, 건당 5만원까지"),
            "cvs": cat(10, group="woori-shop-offline", group_cap=24_000, basis="지정 편의점 10%, 건당 5만원까지"),
            "cafe": cat(10, cap=5_000, basis="스타벅스·폴바셋 10%, 건당 결제액 1천원까지·월 5천원"),
        },
    },
    "카드의정석 EVERY MILE SKYPASS": {
        "tags": ["해외 1천원당 1마일 추가", "월 추가 1천 마일"],
        "summary": "기본 1천원당 1마일 · 적격 해외 결제는 추가 1마일(월 1천 마일)",
        "maximumMileage": {"keys": ["overseas"], "capMiles": 1_000},
    },
    "카드의정석2 ROUTINE": {
        "tags": ["최대 전월 100만↑", "정기결제만", "해외 반기 한도"],
        "summary": "전월 100만↑ 정기결제 15~30%, 영역별 1만원 · 해외 1.5%는 반기 잔여 6만원 가정",
        "conditional": {
            "rent": cat(15, group="routine-life", group_cap=10_000, basis="아파트관리비 자동납부 15%"),
            "utility": cat(15, group="routine-life", group_cap=10_000, basis="전기·도시가스 자동납부 15%(관리비와 같은 한도)"),
            "telecom": cat(15, cap=10_000, basis="지정 휴대전화 자동납부 15%(월 1건, 합계를 한 건으로 가정)"),
            "subscription": cat(30, cap=20_000, basis="디지털구독·멤버십 30%(두 독립 영역 각 1만원에 나눠 결제 가정)"),
            "general": cat(15, cap=20_000, basis="교육·도서와 지정 렌탈 15%(두 독립 영역 각 1만원에 사용 가정)"),
            "overseas": cat(1.5, cap=60_000, basis="적격 해외 결제 1.5%(반기 잔여 한도 6만원 가정, 구독 입력과 중복 제외)"),
        },
    },
    "카드의정석2 7CORE": {
        "tags": ["지정 7영역", "쇼핑·마트·배달 건당 2만↑", "최대 전월 200만↑"],
        "summary": "전월 200만↑ 지정 7영역 10%, 각 1.2만원·최대 8.4만원 · 업종 조건 충족 가정",
        "conditional": {
            "online": cat(10, cap=12_000, minimum_spend=20_000, basis="지정 온라인몰 공식몰 10%(건당 2만↑)"),
            "mart": cat(10, cap=12_000, minimum_spend=20_000, basis="지정 대형마트 오프라인 10%(건당 2만↑)"),
            "delivery": cat(10, cap=12_000, minimum_spend=20_000, basis="대상 배달앱 내 음식 결제 10%(건당 2만↑)"),
            "cafe": cat(10, cap=12_000, basis="지정 커피 매장·공식앱 대상결제 10%"),
            "general": cat(10, cap=24_000, basis="지정 교육과 병원 10%(각 1.2만원, 두 업종에 나눠 사용 가정)"),
            "fuel": cat(10, cap=12_000, basis="지정 주유소 휘발유·경유·등유 10%"),
        },
    },
    # ── KB국민카드 ─────────────────────────────────────────────────────────
    "굿데이카드": {
        "checkedOn": "2026-12-14",
        "tags": ["전월 결제회수 30/60/120만원", "외식·커피·편의점 한도 공유", "주유 리터당 60원"],
        "summary": "전월 결제회수 60만원 가정 · 주유 리터당 60원, 통신·교통 10%, 지정 외식·커피·편의점 10% 공유 월 5천원",
        "conditional": {
            "fuel": cat(3.5, cap=14_000, basis="리터당 60원 · 기준유가 1,700원 예시(3.5%), 월 이용액 40만원, 일 이용액 10만원 분산 가정"),
            "telecom": cat(10, cap=3000, basis="대상 전화·인터넷·케이블TV 10% · 월 이용액 3만원"),
            "transit": cat(10, cap=5000, basis="후불교통 선택 시 대상 시내버스·지하철 및 택시 · 월 이용액 5만원"),
            "dining": cat(10, group="goodday-food", group_cap=5000, basis="대상 음식점 10% · 커피·편의점·약국과 한도 공유"),
            "cafe": cat(10, group="goodday-food", group_cap=5000, basis="대상 커피 업종 10% · 음식점·편의점·약국과 한도 공유"),
            "cvs": cat(10, group="goodday-food", group_cap=5000, basis="대상 편의점 10% · 음식점·커피·약국과 한도 공유"),
        },
    },
    "KB국민 My WE:SH 카드": {
        "checkedOn": "2026-12-14",
        "tags": ["전월 40만원", "국내 KB Pay 추가", "먹는데 진심 선택 가정"],
        "summary": "국내 KB Pay·대상 음식점/편의점·통신/OTT 각 월 최대 5천원, 먹는데 진심 선택 시 지정 배달·커피 별도 5천원",
        "conditional": {
            "dining": cat(10, group="wesh-food", group_cap=5000, basis="대상 음식점 10% · GS25·CU와 공유, 건당 2,500원"),
            "cvs": cat(10, group="wesh-food", group_cap=5000, basis="GS25·CU 오프라인 10% · 대상 음식점과 공유, 건당 2,500원"),
            "telecom": cat(10, group="wesh-tel", group_cap=5000, basis="지정 이동통신 자동납부 10% · OTT와 공유, 건당 2,500원"),
            "subscription": cat(30, group="wesh-tel", group_cap=5000, basis="지정 OTT 공식 정기결제 30% · 통신과 공유, 건당 2,500원"),
            "delivery": cat(5, group="wesh-pick", group_cap=5000, basis="먹는데 진심 선택 · 지정 배달앱 5%, 커피와 공유"),
            "cafe": cat(5, group="wesh-pick", group_cap=5000, basis="먹는데 진심 선택 · 적격 커피·음료 5%, 배달과 공유"),
        },
        "maximumAddons": [
            dict(keys=KB_PAY_KEYS, rate=10, cap=5000, label="국내 KB Pay 할인",
                 basis="적격 KB Pay 국내 10% · 건당 2,500원, 여러 건 분산 가정 · 음식점 할인과 중복 가능, 공식 OTT·자동납부 제외"),
        ],
    },
    "KB NEED Pay 카드": {
        "checkedOn": "2026-12-12",
        "tags": ["해외겸용", "간편결제 택1", "최대 전월 80만원"],
        "summary": "해외 기본 2% + 건당 2만원↑ 10%(월 3천) · KB Pay 최대 15%(월 3만) · 지정 구독·패션 별도",
        "confirmed": {"overseas": cat(2, unlimited=True, basis="해외겸용 적격 해외 온·오프라인 2%, 실적·한도 없음")},
        "conditional": {
            "subscription": cat(30, cap=5000, basis="지정 디지털 콘텐츠·멤버십 공식 정기결제 · 건당 할인 3천원"),
            "online": cat(5, cap=5000, basis="지정 온라인 패션몰 공식 웹·앱 KB Pay · KB Pay 선택 할인과 중복"),
            "overseas": cat(10, cap=3000, stacking=True, minimum_spend=20000,
                            basis="건당 2만원 이상 해외 10% · AI/인앱과 공유 월 3천원, 해외 기본 2%와 중복"),
        },
        "maximumAddons": [
            dict(keys=KB_PAY_KEYS, rate=15, cap=30000, label="국내 KB Pay 선택 할인",
                 basis="4개 Pay 중 KB Pay 선택 · 전월 80만원 이상 월 3만원, 건당 3천원"),
        ],
    },
    "KB YOU Prime 카드": {
        "tags": ["일상팩/가족팩 택1", "KB Pay 결제", "3구간 5~10천"],
        "summary": "팩별 6영역 5~10% · 영역별 5천",
        "conditional": {
            "fuel": cat(10, cap=5000, basis="일상팩: 주유·충전 10%"),
            "delivery": cat(10, cap=5000, basis="일상팩: 배달 10%(KB Pay)"),
            "telecom": cat(10, cap=5000, basis="일상팩: 통신·보험·앱스토어 10%"),
            "online": cat(5, cap=5000, basis="온라인쇼핑 5%(KB Pay)"),
            "cvs": cat(5, cap=5000, basis="편의점 5%"),
            "general": cat(5, cap=5000, basis="취미·자기관리·학원 5%"),
            "rent": cat(10, cap=5000, basis="가족팩: 관리비·가스·보험 10%"),
            "mart": cat(5, cap=5000, basis="가족팩: 대형마트 5%(건당 5만↑)"),
            "cafe": cat(5, cap=5000, basis="가족팩: 카페 5%"),
        },
    },
    "KB YOU Wish 카드": {
        "checkedOn": "2026-12-12",
        "tags": ["전월 40만↑", "KB Pay 중복", "배달팩 기준"],
        "summary": "KB Pay·음식점 10% 중복 가능 · 통신 10%/OTT 30% 공유 · 배달팩 5%",
        "conditional": {
            "dining": cat(10, group="wish-food", group_cap=5000, basis="대상 음식점 10% · 건당 2,500원"),
            "cvs": cat(10, group="wish-food", group_cap=5000, basis="GS25·CU 오프라인 10% · 건당 2,500원"),
            "telecom": cat(10, group="wish-tel", group_cap=5000, basis="이동통신 자동납부 10% · 건당 2,500원"),
            "subscription": cat(30, group="wish-tel", group_cap=5000, basis="지정 OTT 공식 정기결제 30% · 건당 2,500원"),
            "delivery": cat(5, group="wish-pick", group_cap=5000, basis="배달팩: 지정 배달앱 5% · 카페와 공유"),
            "cafe": cat(5, group="wish-pick", group_cap=5000, basis="배달팩: 적격 커피·음료 5% · 배달과 공유"),
        },
        "maximumAddons": [
            dict(keys=KB_PAY_KEYS, rate=10, cap=5000, label="국내 KB Pay 할인",
                 basis="대상 국내 KB Pay 10% · 건당 2,500원 · 적격 음식점·위시 픽 등과 중복"),
        ],
    },
    "K-패스카드": {
        "checkedOn": "2026-12-14",
        "tags": ["모두의카드 표기", "전월 30만↑", "생활 건당 1만↑"],
        "summary": "버스·지하철 10% · 적격 생활 5%+KB Pay 5% · 생활 건당 1만원(약국·영화 미산정)",
        "conditional": {
            "transit": cat(10, cap=5000, basis="적격 버스·지하철 10% · 월 5천원"),
            **{
                key: cat(5, group="kb-kpass-life", group_cap=5000, minimum_spend=10000, basis=basis)
                for key, basis in {
                    "telecom": "SKT·KT·LG U+·Liiv M 이동통신 자동납부",
                    "cafe": "등록 커피 업종",
                    "cvs": "등록 편의점 업종",
                    "dining": "등록 패스트푸드 업종만",
                }.items()
            },
        },
        "maximumAddons": [
            dict(keys=["cafe", "cvs", "dining"], rate=5, cap=5000, minimumSpend=10000,
                 label="생활서비스 KB Pay 추가 5%",
                 basis="대상 커피·편의점·패스트푸드 KB Pay 건당 1만원↑ · 추가 월 5천원"),
        ],
    },
    "WE:SH Travel": {
        "tags": ["지정 가맹점·KB Pay", "건당 1만원", "전월 국내 120만원 가정"],
        "summary": "KB Pay 적격 쇼핑·커피·편의점 10% · 통합 월 최대 3만원",
        "conditional": {
            key: cat(10, group="wesh-travel", group_cap=30000, basis=basis)
            for key, basis in {
                "online": "지정 온라인 쇼핑·패션 10%",
                "cafe": "대상 커피 결제 10%",
                "cvs": "GS25·CU 대상 오프라인 10%",
            }.items()
        },
    },
    "쿠팡 와우카드": {
        "checkedOn": "2026-12-12",
        "tags": ["쿠팡 대상액 입력", "월 2만/2천"],
        "summary": "쿠팡 2%(월 2만)·그 외 0.2%",
        "conditional": {
            "online": cat(2, cap=20000, basis="쿠팡·쿠팡이츠·쿠팡플레이 대상 결제 2%"),
        },
    },
    # ── NH농협카드 ─────────────────────────────────────────────────────────
    "별다줄카드": {
        "checkedOn": "2026-12-13",
        "tags": ["온라인 기본·더블 공유", "생활 6개 한도 분리"],
        "summary": "전월 30만 기준 적격 온라인 7% 월 7천 · 최대는 전월 150만, 지정 온라인 14% 월 2만 및 생활 5% 각 2천",
        "conditional": {
            "online": dict(cat(14, cap=20000, basis="지정 더블 온라인 14%(일반 온라인 7%와 월 2만 공유)"), noResidual=True),
            **{key: cat(5, cap=2000, basis=basis) for key, basis in {
                "transit": "실물 후불 버스·지하철 5%",
                "cafe": "지정 커피 직접 결제 5%",
                "cvs": "지정 편의점 현장 5%",
                "telecom": "지정 3사 통신 자동납부 5%",
                "delivery": "지정 배달 앱 직접 카드결제 5%",
                "subscription": "지정 공식 정기결제 5%",
            }.items()},
        },
    },
    "zgm 할인카드": {
        "tags": ["전월 40만↑", "기본 통합 4만", "생활 통합 2만"],
        "summary": "전월 40만↑ 기본 국내 1%·해외 2% 통합 4만(일 1만), 지정 생활 10~30% 통합 2만",
        "confirmed": {
            key: cat(2 if key == "overseas" else 1, unlimited=True,
                     group="nh-discount-base", group_cap=40000,
                     basis="국내 1%·해외 2% 기본 통합 월 4만·일 1만(월 합계는 적격 거래 분산 가정)")
            for key in ("telecom", "cafe", "cvs", "subscription", "dining", "delivery",
                        "online", "mart", "dept", "fuel", "overseas", "general")
        },
        "conditional": {
            "rent": dict(cat(10, cap=5000, group="nh-life-all", group_cap=20000,
                             basis="아파트관리비 자동납부 10%(전기·도시가스와 공유 5천)"),
                         subGroup="nh-life-bills", subGroupCap=5000),
            "utility": dict(cat(10, cap=5000, group="nh-life-all", group_cap=20000,
                                basis="주택용 전기·도시가스 자동납부 10%(수도 제외)"),
                            subGroup="nh-life-bills", subGroupCap=5000),
            "telecom": cat(10, cap=5000, group="nh-life-all", group_cap=20000, basis="통신 3사 이동통신 자동납부 10%(TV·인터넷·알뜰폰 제외)"),
            "online": cat(10, cap=5000, group="nh-life-all", group_cap=20000, basis="쿠팡·컬리·오아시스마켓 새벽배송 대상 10%"),
            "mart": cat(10, cap=5000, group="nh-life-all", group_cap=20000, basis="지정 대형마트 오프라인 10%"),
            "general": cat(10, cap=10000, group="nh-life-all", group_cap=20000, basis="보험·반려동물 양쪽 적격 결제 시 최대(각 5천)"),
            "subscription": cat(30, cap=5000, group="nh-life-all", group_cap=20000, basis="지정 디지털구독 자동납부 30%"),
        },
    },
    "zgm.play카드": {
        "checkedOn": "2026-12-13",
        "removeConfirmed": ["general"],
        "tags": ["오프라인 타입 예시", "가맹점·거래 문턱 적용"],
        "summary": "오프라인 타입 대중교통 월 5천 + 적격 공통 할인 · 온라인 타입·영화 등 식별 불가 혜택 미합산",
        "conditional": {
            "transit": cat(10, cap=5000, basis="오프라인 타입: 시내버스·지하철 10%"),
            "cafe": cat(30, cap=5000, minimum_spend=5000, basis="대상 커피 30%(건당 5천↑, 월 2회)"),
            "dining": cat(20, cap=5000, minimum_spend=5000, basis="오프라인 패스트푸드 20%(건당 5천↑, 월 2회)"),
            "cvs": cat(5, cap=5000, minimum_spend=5000, basis="CU·GS25 현장 5%(건당 5천↑, H&B 공유)"),
            "online": cat(5, cap=5000, minimum_spend=20000, basis="지정 온라인 쇼핑·서점 5%(건당 2만↑, 일 1회)"),
        },
    },
    "zgm.streaming카드": {
        "checkedOn": "2026-12-13",
        "tags": ["구독 정기결제", "가맹점별 월 1회", "월 2만"],
        "summary": "스트리밍 50%·멤버십 7천·스타벅스 50% · 월 2만",
        "conditional": {
            "subscription": cat(50, cap=5000, basis="지정 스트리밍 공식 결제 50%(건별 1만원 이상이면 5천원까지, 가맹점별 월 1회)"),
            "general": cat(0, cap=7000, basis="네이버플러스·쿠팡와우 등 멤버십 7,000원"),
            "cafe": cat(50, cap=5000, basis="스타벅스 사이렌오더 50%(월 2회)"),
            "online": cat(5, cap=3000, minimum_spend=20000, basis="지정 간편결제의 국내 온라인 결제 5%(건당 2만↑, 일 1회, 중복 제외)"),
        },
    },
    "올바른 FLEX 카드": {
        "checkedOn": "2026-12-13",
        "tags": ["전월 30만↑", "일·월 횟수 제한", "짝별 공유 한도"],
        "summary": "커피 월 1만·영화 월 5천 · 스트리밍/배달, 교통/통신, 쇼핑/편의점은 짝별 월 5천 공유 · NH pay 별도 미산정",
        "conditional": {
            "cafe": cat(50, cap=10000, basis="스타벅스 50%(일 1회·월 2회, 일 5천/월 1만)"),
            "subscription": cat(20, group="flex-stream-food", group_cap=5000, minimum_spend=7000, basis="유튜브·넷플릭스·멜론 정기결제 20%, 건당 7천↑"),
            "delivery": cat(10, group="flex-stream-food", group_cap=5000, minimum_spend=15000, basis="지정 배달앱 10%, 건당 1.5만↑"),
            "general": cat(30, cap=5000, minimum_spend=10000, basis="CGV·롯데시네마 30%, 건당 1만↑"),
            "transit": cat(7, group="flex-transit-tel", group_cap=5000, basis="실물 후불 지하철·버스 7%"),
            "telecom": cat(7, group="flex-transit-tel", group_cap=5000, basis="통신 3사 자동납부 7%, 월 1회"),
            "online": cat(5, group="flex-shopping", group_cap=5000, minimum_spend=20000, basis="지정 온라인몰 5%, 건당 2만↑"),
            "cvs": cat(5, group="flex-shopping", group_cap=5000, minimum_spend=5000, basis="CU·GS25 5%, 건당 5천↑"),
        },
    },
    "K-패스카드(신용)": {
        "tags": ["NH 모두의카드(신용)", "모빌리티 10%", "월 최대 3.3만"],
        "summary": "모빌리티 10%·라이프① 5%·라이프② 10% · 월 3.3만",
        "conditional": {
            "transit": cat(10, group="nh-modu-mob", group_cap=10000, basis="버스·지하철·택시·철도 10%"),
            "general": cat(10, group="nh-modu-mob", group_cap=10000, basis="렌터카·전기차충전 10%"),
            "online": cat(5, group="nh-modu-life", group_cap=5000, basis="오픈마켓·배달앱 5%"),
            "telecom": cat(5, group="nh-modu-life", group_cap=5000, basis="통신 자동납부 5%(월 1회)"),
            "cafe": cat(10, cap=2000, basis="커피 10%(건당 1만↑, 월 2회·2천)"),
            "cvs": cat(10, cap=1000, basis="편의점 10%(월 1천)"),
        },
    },
    "NH 모두의카드(신용)": {
        "tags": ["NH 모두의카드(신용)", "모빌리티 10%", "월 최대 3.3만"],
        "summary": "모빌리티 10%·라이프① 5%·라이프② 10% · 월 3.3만",
        "conditional": {
            "transit": cat(10, group="nh-modu2-mob", group_cap=10000, basis="버스·지하철·택시·철도 10%"),
            "general": cat(10, group="nh-modu2-mob", group_cap=10000, basis="렌터카·전기차충전 10%"),
            "online": cat(5, group="nh-modu2-life", group_cap=5000, basis="오픈마켓·배달앱 5%"),
            "telecom": cat(5, group="nh-modu2-life", group_cap=5000, basis="통신 자동납부 5%(월 1회)"),
            "cafe": cat(10, cap=2000, basis="커피 10%(건당 1만↑, 월 2회·2천)"),
            "cvs": cat(10, cap=1000, basis="편의점 10%(월 1천)"),
        },
    },
    "zgm.일본여행중 카드": {
        "checkedOn": "2026-12-13",
        "tags": ["건당 1만원↑", "일반 적립 월 3만P", "일본 현장 10% 별도"],
        "summary": "건당 1만원↑ · 적격 국내 0.5~1%·일본 현장 외 해외 1.5% 월 3만P · 일본 현장 10%(전월 30만·연 10만P)는 미산정",
        "maximumCap": 30_000,
        "conditional": {
            **{key: cat(0.5, minimum_spend=10_000, unlimited=True, basis="건당 1만원 이상 적격 일반 국내 결제")
               for key in ("general", "telecom", "cafe", "cvs", "subscription", "dining", "delivery", "fuel")},
            **{key: cat(1, minimum_spend=10_000, unlimited=True, basis="건당 1만원 이상 지정 가맹점·공식 채널")
               for key in ("online", "dept", "mart")},
            "overseas": cat(1.5, minimum_spend=10_000, unlimited=True, basis="JCB 적격 해외 건당 1만원 이상, 일본 오프라인 제외"),
        },
    },
    "클래시 트래블카드": {
        "checkedOn": "2026-12-13",
        "tags": ["해외 3~4%", "국내 건당 1만원↑ 1.2%", "통합 월 10만P"],
        "summary": "적격 해외 기본 3%·국내 전월 인정액 100만원 초과 4% · 국내 건당 1만원↑ 1.2% · 통합 월 10만P",
        "maximumPrior": 1_000_001,
        "maximumCap": 100_000,
        "conditional": {
            **{key: cat(1.2, minimum_spend=10_000, unlimited=True, basis="건당 1만원 이상 적격 국내 결제")
               for key in ("general", "telecom", "cafe", "cvs", "subscription", "dining", "delivery", "fuel",
                           "online", "dept", "mart", "transit", "rent", "utility", "tax")},
            "overseas": cat(4, unlimited=True, basis="국내 전월 인정액 100만원 초과인 적격 해외 결제"),
        },
    },
    "zgm Easy": {
        "checkedOn": "2026-12-13",
        "tags": ["무실적", "온라인 2%·오프라인 1%"],
        "summary": "온라인 2%·오프라인 1%·해외 1% · 무실적",
        "confirmed": {
            "online": cat(2, unlimited=True, basis="국내 온라인 결제 2%(무실적·월 10만P 통합)"),
        },
        "conditional": {},
    },
    # ── BC·IBK·롯데 ─────────────────────────────────────────────────────────
    "신세계 BC 바로 SEVEN FLEX": {
        "checkedOn": "2026-12-13",
        "tags": ["지정 가맹점 7%", "전월 30/60/90/120만", "통합 최대 5만"],
        "summary": "전월 120만원 가정 · 지정 7%, PAY 월 1.5만·다른 영역 각 2만·합계 월 5만(중복 제외)",
        "maximumPrior": 1_200_000,
        "maximumCap": 50_000,
        "conditional": {
            "dept": cat(7, cap=20_000, basis="지정 신세계백화점·아울렛 직결제만, 임대매장 제외"),
            "online": cat(7, cap=15_000, basis="지정 PAY 온라인 결제 가정, FLEX의 W Concept은 별도 합산하지 않음"),
            "cafe": cat(7, group="seven-yummy", group_cap=20_000, basis="지정 커피전문점 직접 결제"),
            "cvs": cat(7, group="seven-yummy", group_cap=20_000, basis="지정 편의점 직접 결제"),
            "telecom": cat(7, group="seven-daily", group_cap=20_000, basis="3사 휴대폰 자동납부 첫 적격 건"),
            "transit": cat(7, group="seven-daily", group_cap=20_000, basis="적격 후불 버스·지하철(택시 미산정)"),
            "subscription": cat(7, group="seven-daily", group_cap=20_000, basis="넷플릭스·유튜브 프리미엄 직접 정기결제"),
        },
    },
    "BC 바로 On&Off 카드": {
        "checkedOn": "2026-12-13",
        "tags": ["전월 30/60/90만", "국내 건당 1천원", "해외 월 5천원 별도"],
        "summary": "해외 10% 별도 월 5천원 · 국내 전월 90만원 가정, 영역별 1.5만·합계 3.5만(택시 미산정)",
        "maximumPrior": 900_000,
        "maximumDomesticCap": 35_000,
        "conditional": {
            "online": cat(10, cap=15_000, basis="대상 국내 온라인/지정 페이, 건당 할인 1천원 내 분산 가정"),
            "dining": cat(10, group="onoff-food", group_cap=15_000, basis="식당 직접 결제, 건당 할인 1천원 내 분산 가정"),
            "cafe": cat(10, group="onoff-food", group_cap=15_000, basis="커피전문점 직접 결제, 건당 할인 1천원 내 분산 가정"),
            "transit": cat(10, cap=4_000, basis="적격 시내버스·지하철 각각 월 2천원, 택시 미산정"),
        },
    },
    "모두의카드": {
        "checkedOn": "2026-12-13",
        "tags": ["전월 30/60/100만", "통합 1~3만", "교통 하위한도 7천~1.5만"],
        "summary": "전월 100만원 가정 · 교통·OTT 15%, 지정 카페/편의점/통신 5% · 월 통합 3만원(해외 미산정)",
        "maximumPrior": 1_000_000,
        "conditional": {
            "transit": cat(15, cap=15_000, group="bc-modu", group_cap=30_000, basis="적격 시내버스·지하철, 통합 내 월 1.5만원"),
            "subscription": cat(15, group="bc-modu", group_cap=30_000, basis="지정 OTT·음악 서비스의 직접 정기결제"),
            "cafe": cat(5, group="bc-modu", group_cap=30_000, basis="지정 카페 직접 결제, 건당 3천원 이상", minimum_spend=3_000),
            "cvs": cat(5, group="bc-modu", group_cap=30_000, basis="지정 편의점 현장 결제, 건당 5천원 이상", minimum_spend=5_000),
            "telecom": cat(5, group="bc-modu", group_cap=30_000, basis="3사 적격 카드 자동이체"),
        },
    },
    "BC 바로 케이뱅크 히든카드": {
        "checkedOn": "2026-12-13",
        "tags": ["케이뱅크 계좌 필요", "국내 건당 1만원 이상", "해외 무실적·무한도"],
        "summary": "해외 Mastercard 2% 무실적·무한도 · 국내 지정 온라인 페이 6%, 전월 150만원 가정으로 월 4만원",
        "maximumPrior": 1_500_000,
        "confirmed": {
            "overseas": cat(2, unlimited=True, basis="Mastercard 해외 적격 원화 거래원금 2% · 무실적·무한도"),
        },
        "conditional": {
            "online": cat(6, cap=40_000, basis="네이버·카카오·쿠팡페이 국내 온라인, 건당 1만↑·할인 3천원 이내 분산 가정", minimum_spend=10_000),
        },
    },
    "IBK포인트3.8 (신용)": {
        "checkedOn": "2026-12-14",
        "tags": ["전월 50만원", "해외·지정 온라인 별도 한도", "유류·LPG 이용액 월 100만"],
        "summary": "기본 1.5% + 해외 5%·지정 온라인 0.5% 추가(각 월 1.5만/1만P) · 유류·LPG 이용액 월 100만원까지",
        "confirmed": {"fuel": cat(1.5, cap=15000, basis="유류·LPG 합산 이용액 월 100만원까지 기본 1.5%")},
        "conditional": {
            "overseas": cat(5, cap=15000, stacking=True, basis="해외 기본 외 5% 추가 적립(추가 월 1.5만 한도)"),
            "online": cat(0.5, cap=10000, stacking=True, basis="쿠팡·G마켓 등 기본 외 0.5% 추가 적립"),
        },
    },
    "I-ALL": {
        # Special merchants are not eligible for ALL, including above the cap.
        "removeConfirmed": ["online", "delivery", "mart", "fuel", "cafe", "cvs", "telecom", "subscription"],
        "tags": ["전월 100만원·3개월 매달 50만원 가정", "지정 영역 통합 4만원"],
        "summary": "일반 적격 0.5% · 지정 생활 1.5%·멤버십 7%(통합 월 최대 4만원)",
        "conditional": {
            **{
                key: cat(1.5, group="iall-special", group_cap=40000, basis=basis)
                for key, basis in {
                    "online": "지정 온라인몰·홈쇼핑",
                    "delivery": "지정 배달 공식 앱",
                    "mart": "지정 대형마트 오프라인",
                    "cafe": "지정 커피 브랜드",
                    "cvs": "지정 편의점 오프라인",
                    "transit": "대상 버스·지하철",
                    "telecom": "지정 이동통신 자동납부",
                }.items()
            },
            "fuel": cat(1.5, cap=7500, group="iall-special", group_cap=40000, basis="국내 주유·충전 인정액 50만원"),
            "subscription": cat(7, group="iall-special", group_cap=40000, basis="지정 OTT·온라인 멤버십 정기결제"),
        },
    },
    "K-패스 (신용)": {
        "checkedOn": "2026-12-14",
        "tags": ["전월 20만↑", "지정 주유·통신·외식", "건별 교통 미산정"],
        "summary": "대중교통 건당 100~300원·일반교통 5%는 월 합계에서 미산정 · 지정 주유·통신·외식만 계산",
        "conditional": {
            "fuel": cat(2.35, cap=9400, basis="GS칼텍스 40원/L · 1,700원/L 예시, 1회 10만원·서로 다른 날 월 4회 가정"),
            "telecom": cat(3, cap=1200, basis="SKT·KT·LG U+ 자동납부 최초 승인건 기준(월 1회)"),
            "dining": cat(10, cap=10000, basis="아웃백·빕스 통합 월 1회 · 1회 인정액 10만원"),
        },
    },
    "LOCA 365 카드": {
        "tags": ["전월 50만↑", "생활 건당 2만↑", "영역별 월 5천"],
        "summary": "관리비·전기/가스·통신·교통·배달 등 10% · 건당 2만↑ · 지정 스트리밍 월 1회",
        "conditional": {
            "rent": cat(10, cap=5000, minimum_spend=20000, basis="아파트관리비 자동납부 10%"),
            "utility": cat(10, cap=5000, minimum_spend=20000, basis="가정용 전기·도시가스 자동납부 10%(수도 제외)"),
            "telecom": cat(10, cap=5000, minimum_spend=20000, basis="지정 이동통신 자동납부 10%(월 1회)"),
            "transit": cat(10, cap=5000, minimum_spend=20000, basis="시내버스·지하철 대상 청구액 10%"),
            "delivery": cat(10, cap=5000, minimum_spend=20000, basis="지정 배달앱 결제 10%"),
            "subscription": cat(100, cap=1500, basis="지정 스트리밍 직접 정기결제 1회, 할인 최대 1,500원"),
        },
    },
    "LOCA LIKIT Eat": {
        "tags": ["전월 40만↑", "4영역 통합 1.3만"],
        "summary": "등록 음식점·지정 배달앱·커피·멤버십 60% · 월 1.3만 공유",
        "conditional": {
            "dining": cat(60, group="loca-eat", group_cap=13000, basis="등록 음식점 60%"),
            "delivery": cat(60, group="loca-eat", group_cap=13000, basis="배달앱 60%"),
            "cafe": cat(60, group="loca-eat", group_cap=13000, basis="지정 커피 60%"),
            "subscription": cat(60, group="loca-eat", group_cap=13000, basis="멤버십 60%"),
        },
    },
    "LOCA LIKIT Play": {
        "tags": ["전월 40만↑", "4영역 통합 1.3만"],
        "summary": "지정 주유·스트리밍·멤버십 60% · 월 1.3만 공유(영화는 일반 소비에서 미산정)",
        "conditional": {
            "fuel": cat(60, group="loca-play", group_cap=13000, basis="주유 60%(LPG 제외)"),
            "subscription": cat(60, group="loca-play", group_cap=13000, basis="스트리밍·멤버십 60%"),
        },
    },
    "디지로카 London": {
        "tags": ["즉시결제·Weekly 조건", "추가 1%"],
        "summary": "기본 0.7% + 즉시결제/Weekly 1% 추가",
        "conditional": {
            key: cat(1, stacking=True, unlimited=True, basis="적격 일시불을 5영업일 이내 즉시결제 또는 Weekly 전액 출금한 경우 1% 추가")
            for key in ("telecom", "cafe", "cvs", "subscription", "dining", "delivery",
                        "online", "mart", "dept", "fuel", "general", "overseas")
        },
    },
}

# 공식 상품 안내로 수치와 한도를 다시 확인한 최대 적립·할인 규칙.
STANDARD_KEYS = ("telecom", "cafe", "cvs", "subscription", "dining", "delivery",
                 "online", "mart", "dept", "fuel", "general", "overseas")


def whole_transaction_tiers(tiers, reason):
    # 한 건의 총액이 속한 구간을 적용한다. 업종 간 금액은 한 결제로 합치지 않는다.
    return {key: {**cat(tiers[0][1], basis=reason, unlimited=True),
                  "spendTiers": tiers} for key in STANDARD_KEYS}


LAYERS.update({
    "디지로카 Las Vegas": {
        "summary": "국내외 건당 0.5~2% · 10/30/50만원 구간 · 월 통합 10만원",
        "maximumCap": 100_000,
        "conditional": whole_transaction_tiers([[0, .5], [100_000, 1], [300_000, 1.5],
                                                  [500_000, 2]], "국내외 적격 결제 건당 할인율"),
    },
    "IBK포인트(신용)": {
        "checkedOn": "2026-12-14",
        "tags": ["전월 50만원", "건당 0.6~3.3%", "국내외 통합 월 5만P"],
        "summary": "국내외 건당 0.6~3.3% · 10/30/70/100만원 구간 · 월 통합 5만P",
        "maximumCap": 50_000,
        "conditional": whole_transaction_tiers([[0, .6], [100_000, .8], [300_000, 1.1],
                                                  [700_000, 2.2], [1_000_000, 3.3]], "적격 결제 건당 적립률"),
    },
    "zgm Easy": {
        "summary": "국내 온라인 2%·나머지 적격 결제 1% · 월 통합 10만P",
        "maximumCap": 100_000,
        "conditional": {key: cat(2, unlimited=True, basis="NH 업종코드상 국내 온라인")
                        for key in ("online", "delivery", "subscription")},
    },
    "I-Mileage (대한항공)": {
        "checkedOn": "2026-12-13",
        "summary": "전월 50만원 · 적격 해외 1천원당 추가 1마일(월 2천 마일 공유) · 국내면세·스타벅스 별도 미산정",
    },
    "HERITAGE Smart [대한항공 마일리지형]": {
        "checkedOn": "2026-12-13",
        "summary": "국내 1천원당 1마일·해외 2마일 · 전월 50만원이면 적격 국내 KB Pay 추가, 월 2천 마일",
        "conditional": {key: cat(0.5, group="heritage-kbpay", group_cap=20_000, stacking=True,
                                 basis="적격 국내 KB Pay 2천원당 1마일 추가 · 결제 합계 추정")
                        for key in KB_PAY_KEYS},
    },
    "BeV V카드(스카이패스형)": {
        "checkedOn": "2026-12-13",
        "summary": "전월 50만원 · 1,500원당 평일 1.2·주말 1.5마일 · 월 3만 마일(호텔·골프·면세 특별분 미산정)",
        "maximumCap": 300_000,
        "conditional": {key: cat(1, unlimited=True, basis="금~일 적격 일반 사용 1,500원당 1.5마일 · 월 소비 합계 추정")
                        for key in [*KB_PAY_KEYS, "overseas", "rent", "telecom", "subscription"]},
    },
    "삼성카드 & MILEAGE PLATINUM (스카이패스)": {
        "checkedOn": "2026-12-15",
        "summary": "무실적 · 기본 1천원당 1마일 · 지정 영역 추가 1마일(추가 월 2천 마일 공유, 택시 미산정)",
        "conditional": {key: cat(1, group="samsung-skypass", group_cap=20_000, stacking=True,
                                 basis="기본 적립과 별도로 지정 특별적립 가맹점 이용 가정")
                        for key in ("dept", "fuel", "cafe", "cvs")},
    },
    "대한항공카드 the First Edition2": {
        "summary": "외화 해외·국내 지정 업종 1천원당 3마일 · 각각 월 6천 마일",
        "conditional": {
            "overseas": cat(3, cap=60_000, basis="외화 결제 해외 가맹점"),
            "dept": cat(3, group="first-domestic", group_cap=60_000, basis="국내 지정 백화점"),
        },
    },
    **{name: {"summary": "외화 결제 해외 1천원당 2마일 · 월 4천 마일 한도",
              "conditional": {"overseas": cat(2, cap=40_000, basis="외화 결제 해외 가맹점")}}
       for name in ("대한항공카드 060", "대한항공카드 120")},
})


# 월 소비 입력에서 구분 가능한 업종만 반영. 호텔/직판 항공/골프에는 독립 입력이 없다.
LAYERS.update({
    "메리어트 본보이™ 더 베스트 신한카드": {
        "summary": "전월 국내 30만원 · 적격 해외 일시불·지정 카페 1천원당 3P",
        "maximumPointGroups": {
            "pointUnit": "marriott",
            "unit": 1000,
            "replaceBase": True,
            "groups": [{"keys": ["overseas", "cafe"], "points": 3,
                        "label": "해외 일시불·지정 카페 특별 적립"}],
        },
    },
    "메리어트 본보이 더 프레스티지™ 삼성카드": {
        "summary": "전월 100만원 · 적격 해외 1,500원당 6P · 지정 백화점 4P",
        "maximumPointGroups": {
            "pointUnit": "marriott",
            "unit": 1500,
            "basicPoints": 2,
            "tierPointsBudget": 10_000,
            "groups": [
                {"keys": ["overseas"], "points": 6, "label": "해외 추가 적립"},
                {"keys": ["dept"], "points": 4, "label": "지정 백화점 추가 적립"},
            ],
        },
    },
})


LAYERS.update({
    "the OPUS silver": {
        "summary": "전월 50만원 · 지정 백화점·온라인 2% / 적격 해외 3% · 각 통합 5만P",
        "conditional": {
            "dept": cat(2, group="opus-1", group_cap=50_000, basis="지정 백화점 오프라인 결제"),
            "online": cat(2, group="opus-1", group_cap=50_000, basis="지정 쇼핑몰 공식 온라인 결제"),
            "overseas": cat(3, cap=50_000, basis="적격 해외 일시불(한도 초과 적립 없음)"),
        },
    },
    "신한카드 Hi-Point Plan+": {
        "summary": "최대: 전월 150만원 이상 · 기본 2%·지정 생활 6% · 통합 7만P",
        "maximumPrior": 1_500_000,
        "maximumCap": 70_000,
        "conditional": {key: cat(6, unlimited=True, basis="전월 150만원 이상 · 지정 가맹점·자동납부")
                        for key in ("mart", "fuel", "cafe", "telecom")},
    },
    "신한카드 Point Plan": {
        "summary": "최대: 전월 120만원 · 국내 건당 0.5~3% + 지정 SOL페이 0.1% · 일반월 5만P",
        "maximumPrior": 1_200_000,
        "maximumCap": 50_000,
        "conditional": {
            key: {**cat(.6, unlimited=True, basis="국내 적격 결제 한 건 · 지정 SOL페이"),
                  "spendTiers": [[0,.6],[30_000,.8],[100_000,1.1],[300_000,2.1],[1_000_000,3.1]]}
            for key in STANDARD_KEYS if key not in ("overseas", "telecom")
        },
    },
})


LAYERS.update({
    "zgm.the pay": {
        "summary": "국내외 1% · 국내 적격 NH페이 온라인 1.7% · 간편결제 월 10만원",
        "conditional": {"online": cat(1.7, cap=100_000, basis="국내 적격 온라인 NH페이 · 일반 할인과 중복 없음")},
    },
    "디지로카 Paris": {
        "summary": "전월 50만원 · 지정 온라인몰 2%, 해당 멤버십 정상 결제 시 5% · 이용액 월 200만원",
        "conditional": {"online": cat(5, cap=100_000, basis="적격 온라인몰 및 카드로 정상 결제한 해당 멤버십")},
    },
    "신한카드 The ACE BLUE LABEL": {
        "summary": "대한항공 1,500원당 1마일 · 적격 해외 오프라인 1%·GS칼텍스 3% 별도 적립",
        "conditional": {
            "overseas": cat(1, unlimited=True, stacking=True, basis="적격 오프라인 해외 가맹점 마이신한포인트"),
            "fuel": cat(3, cap=9_000, stacking=True, basis="GS칼텍스 휘발유·경유 등 · 적격 결제액 월 30만원"),
        },
    },
    "LOCA LIKIT 1.5": {"summary": "전월실적·한도 없이 국내 0.8%·적격 해외 1.5%"},
    "LOCA LIKIT 2.0": {"summary": "전월실적·한도 없이 국내 1.2%·적격 해외 2%"},
    "카드의정석2 SUPER": {"summary": "전월실적 없이 적격 국내외 2% · 월 통합 10만원"},
    "트래블로그 SKYPASS 신용카드": {"summary": "적격 국내외 신용결제 1,500원당 1마일 · 한도 없음"},
})


# Monthly inputs do not identify airline/OTA merchants or payment method.
# Model the selectable Hana Pay uplift only on eligible domestic shopping
# categories, never on overseas spend already assigned the 3% tier.
for _travlog in ("트래블로그 신용카드", "트래블로그+(플러스) 신용카드"):
    LAYERS[_travlog] = {
        "checkedOn": "2026-12-14",
        "summary": "전월실적 없음 · 적격 해외 3%(월 5만P 공유) · 지정 하나Pay 1.3%",
        "conditional": {
            key: cat(1.3, unlimited=True, basis="적격 국내 하나Pay 사용 가정 · 1%와 중복 없음")
            for key in KB_PAY_KEYS
        },
    }

# 기존 기본 산식은 Hilton 비교 단가를 적용한다. 건별 계산기 내부의
# 포인트 배율을 원화 적립률로 읽던 일반 조건부 표시 대신 공식 단위를 표시한다.
for _hilton_name, _overseas, _travel in (
    ("힐튼 아너스 아멕스", 4, 4),
    ("힐튼 아너스 아멕스 프리미엄", 8, 6),
):
    LAYERS[_hilton_name] = {
        "checkedOn": "2026-12-11",
        "summary": (
            f"1,500원당 국내 2P·해외 {_overseas}P · "
            f"힐튼 호텔 {_overseas}P·대상 항공/오프라인 면세 {_travel}P(월 입력에서 별도 미산정)"
        ),
    }


# Our overseas input does not distinguish foreign-currency direct purchases
# from domestic-currency billing or wallet purchases. The official higher
# rate therefore replaces the base on eligible overseas spend in the max
# layer only; above each product's overseas cap, the base stays in place.
for _amex_name, _points, _cap in (
    ("American Express® Green Card Edition2", 2, 2_000),
    ("American Express® Gold Card Edition2", 3, 4_500),
    ("American Express The Platinum Card® Edition2", 5, 15_000),
):
    LAYERS[_amex_name] = {
        "checkedOn": "2026-12-15" if _points == 5 else "2026-12-14",
        "summary": f"전월 50만원 · 기본 1천원당 1 MR · 적격 해외 외화 결제 {_points} MR(해외 영역 월 {_cap:,} MR)",
        "conditional": {
            "overseas": cat(
                _points * VALUES["mr"][1] / 10,
                cap=_cap * VALUES["mr"][1],
                basis="해외 가맹점 외화 직접 결제 가정 · 기본과 중복 없음 · 한도 이후 기본율",
            ),
            "transit": cat(VALUES["mr"][1] / 10, unlimited=True,
                           basis="적립 대상 시내버스·지하철 기본율 · 고속버스·하이패스 제외"),
        },
    }

# 이름 변경: 2026-12-10 공식 페이지 기준 상품명
RENAMES = {
    "K-패스 삼성카드": ("모두의카드 삼성카드", "AAP1830"),
}


def layer_for(name):
    return LAYERS.get(name)


def condition_tags(name):
    spec = LAYERS.get(name) or {}
    return spec.get("tags") or []


def condition_summary(name, rules, labels):
    spec = LAYERS.get(name) or {}
    if spec.get("summary"):
        return spec["summary"]
    if not rules:
        return "현재 반영된 추가 산식 없음"
    # 요약이 없는 규칙도 단순 '혜택 있음' 대신 계산에 쓰는 업종·율을 보여준다.
    ordered = sorted(rules.items(), key=lambda item: -item[1]["rate"])
    items = [f'{labels[key]} {rule["rate"]:.3g}%' for key, rule in ordered[:3]]
    remaining = len(ordered) - len(items)
    return " · ".join(items) + (f" 외 {remaining}개 업종" if remaining else "") + " (조건 충족 시)"
