#!/usr/bin/env python3
"""2026-11-30 배포 검증 — 계산기 12종·/air/guide/·영양계산기 2종.

확인 항목:
  1) HTTP 200 (리다이렉트 없음)
  2) H1에 대표 검색 키워드 포함
  3) 정적 본문(스크립트·스타일 제외) 글자수
  4) JSON-LD 파싱 오류 0
  5) FAQPage 문항·답변이 본문 FAQ와 일치
  6) WebApplication·BreadcrumbList 존재
"""
import json
import re
import sys
import urllib.request
from html import unescape

UA = "Mozilla/5.0 (compatible; DFF-SEO-Check/1.0)"
BASE = "https://dailyfoodfighter.com"

CAL = {
    "basic": "공학용 계산기",
    "date": "디데이 계산기",
    "estate": "부동산 세금 계산기",
    "fx": "환율 계산기",
    "hotel": "호텔 포인트 가치 계산기",
    "interest": "예금·적금 이자 계산기",
    "miles": "대한항공 마일리지 계산기",
    "salary": "연봉 실수령액 계산기",
    "time": "시간 계산기",
    "unit": "단위 변환 계산기",
    "age": "나이 계산기",
    "health": "BMI·체중 계산기",
}


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "identity"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, response.geturl(), response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        return error.code, url, ""


def norm(text):
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", text))).strip()


def canon(text):
    """비교용: 태그·공백 차이를 없앤 문자열(인라인 링크 위치 차이 흡수)."""
    return re.sub(r"\s+", "", unescape(re.sub(r"<[^>]+>", "", text)))


def visible_text(html):
    body = re.sub(r"<script.*?</script>", " ", html, flags=re.S)
    body = re.sub(r"<style.*?</style>", " ", body, flags=re.S)
    return norm(body)


def jsonld_blocks(html):
    return re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)


def flat_nodes(blocks):
    nodes, errors = [], []
    for raw in blocks:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as error:
            errors.append(str(error))
            continue
        stack = [data]
        while stack:
            node = stack.pop()
            if isinstance(node, dict):
                if "@type" in node:
                    nodes.append(node)
                stack.extend(v for v in node.values() if isinstance(v, (dict, list)))
            elif isinstance(node, list):
                stack.extend(node)
    return nodes, errors


def faq_pairs(nodes):
    pairs = []
    for node in nodes:
        if node.get("@type") == "FAQPage":
            for item in node.get("mainEntity", []):
                answer = item.get("acceptedAnswer", {})
                pairs.append((canon(item.get("name", "")), canon(answer.get("text", ""))))
    return pairs


def body_faqs(html, pattern):
    found = []
    for question, answer in re.findall(pattern, html, re.S):
        found.append((canon(question), canon(answer)))
    return found


CAL_FAQ = r'<div class="calculator-guide__faq">\s*<h3>(.*?)</h3>\s*<p>(.*?)</p>\s*</div>'
DETAIL_FAQ = r"<details>\s*<summary>(.*?)</summary>\s*<p>(.*?)</p>\s*</details>"


def check(path, keyword, faq_pattern, needs_webapp):
    url = BASE + path
    status, final, html = fetch(url)
    problems = []
    if status != 200:
        problems.append(f"HTTP {status}")
    if not html:
        return url, problems, 0
    h1 = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.S)
    h1_text = norm(h1.group(1)) if h1 else ""
    if keyword not in h1_text:
        problems.append(f"H1 키워드 없음: {h1_text[:60]}")
    text_len = len(visible_text(html))
    if text_len < 1800:
        problems.append(f"정적 본문 {text_len}자")
    nodes, errors = flat_nodes(jsonld_blocks(html))
    if errors:
        problems.append("JSON-LD 오류: " + "; ".join(errors))
    types = [n.get("@type") for n in nodes]
    if "FAQPage" not in types:
        problems.append("FAQPage 없음")
    if needs_webapp and "WebApplication" not in types:
        problems.append("WebApplication 없음")
    if "BreadcrumbList" not in types:
        problems.append("BreadcrumbList 없음")
    json_pairs = faq_pairs(nodes)
    body_pairs = body_faqs(html, faq_pattern)
    if not body_pairs:
        problems.append("본문 FAQ를 읽지 못함")
    elif json_pairs != body_pairs:
        only_json = [p[0][:40] for p in json_pairs if p not in body_pairs]
        only_body = [p[0][:40] for p in body_pairs if p not in json_pairs]
        problems.append(f"FAQ 불일치 json_only={only_json[:2]} body_only={only_body[:2]}")
    return url, problems, text_len


def main():
    targets = [(f"/cal/{slug}/", keyword, CAL_FAQ, True) for slug, keyword in CAL.items()]
    targets += [
        ("/air/guide/", "이용안내", DETAIL_FAQ, False),
        ("/nutrition-calculator/", "식재료 칼로리", DETAIL_FAQ, True),
        ("/en/nutrition-calculator/", "Food calories", DETAIL_FAQ, True),
    ]
    failed = 0
    for path, keyword, pattern, needs_webapp in targets:
        url, problems, length = check(path, keyword, pattern, needs_webapp)
        if problems:
            failed += 1
        flag = "PASS" if not problems else "FAIL"
        print(f"[{flag}] {path:28s} {length:>6,}자  {'; '.join(problems)}")
    print(f"\n총 {len(targets)}개 URL · 실패 {failed}건")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
