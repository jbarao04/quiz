// Leitner-box scheduling and test composition. Pure functions, no DOM, no storage,
// so they can be unit tested with `node --test`.
//
// Progress entry per question id:
//   { box: 1..5, lastSeen: "YYYY-MM-DD", timesSeen, timesCorrect, timesWrong,
//     lastResult: "correct" | "wrong" }
// A question with no entry is "new".

import { CONFIG, MAX_BOX } from './config.js';
import { daysBetween } from './dates.js';

// Returns a new progress entry after answering. `entry` may be undefined (new question).
export function applyAnswer(entry, correct, today) {
  const prev = entry || { box: 0, timesSeen: 0, timesCorrect: 0, timesWrong: 0 };
  // A new question enters box 1, then the usual rule applies:
  // correct -> one box up (max 5), wrong -> back to box 1.
  const startBox = prev.box || 1;
  const box = correct ? Math.min(startBox + 1, MAX_BOX) : 1;
  return {
    box,
    lastSeen: today,
    timesSeen: (prev.timesSeen || 0) + 1,
    timesCorrect: (prev.timesCorrect || 0) + (correct ? 1 : 0),
    timesWrong: (prev.timesWrong || 0) + (correct ? 0 : 1),
    lastResult: correct ? 'correct' : 'wrong',
  };
}

export function isDue(entry, today, config = CONFIG) {
  if (!entry) return false; // new questions are handled separately
  const box = Math.min(Math.max(entry.box || 1, 1), config.intervals.length);
  return daysBetween(entry.lastSeen, today) >= config.intervals[box - 1];
}

// Fisher-Yates. `rng` returns a float in [0, 1).
export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const byBoxThenOldest = (progress) => (a, b) => {
  const pa = progress[a.id], pb = progress[b.id];
  if (pa.box !== pb.box) return pa.box - pb.box;
  return pa.lastSeen < pb.lastSeen ? -1 : pa.lastSeen > pb.lastSeen ? 1 : 0;
};

// Random order that alternates between decks, so any prefix of the list is a
// mix of decks instead of whatever happens to come first in questions.json.
export function mixDecks(list, rng = Math.random) {
  const byDeck = new Map();
  for (const q of shuffle(list, rng)) {
    if (!byDeck.has(q.deck)) byDeck.set(q.deck, []);
    byDeck.get(q.deck).push(q);
  }
  const queues = [...byDeck.values()];
  const out = [];
  while (queues.some((d) => d.length)) {
    for (const d of queues) if (d.length) out.push(d.shift());
  }
  return out;
}

// Picks the question ids for one test, in shuffled order.
//   1. due questions (box 1 first, then oldest lastSeen)
//   2. new questions, up to config.newPerTest
//   3. not-due questions last seen before today (lowest box, oldest first)
//   4. more new questions
//   5. questions already answered today (only when nothing else is left)
// Within each group, ties are broken in a deck-mixed random order.
export function buildTest({ questions, progress = {}, hidden = [], today, rng = Math.random, config = CONFIG }) {
  const hiddenSet = new Set(hidden);
  const pool = questions.filter((q) => !hiddenSet.has(q.id));
  const size = Math.min(config.testSize, pool.length);

  const due = [], fresh = [], notDue = [];
  for (const q of pool) {
    const p = progress[q.id];
    if (!p) fresh.push(q);
    else if (isDue(p, today, config)) due.push(q);
    else notDue.push(q);
  }
  // Sorting is stable, so mixing first breaks ties without changing the priority order.
  const dueSorted = mixDecks(due, rng).sort(byBoxThenOldest(progress));
  const freshMixed = mixDecks(fresh, rng);
  const notDueSorted = mixDecks(notDue, rng).sort(byBoxThenOldest(progress));
  const seenToday = (q) => progress[q.id].lastSeen === today;

  const picked = [];
  const take = (list, max = size) => {
    for (const q of list) {
      if (picked.length >= size || max <= 0) break;
      picked.push(q.id);
      max--;
    }
  };
  take(dueSorted);
  take(freshMixed, config.newPerTest);
  take(notDueSorted.filter((q) => !seenToday(q)));
  take(freshMixed.slice(config.newPerTest));
  take(notDueSorted.filter(seenToday));

  return shuffle(picked, rng);
}

// Allowed wrong answers for a test of `total` questions.
export function maxWrongFor(total, config = CONFIG) {
  return Math.floor((total * config.passMaxWrong) / config.testSize);
}
