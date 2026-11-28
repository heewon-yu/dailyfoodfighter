/**
 * GET /api/backpackers-latest — 백패커스 경제길잡이(backpackers.tistory.com) 새 글 3건.
 *
 * 흐름
 *  1) caches.default에서 30분(1800초) 엣지 캐시를 먼저 확인한다.
 *  2) 티스토리 RSS(https://backpackers.tistory.com/rss)를 읽어 최신 3건의
 *     category·title·link·pubDate(YYYY.MM.DD)를 JSON으로 돌려준다.
 *  3) RSS가 실패하면 502를 돌려주고, 메인 페이지의 정적 폴백 3건이 그대로 남는다.
 *
 * 티스토리 RSS는 제목·카테고리를 XML 이스케이프와 HTML 엔티티로 이중 인코딩한다
 * (예: `&amp;middot;` → `·`). 그래서 엔티티는 두 번까지 풀고 CDATA도 벗긴다.
 */

const FEED_URL = "https://backpackers.tistory.com/rss";
const CACHE_SECONDS = 1800; // 30분 엣지 캐시
const ITEM_LIMIT = 3;
const CACHE_PATH = "/api/backpackers-latest";

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  middot: "·",
  bull: "•",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  ndash: "–",
  mdash: "—",
  times: "×",
  divide: "÷",
  deg: "°",
  plusmn: "±",
  copy: "©",
  reg: "®",
  trade: "™",
  sdot: "⋅",
  prime: "′",
  Prime: "″",
  won: "₩",
  euro: "€",
  yen: "¥",
  cent: "¢",
  laquo: "«",
  raquo: "»"
};

const MONTHS = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12"
};

function jsonResponse(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign(
      {
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff"
      },
      headers || {}
    )
  });
}

function decodeEntitiesOnce(text) {
  return text.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g, function (match, ref) {
    if (ref.charAt(0) === "#") {
      const hex = ref.charAt(1) === "x" || ref.charAt(1) === "X";
      const code = parseInt(hex ? ref.slice(2) : ref.slice(1), hex ? 16 : 10);
      if (!isFinite(code) || code < 1 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch (error) {
        return match;
      }
    }
    const named = NAMED_ENTITIES[ref.toLowerCase()];
    return named === undefined ? match : named;
  });
}

/** 엔티티를 최대 두 번(티스토리 이중 인코딩) 풀고, CDATA·제로폭 문자·중복 공백을 정리한다. */
function cleanText(raw) {
  if (!raw) return "";
  let text = String(raw);
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(text);
  if (cdata) text = cdata[1];
  text = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  let previous = null;
  for (let pass = 0; pass < 2 && text !== previous; pass += 1) {
    previous = text;
    text = decodeEntitiesOnce(text);
  }
  return text
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u200b-\u200f\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** RSS의 pubDate(`Sat, 28 Nov 2026 08:53:20 +0900`)를 피드가 적은 날짜 그대로 YYYY.MM.DD로 만든다. */
function formatFeedDate(raw) {
  const match = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(String(raw || ""));
  if (!match) return "";
  const month = MONTHS[match[2].toLowerCase()];
  if (!month) return "";
  return match[3] + "." + month + "." + ("0" + match[1]).slice(-2);
}

function pickTag(block, tag) {
  const pattern = new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i");
  const match = pattern.exec(block);
  return match ? match[1] : "";
}

function parseFeed(xml) {
  const blocks = String(xml || "").match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) || [];
  const items = [];
  const seen = {};
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const link = cleanText(pickTag(block, "link"));
    const title = cleanText(pickTag(block, "title"));
    if (!link || !title || !/^https?:\/\//i.test(link) || seen[link]) continue;
    seen[link] = true;
    const rawDate = cleanText(pickTag(block, "pubDate"));
    const pubDate = formatFeedDate(rawDate);
    items.push({
      category: cleanText(pickTag(block, "category")),
      title: title,
      link: link,
      pubDate: pubDate,
      date: pubDate,
      publishedAt: Date.parse(rawDate) || 0
    });
  }
  items.sort(function (a, b) {
    return b.publishedAt - a.publishedAt;
  });
  return items.slice(0, ITEM_LIMIT).map(function (item) {
    return {
      category: item.category,
      title: item.title,
      link: item.link,
      pubDate: item.pubDate,
      date: item.date
    };
  });
}

async function fetchFeed() {
  const response = await fetch(FEED_URL, {
    headers: {
      Accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
      "User-Agent": "Mozilla/5.0 (compatible; dailyfoodfighter-portal/1.0; +https://dailyfoodfighter.com/)"
    },
    cf: { cacheTtl: 600, cacheEverything: false },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("RSS HTTP " + response.status);
  const xml = await response.text();
  const items = parseFeed(xml);
  if (!items.length) throw new Error("RSS에 글이 없습니다");
  return items;
}

export async function onRequest(context) {
  const request = context.request;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
  }

  const cache = typeof caches !== "undefined" && caches && caches.default ? caches.default : null;
  let cacheKey = null;
  if (cache) {
    cacheKey = new Request(new URL(CACHE_PATH, request.url).toString(), { method: "GET" });
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  try {
    const items = await fetchFeed();
    const payload = {
      ok: true,
      source: FEED_URL,
      items: items
    };
    const response = jsonResponse(payload, 200, {
      "Cache-Control": "public, max-age=300, s-maxage=" + CACHE_SECONDS,
      "X-Backpackers-Source": "tistory-rss"
    });
    if (cache && cacheKey && context.waitUntil) {
      context.waitUntil(cache.put(cacheKey, response.clone()));
    }
    return response;
  } catch (error) {
    return jsonResponse(
      {
        ok: false,
        error: "rss_unavailable",
        message: String((error && error.message) || error)
      },
      502,
      { "Cache-Control": "no-store" }
    );
  }
}
