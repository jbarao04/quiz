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

// The day streak shown today: alive if the last test was today or yesterday,
// or if the missed days can be covered by streak freezes.
export function currentDayStreak(stats, today, freezes = 0) {
  if (!stats.lastTestDay) return 0;
  const gap = daysBetween(stats.lastTestDay, today);
  return gap <= 1 || gap - 1 <= freezes ? stats.dayStreak : 0;
}

// Extends the day streak for activity on `today`. Missed days are covered by
// freezes when possible. Returns { stats, freezesUsed, records }.
export function extendDayStreak(prevStats, today, freezes = 0) {
  const s = { ...emptyStats(), ...prevStats };
  const records = [];
  let freezesUsed = 0;
  if (!s.lastTestDay) s.dayStreak = 1;
  else {
    const gap = daysBetween(s.lastTestDay, today);
    if (gap === 1) s.dayStreak += 1;
    else if (gap > 1 && gap - 1 <= freezes) {
      s.dayStreak += 1;
      freezesUsed = gap - 1;
    } else if (gap > 1 || gap < 0) s.dayStreak = 1;
    // gap === 0: same day, unchanged
  }
  s.lastTestDay = today;
  if (s.dayStreak > s.bestDayStreak) {
    s.bestDayStreak = s.dayStreak;
    if (s.dayStreak > 1) records.push({ kind: 'dayStreak', value: s.dayStreak, label: `New best day streak: ${s.dayStreak} days 🔥` });
  }
  return { stats: s, freezesUsed, records };
}

// Finishing a round only counts toward the day streak (no pass streak, no testsTaken).
export function applyRoundDone(prevStats, { today, freezes = 0 }) {
  return extendDayStreak(prevStats, today, freezes);
}

// Applies one submitted test. Returns { stats, records, freezesUsed } where records
// lists the records this test broke, e.g. { kind: 'dayStreak', value: 12, label }.
export function applyTestResult(prevStats, { correct, total, passed, today, freezes = 0 }) {
  const ext = extendDayStreak(prevStats, today, freezes);
  const s = ext.stats;
  const records = [...ext.records];

  s.testsTaken += 1;
  if (passed) s.testsPassed += 1;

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

  return { stats: s, records, freezesUsed: ext.freezesUsed };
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
