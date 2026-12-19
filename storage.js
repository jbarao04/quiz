// All localStorage access goes through here. Every call is wrapped in try/catch
// (private mode, quota, or disabled storage must never crash the app).

const PREFIX = 'quiz.';

export const KEYS = {
  progress: 'progress', // { [id]: { box, lastSeen, timesSeen, timesCorrect, timesWrong, lastResult } }
  currentTest: 'currentTest', // test in progress, see app.js
  lastResult: 'lastResult', // results of the last submitted test (for review)
  stats: 'stats', // see stats.js
  hidden: 'hidden', // [id, ...] hidden on this device
  outbox: 'outbox', // queued GitHub issues, see github.js
  token: 'githubToken', // fine-grained PAT, never leaves this device except to api.github.com
  lastDeck: 'lastDeck',
  lastSendError: 'lastSendError',
  game: 'game', // XP, level, freezes, daily history
  currentRound: 'currentRound', // round in progress
  settings: 'settings', // user preferences
};

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function remove(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

// Keys included in Export / Import. The token is deliberately excluded.
const BACKUP_KEYS = [KEYS.progress, KEYS.stats, KEYS.hidden, KEYS.outbox, KEYS.lastDeck, KEYS.currentTest, KEYS.game, KEYS.currentRound, KEYS.settings];

export function exportData() {
  const data = {};
  for (const k of BACKUP_KEYS) {
    const v = load(k, undefined);
    if (v !== undefined) data[k] = v;
  }
  return { app: 'quiz', format: 1, exportedAt: new Date().toISOString(), data };
}

export function importData(obj) {
  if (!obj || obj.app !== 'quiz' || typeof obj.data !== 'object' || obj.data === null) {
    throw new Error('This file is not a quiz progress backup.');
  }
  if (obj.data.progress && typeof obj.data.progress !== 'object') throw new Error('Invalid progress data.');
  for (const k of BACKUP_KEYS) {
    if (k in obj.data) save(k, obj.data[k]);
    else remove(k);
  }
}
