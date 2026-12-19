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
//
// Every question gets a priority:
//   1. due questions (box 1, the failed ones, first; then oldest lastSeen)
//   2. new questions, up to config.newPerTest
//   3. not-due questions last seen before today (lowest box, oldest first)
//   4. more new questions
//   5. questions already answered today
// Ties are broken in a deck-mixed random order.
//
// The test then covers every deck:
//   a. one question from each deck (that deck's highest-priority question),
//   b. the rest by priority, with at most `maxPerDeck` questions per deck,
//   c. only if that still leaves gaps (few decks), the cap is lifted.
// Questions that share a `group` (e.g. several questions about one painting)
// give each other away, so a test takes at most one per group, unless the
// pool is too small to fill the test otherwise.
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

  const ranked = [
    ...dueSorted,
    ...freshMixed.slice(0, config.newPerTest),
    ...notDueSorted.filter((q) => !seenToday(q)),
    ...freshMixed.slice(config.newPerTest),
    ...notDueSorted.filter(seenToday),
  ];

  const decks = [...new Set(ranked.map((q) => q.deck))];
  const maxPerDeck = Math.ceil(size / Math.max(decks.length, 1)) + 2;
  const picked = new Set();
  const perDeck = new Map();
  const groups = new Set();
  const add = (q) => {
    picked.add(q.id);
    perDeck.set(q.deck, (perDeck.get(q.deck) || 0) + 1);
    if (q.group) groups.add(q.group);
  };
  const groupFree = (q) => !q.group || !groups.has(q.group);

  // a. Coverage: each deck's best question (decks in order of how urgent that question is).
  const seenDecks = new Set();
  for (const q of ranked) {
    if (picked.size >= size) break;
    if (!seenDecks.has(q.deck) && groupFree(q)) { seenDecks.add(q.deck); add(q); }
  }
  // b. Fill by priority, respecting the per-deck cap.
  for (const q of ranked) {
    if (picked.size >= size) break;
    if (!picked.has(q.id) && groupFree(q) && (perDeck.get(q.deck) || 0) < maxPerDeck) add(q);
  }
  // c. Lift the cap if the test is still short, then the group rule.
  for (const q of ranked) {
    if (picked.size >= size) break;
    if (!picked.has(q.id) && groupFree(q)) add(q);
  }
  for (const q of ranked) {
    if (picked.size >= size) break;
    if (!picked.has(q.id)) add(q);
  }

  return shuffle([...picked], rng);
}

// Picks the question ids for one round (a short, instant-feedback session).
//
// Normal: questions already answered today are left out (once a day), and at most
// min(config.newPerRound, newLeft) new questions join, chosen deck-mixed.
// Practice: only today's questions, never new ones.
// Returns [] when nothing is left ("Done for today").
export function buildRound({ questions, progress = {}, hidden = [], today, newLeft, practice = false, rng = Math.random, config = CONFIG }) {
  const hiddenSet = new Set(hidden);
  const visible = questions.filter((q) => !hiddenSet.has(q.id));
  const answeredToday = (q) => progress[q.id]?.lastSeen === today;
  let pool, allowed = 0;
  if (practice) {
    pool = visible.filter(answeredToday);
  } else {
    const fresh = visible.filter((q) => !progress[q.id]);
    allowed = Math.max(0, Math.min(config.newPerRound, newLeft));
    const chosen = new Set(mixDecks(fresh, rng).slice(0, allowed).map((q) => q.id));
    pool = visible.filter((q) => (progress[q.id] ? !answeredToday(q) : chosen.has(q.id)));
  }
  if (!pool.length) return [];
  return buildTest({ questions: pool, progress, today, rng, config: { ...config, testSize: config.roundSize, newPerTest: allowed } });
}

// Once-a-day rule: an answer moves the box and earns full XP only when it is the
// first try in the round, outside practice, and the question wasn't answered today.
export function countsFor({ practice, prev, today, firstTry }) {
  return !practice && firstTry && prev?.lastSeen !== today;
}

// Recent mistakes: visible questions whose last answer was wrong within the last
// `days` days, most recent first, at most `limit`. Questions already answered
// today are left out (once a day) unless practising.
export function mistakeIds({ questions, progress = {}, hidden = [], today, days = 7, limit = CONFIG.roundSize, practice = false }) {
  const hiddenSet = new Set(hidden);
  const recent = (p) => {
    const d = daysBetween(p.lastSeen, today);
    return (practice ? d >= 0 : d > 0) && d < days;
  };
  return questions
    .filter((q) => !hiddenSet.has(q.id) && progress[q.id]?.lastResult === 'wrong' && recent(progress[q.id]))
    .sort((a, b) => (progress[a.id].lastSeen < progress[b.id].lastSeen ? 1 : progress[a.id].lastSeen > progress[b.id].lastSeen ? -1 : 0))
    .slice(0, limit)
    .map((q) => q.id);
}

// Anki-style counts per deck: `fresh` = never answered, `again` = due and last
// answered wrong, `due` = other due. Questions answered today are left out of
// again/due (once a day). Pass visible questions only.
export function deckCounts(questions, progress, today, config = CONFIG) {
  const out = {};
  for (const q of questions) {
    const c = (out[q.deck] ||= { fresh: 0, again: 0, due: 0 });
    const p = progress?.[q.id];
    if (!p) c.fresh += 1;
    else if (p.lastSeen !== today && isDue(p, today, config)) c[p.lastResult === 'wrong' ? 'again' : 'due'] += 1;
  }
  return out;
}

// Allowed wrong answers for a test of `total` questions.
export function maxWrongFor(total, config = CONFIG) {
  return Math.floor((total * config.passMaxWrong) / config.testSize);
}
