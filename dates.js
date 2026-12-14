// Local-timezone calendar-day helpers. Days are stored as "YYYY-MM-DD" strings.

export function todayKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function keyToUtcMs(key) {
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

// Whole calendar days from `fromKey` to `toKey` (positive if toKey is later).
export function daysBetween(fromKey, toKey) {
  return Math.round((keyToUtcMs(toKey) - keyToUtcMs(fromKey)) / 86400000);
}

export function addDays(key, n) {
  const dt = new Date(keyToUtcMs(key) + n * 86400000);
  return dt.toISOString().slice(0, 10);
}
