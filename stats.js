// Stats and records. Pure functions so they can be unit tested.

import { MAX_BOX } from './config.js';
import { daysBetween } from './dates.js';

export function emptyStats() {
  return {
    testsTaken: 0,
    testsPassed: 0,
    perfectTests: 0,
    bestScore: null, // { correct, total }
    dayStreak: 0,
    bestDayStreak: 0,
    lastTestDay: null,
    passStreak: 0,
    bestPassStreak: 0,
  };
}

// The day streak shown today: it is still alive if the last test was today or yesterday.
export function currentDayStreak(stats, today) {
  if (!stats.lastTestDay) return 0;
  return daysBetween(stats.lastTestDay, today) <= 1 ? stats.dayStreak : 0;
}

// Applies one submitted test. Returns { stats, records } where records lists
// the records this test broke, e.g. { kind: 'dayStreak', value: 12, label }.
export function applyTestResult(prevStats, { correct, total, passed, today }) {
  const s = { ...emptyStats(), ...prevStats };
  const records = [];

  s.testsTaken += 1;
  if (passed) s.testsPassed += 1;

  // Day streak
  if (!s.lastTestDay) s.dayStreak = 1;
  else {
    const gap = daysBetween(s.lastTestDay, today);
    if (gap === 1) s.dayStreak += 1;
    else if (gap > 1 || gap < 0) s.dayStreak = 1;
    // gap === 0: same day, unchanged
  }
  s.lastTestDay = today;
  if (s.dayStreak > s.bestDayStreak) {
    s.bestDayStreak = s.dayStreak;
    if (s.dayStreak > 1) records.push({ kind: 'dayStreak', value: s.dayStreak, label: `New best day streak: ${s.dayStreak} days 🔥` });
  }

  // Pass streak
  s.passStreak = passed ? s.passStreak + 1 : 0;
  if (s.passStreak > s.bestPassStreak) {
    s.bestPassStreak = s.passStreak;
    if (s.passStreak > 1) records.push({ kind: 'passStreak', value: s.passStreak, label: `New best pass streak: ${s.passStreak} tests in a row ✅` });
  }

  // Best score (by number correct)
  const hadBest = s.bestScore != null;
  if (!hadBest || correct > s.bestScore.correct) {
    s.bestScore = { correct, total };
    if (hadBest) records.push({ kind: 'bestScore', value: correct, label: `New best score: ${correct}/${total} 🏆` });
  }

  // Perfect test
  if (total > 0 && correct === total) {
    s.perfectTests += 1;
    records.push({
      kind: 'perfect',
      value: s.perfectTests,
      label: s.perfectTests === 1 ? 'First perfect test! 🎉' : `Perfect test #${s.perfectTests} 🎉`,
    });
  }

  return { stats: s, records };
}

// Box distribution and mastery over the given (visible) questions.
export function masteryOf(questions, progress) {
  const boxes = Array(MAX_BOX).fill(0);
  let fresh = 0;
  for (const q of questions) {
    const p = progress[q.id];
    if (!p) fresh++;
    else boxes[Math.min(Math.max(p.box, 1), MAX_BOX) - 1]++;
  }
  const mastered = boxes[MAX_BOX - 1];
  const total = questions.length;
  return { boxes, fresh, mastered, total, pct: total ? Math.round((mastered / total) * 100) : 0 };
}
