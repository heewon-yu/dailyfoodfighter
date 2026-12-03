export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function kstDate(value = Date.now()) {
  const ms = typeof value === 'number' ? value : Date.parse(String(value));
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export function kstMonth(value = Date.now()) {
  const date = kstDate(value);
  return date ? date.slice(0, 7) : null;
}

export function isoToMs(value) {
  if (!value) return null;
  const time = Date.parse(String(value));
  return Number.isFinite(time) ? time : null;
}

export function sinceIso(minutes, now = Date.now()) {
  return new Date(now - minutes * 60 * 1000).toISOString();
}
