#!/usr/bin/env python3
"""2026-11-30 /air/guide/ — 본문 FAQ(9문항)와 100% 일치하는 FAQPage JSON-LD 삽입.

본문 <details><summary>질문</summary><p>답변</p></details>에서 텍스트를 그대로 읽어
JSON-LD를 만들고, 기존 @graph에 FAQPage 노드로 넣는다. 재실행해도 중복되지 않는다.
"""
import html
import json
import re
from pathlib import Path

PAGE = Path(__file__).resolve().parents[1] / "air" / "guide" / "index.html"
URL = "https://dailyfoodfighter.com/air/guide/"


def text_of(fragment: str) -> str:
    """HTML 조각을 화면에 보이는 텍스트로 바꾼다(태그 제거·엔티티 복원·공백 정리)."""
    without_links_markup = re.sub(r"<[^>]+>", "", fragment)
    return re.sub(r"\s+", " ", html.unescape(without_links_markup)).strip()


def visible_faqs(source: str):
    block = re.search(r'<div class="air-faq">(.*?)</div>\s*</section>', source, re.S)
    if not block:
        raise SystemExit("air-faq 블록을 찾지 못했습니다.")
    items = re.findall(r"<details>\s*<summary>(.*?)</summary>\s*<p>(.*?)</p>\s*</details>", block.group(1), re.S)
    return [{"question": text_of(q), "answer": text_of(a)} for q, a in items]


def main() -> None:
    source = PAGE.read_text(encoding="utf-8")
    faqs = visible_faqs(source)
    if not faqs:
        raise SystemExit("FAQ 문항을 읽지 못했습니다.")

    block = re.search(r'(<script type="application/ld\+json">\s*)(\{\s*"@context".*?)(\s*</script>)', source, re.S)
    data = json.loads(block.group(2))
    graph = data["@graph"]
    graph = [node for node in graph if node.get("@type") != "FAQPage"]
    graph.append({
        "@type": "FAQPage",
        "@id": f"{URL}#faq",
        "url": URL,
        "inLanguage": "ko",
        "mainEntity": [
            {
                "@type": "Question",
                "name": faq["question"],
                "acceptedAnswer": {"@type": "Answer", "text": faq["answer"]},
            }
            for faq in faqs
        ],
    })
    data["@graph"] = graph

    rendered = block.group(1) + json.dumps(data, ensure_ascii=False, indent=2) + block.group(3)
    PAGE.write_text(source[: block.start()] + rendered + source[block.end():], encoding="utf-8")
    print(f"FAQPage 노드 추가: {len(faqs)}문항")
    for faq in faqs:
        print(" -", faq["question"])


if __name__ == "__main__":
    main()
