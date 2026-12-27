/* Separate, non-live historical reference observations; never mutate canonical rows. */
(() => {
  "use strict";
  const FIRST = new Set("ATL BOS CDG FRA IAD JFK LAX LHR ORD".split(" "));
  let pending;
  function load() {
    if (!pending) pending = fetch("/air/data/external-reference.json", {cache:"no-cache"})
      .then(r => r.ok ? r.json() : null).then(d => Array.isArray(d?.items) ? d.items : []).catch(() => []);
    return pending;
  }
  function eligible(items, own, {origin, destination, cabin, today, now = Date.now()}) {
    const ownMap = new Map(own.filter(r => r.origin === origin && r.destination === destination).map(r => [`${r.date}|${r.cabinKey}`,r]));
    const start = Date.parse(today + "T00:00:00Z");
    const seen = new Set();
    return items.filter(row => {
      if (row.origin !== origin || row.destination !== destination || !["business","first"].includes(row.cabin) || (cabin && row.cabin !== cabin)) return false;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.departure_date) || row.month !== row.departure_date.slice(0,7)) return false;
      const day = Date.parse(row.departure_date + "T00:00:00Z"), at = Date.parse(row.observed_at);
      if (!Number.isFinite(day) || day < start || day > start + 359*86400000 || !Number.isFinite(at) || at > now || now-at > 72*3600000) return false;
      if (day <= start+29*86400000 && ((origin === "ICN" && FIRST.has(destination)) || (destination === "ICN" && FIRST.has(origin)))) return false;
      const key = `${row.departure_date}|${row.cabin}`, direct = ownMap.get(key);
      if (direct) {
        const directAt = Date.parse(direct.collectedAt || "");
        if (direct.status === "available" || !Number.isFinite(directAt) || directAt >= at) return false;
      }
      if (seen.has(key)) return false;
      seen.add(key); return true;
    });
  }
  window.AirExternalReference = {load,eligible};
})();
