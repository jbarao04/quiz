import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAnswer, isDue, buildTest, buildRound, mistakeIds, countsFor, deckCounts, shuffle, maxWrongFor } from '../scheduler.js';
import { applyTestResult, emptyStats, currentDayStreak, masteryOf } from '../stats.js';
import { daysBetween, addDays } from '../dates.js';
import { CONFIG } from '../config.js';

const T = '2026-12-14';
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const qs = (n, start = 1) => Array.from({ length: n }, (_, i) => ({ id: 'q' + String(start + i).padStart(4, '0') }));
const entry = (box, lastSeen) => ({ box, lastSeen, timesSeen: 1, timesCorrect: 0, timesWrong: 0, lastResult: 'correct' });

test('dates: daysBetween and addDays', () => {
  assert.equal(daysBetween('2026-12-14', '2026-12-15'), 1);
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2); // across DST change
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('applyAnswer: new question enters box 1 then moves', () => {
  assert.equal(applyAnswer(undefined, true, T).box, 2);
  assert.equal(applyAnswer(undefined, false, T).box, 1);
  const e = applyAnswer(undefined, true, T);
  assert.deepEqual(e, { box: 2, lastSeen: T, timesSeen: 1, timesCorrect: 1, timesWrong: 0, lastResult: 'correct' });
});

test('applyAnswer: correct moves up, capped at 5; wrong resets to 1', () => {
  assert.equal(applyAnswer(entry(3, T), true, T).box, 4);
  assert.equal(applyAnswer(entry(5, T), true, T).box, 5);
  const w = applyAnswer({ ...entry(5, '2026-01-01'), timesWrong: 2 }, false, T);
  assert.equal(w.box, 1);
  assert.equal(w.timesWrong, 3);
  assert.equal(w.timesSeen, 2);
  assert.equal(w.lastResult, 'wrong');
  assert.equal(w.lastSeen, T);
});

test('isDue follows intervals [0,1,3,7,21]', () => {
  assert.equal(isDue(undefined, T), false);
  assert.equal(isDue(entry(1, T), T), true);
  assert.equal(isDue(entry(2, T), T), false);
  assert.equal(isDue(entry(2, addDays(T, -1)), T), true);
  assert.equal(isDue(entry(3, addDays(T, -2)), T), false);
  assert.equal(isDue(entry(3, addDays(T, -3)), T), true);
  assert.equal(isDue(entry(4, addDays(T, -6)), T), false);
  assert.equal(isDue(entry(4, addDays(T, -7)), T), true);
  assert.equal(isDue(entry(5, addDays(T, -20)), T), false);
  assert.equal(isDue(entry(5, addDays(T, -21)), T), true);
});

test('shuffle is a permutation', () => {
  const a = [1, 2, 3, 4, 5, 6];
  const s = shuffle(a, seeded(7));
  assert.deepEqual([...s].sort(), a);
  assert.deepEqual(a, [1, 2, 3, 4, 5, 6]); // input untouched
});

test('buildTest: small pool uses every question', () => {
  const ids = buildTest({ questions: qs(8), today: T, rng: seeded() });
  assert.equal(ids.length, 8);
  assert.equal(new Set(ids).size, 8);
});

test('buildTest: due first (box asc, oldest first), then up to 10 new, then fill', () => {
  const questions = qs(60);
  const progress = {};
  // 25 due questions: q0001..q0025 in box 1 (interval 0)
  for (let i = 1; i <= 25; i++) progress['q' + String(i).padStart(4, '0')] = entry(1, T);
  // 15 not-due questions q0026..q0040 in box 3, seen today
  for (let i = 26; i <= 40; i++) progress['q' + String(i).padStart(4, '0')] = entry(3, T);
  // q0041..q0060 are new (20)
  const ids = buildTest({ questions, progress, today: T, rng: seeded() });
  assert.equal(ids.length, 30);
  assert.equal(new Set(ids).size, 30);
  const due = ids.filter((id) => progress[id]?.box === 1).length;
  const fresh = ids.filter((id) => !progress[id]).length;
  assert.equal(due, 25);
  assert.equal(fresh, 5); // only 5 slots left after the due ones
});

test('buildTest: new questions capped at 10, rest filled by lowest box / oldest', () => {
  const questions = qs(50);
  const progress = {};
  // q0001..q0030 not due: boxes 3..5 (10 each), seen yesterday
  for (let i = 1; i <= 30; i++) {
    progress['q' + String(i).padStart(4, '0')] = entry(3 + (i % 3), addDays(T, -1));
  }
  // q0031..q0050 new (20)
  const ids = buildTest({ questions, progress, today: T, rng: seeded() });
  assert.equal(ids.length, 30);
  assert.equal(ids.filter((id) => !progress[id]).length, CONFIG.newPerTest);
  // The 20 filler slots go to boxes 3 and 4 (10 each) before any box-5 question.
  assert.equal(ids.filter((id) => progress[id]?.box === 5).length, 0);
});

test('buildTest: new questions are mixed across decks, not taken in file order', () => {
  const decked = (n, deck, start) => qs(n, start).map((q) => ({ ...q, deck }));
  // File order: 40 "a" questions first, then 10 "b" and 10 "c".
  const questions = [...decked(40, 'a', 1), ...decked(10, 'b', 41), ...decked(10, 'c', 51)];
  const ids = buildTest({ questions, today: T, rng: seeded(3) });
  const deckOf = Object.fromEntries(questions.map((q) => [q.id, q.deck]));
  const counts = ids.reduce((c, id) => ((c[deckOf[id]] = (c[deckOf[id]] || 0) + 1), c), {});
  assert.equal(ids.length, 30);
  assert.ok(counts.b >= 5 && counts.c >= 5, JSON.stringify(counts));
});

test('buildTest: prefers new questions over ones already answered today', () => {
  const questions = qs(100);
  const progress = {};
  // First test of the day: q0001..q0030 answered correctly today (box 2, not due).
  for (let i = 1; i <= 30; i++) progress['q' + String(i).padStart(4, '0')] = entry(2, T);
  const ids = buildTest({ questions, progress, today: T, rng: seeded() });
  assert.equal(ids.length, 30);
  assert.equal(ids.filter((id) => progress[id]).length, 0);
});

test('buildTest: repeats today\'s questions only when nothing else is left', () => {
  const questions = qs(30);
  const progress = {};
  questions.forEach((q) => (progress[q.id] = entry(2, T)));
  assert.equal(buildTest({ questions, progress, today: T, rng: seeded() }).length, 30);
});

test('buildTest: due order prefers box 1 and oldest lastSeen when truncating', () => {
  const questions = qs(40);
  const progress = {};
  questions.forEach((q, i) => {
    // 40 due questions: first 20 box 2 seen 10 days ago, last 20 box 1 seen 5 days ago
    progress[q.id] = i < 20 ? entry(2, addDays(T, -10)) : entry(1, addDays(T, -5));
  });
  const ids = buildTest({ questions, progress, today: T, rng: seeded() });
  assert.equal(ids.length, 30);
  assert.equal(ids.filter((id) => progress[id].box === 1).length, 20);
});

test('buildTest: excludes hidden and fills remaining new beyond cap when pool is small', () => {
  const questions = qs(20);
  const hidden = ['q0001', 'q0002'];
  const ids = buildTest({ questions, hidden, today: T, rng: seeded() });
  assert.equal(ids.length, 18);
  assert.ok(!ids.includes('q0001') && !ids.includes('q0002'));
});

test('maxWrongFor scales with test size', () => {
  assert.equal(maxWrongFor(30), 3);
  assert.equal(maxWrongFor(20), 2);
  assert.equal(maxWrongFor(8), 0);
});

test('stats: streaks and records', () => {
  let s = emptyStats();
  let r = applyTestResult(s, { correct: 28, total: 30, passed: true, today: T });
  s = r.stats;
  assert.equal(s.dayStreak, 1);
  assert.equal(s.passStreak, 1);
  assert.deepEqual(r.records, []); // first test sets baselines silently

  r = applyTestResult(s, { correct: 30, total: 30, passed: true, today: addDays(T, 1) });
  s = r.stats;
  assert.equal(s.dayStreak, 2);
  assert.equal(s.passStreak, 2);
  assert.deepEqual(r.records.map((x) => x.kind), ['dayStreak', 'passStreak', 'bestScore', 'perfect']);

  r = applyTestResult(s, { correct: 20, total: 30, passed: false, today: addDays(T, 1) });
  s = r.stats;
  assert.equal(s.dayStreak, 2); // same day
  assert.equal(s.passStreak, 0);
  assert.equal(s.bestPassStreak, 2);
  assert.equal(s.testsTaken, 3);
  assert.equal(s.testsPassed, 2);

  r = applyTestResult(s, { correct: 29, total: 30, passed: true, today: addDays(T, 5) });
  assert.equal(r.stats.dayStreak, 1); // gap breaks the streak
  assert.equal(r.stats.bestDayStreak, 2);

  assert.equal(currentDayStreak(s, addDays(T, 2)), 2);
  assert.equal(currentDayStreak(s, addDays(T, 3)), 0);
});

test('masteryOf counts boxes and new questions', () => {
  const m = masteryOf(qs(4), { q0001: entry(5, T), q0002: entry(1, T), q0003: entry(5, T) });
  assert.deepEqual(m.boxes, [1, 0, 0, 0, 2]);
  assert.equal(m.fresh, 1);
  assert.equal(m.mastered, 2);
  assert.equal(m.pct, 50);
});

test('buildTest: every deck appears even when one deck has 30 due questions', () => {
  // The real situation: yesterday's test was all "transformers", so all 30 are due today.
  const decks = ['transformers', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'];
  const questions = [];
  decks.forEach((deck, d) => {
    for (let i = 0; i < (d === 0 ? 40 : 15); i++) questions.push({ id: `q${questions.length + 1}`, deck });
  });
  const progress = {};
  questions.filter((q) => q.deck === 'transformers').slice(0, 30)
    .forEach((q, i) => (progress[q.id] = entry(i < 8 ? 1 : 2, addDays(T, -1))));
  const ids = buildTest({ questions, progress, today: T, rng: seeded(5) });
  const deckOf = Object.fromEntries(questions.map((q) => [q.id, q.deck]));
  const counts = ids.reduce((c, id) => ((c[deckOf[id]] = (c[deckOf[id]] || 0) + 1), c), {});
  assert.equal(ids.length, 30);
  assert.equal(Object.keys(counts).length, decks.length, JSON.stringify(counts));
  assert.ok(counts.transformers <= 5, JSON.stringify(counts));
  // Within the capped deck, the failed (box 1) questions win the slots.
  const tf = ids.filter((id) => deckOf[id] === 'transformers');
  assert.ok(tf.every((id) => progress[id]?.box === 1), 'transformers slots should go to failed questions');
});

test('buildTest: at most one question per group when the pool allows it', () => {
  // 40 groups of 3 questions each (e.g. three questions about one painting).
  const pool = Array.from({ length: 120 }, (_, i) => ({ id: 'q' + String(i + 1).padStart(4, '0'), deck: 'd' + (i % 5), group: 'g' + Math.floor(i / 3) }));
  for (let s = 1; s <= 5; s++) {
    const ids = buildTest({ questions: pool, today: T, rng: seeded(s), config: { ...CONFIG, newPerTest: 30 } });
    assert.equal(ids.length, CONFIG.testSize);
    const groups = ids.map((id) => pool.find((q) => q.id === id).group);
    assert.equal(new Set(groups).size, groups.length);
  }
});

test('buildTest: group rule gives way when the pool is too small', () => {
  const pool = Array.from({ length: 12 }, (_, i) => ({ id: 'q' + String(i + 1).padStart(4, '0'), deck: 'd', group: 'g' + (i % 2) }));
  const ids = buildTest({ questions: pool, today: T, rng: seeded() });
  assert.equal(ids.length, 12);
});

const deckQs = (n, start = 1) => qs(n, start).map((q, i) => ({ ...q, deck: 'd' + (i % 3) }));

test('buildRound: skips questions answered today', () => {
  const questions = deckQs(20);
  const progress = {};
  for (const q of questions.slice(0, 10)) progress[q.id] = entry(2, T);
  const done = new Set(questions.slice(0, 10).map((q) => q.id));
  const ids = buildRound({ questions, progress, today: T, rng: seeded(3) });
  assert.ok(ids.length > 0);
  assert.ok(ids.every((id) => !done.has(id)));
});

test('buildRound: no daily cap, new questions fill the round', () => {
  const questions = deckQs(40);
  const ids = buildRound({ questions, progress: {}, today: T, rng: seeded(4) });
  assert.equal(ids.length, CONFIG.roundSize);
});

test('buildRound: due first, then new before not-due', () => {
  const questions = deckQs(40);
  const progress = {};
  // 5 due (box 1, seen yesterday), 20 not due (box 5, seen yesterday), 15 new.
  questions.slice(0, 5).forEach((q) => { progress[q.id] = entry(1, addDays(T, -1)); });
  questions.slice(5, 25).forEach((q) => { progress[q.id] = entry(5, addDays(T, -1)); });
  const ids = new Set(buildRound({ questions, progress, today: T, rng: seeded(5) }));
  assert.equal(ids.size, CONFIG.roundSize);
  for (const q of questions.slice(0, 5)) assert.ok(ids.has(q.id), 'due included');
  assert.equal(questions.slice(25).filter((q) => ids.has(q.id)).length, 10, 'the rest are new');
});

test("buildRound: practice only uses today's questions", () => {
  const questions = deckQs(40);
  const progress = {};
  for (const q of questions.slice(0, 20)) progress[q.id] = entry(2, T);
  const todayIds = new Set(questions.slice(0, 20).map((q) => q.id));
  const ids = buildRound({ questions, progress, today: T, practice: true, rng: seeded(6) });
  assert.ok(ids.length > 0 && ids.length <= CONFIG.roundSize);
  assert.ok(ids.every((id) => todayIds.has(id)));
});

test('buildRound: empty when everything was answered today and not practice', () => {
  const questions = deckQs(10);
  const progress = Object.fromEntries(questions.map((q) => [q.id, entry(2, T)]));
  assert.deepEqual(buildRound({ questions, progress, today: T, rng: seeded(7) }), []);
});

test('mistakeIds: wrong in the last 7 days, visible only, most recent first, capped', () => {
  const questions = qs(8);
  const wrong = (lastSeen) => ({ ...entry(1, lastSeen), lastResult: 'wrong' });
  const progress = {
    q0001: wrong(addDays(T, -2)),
    q0002: wrong(T),
    q0003: wrong(addDays(T, -6)),
    q0004: wrong(addDays(T, -7)), // too old
    q0005: entry(2, T), // last answer correct
    q0006: wrong(addDays(T, -1)), // hidden
    q0007: wrong(addDays(T, -1)),
  };
  // Answered today: left out (once a day) unless practising.
  assert.deepEqual(mistakeIds({ questions, progress, hidden: ['q0006'], today: T }), ['q0007', 'q0001', 'q0003']);
  assert.deepEqual(mistakeIds({ questions, progress, hidden: ['q0006'], today: T, practice: true }), ['q0002', 'q0007', 'q0001', 'q0003']);
  assert.deepEqual(mistakeIds({ questions, progress, today: T, limit: 2 }), ['q0006', 'q0007']);
  assert.deepEqual(mistakeIds({ questions, progress: {}, today: T }), []);
});

test('countsFor: only the first try of the first answer of the day, outside practice', () => {
  const y = entry(2, addDays(T, -1));
  assert.equal(countsFor({ practice: false, prev: y, today: T, firstTry: true }), true);
  assert.equal(countsFor({ practice: false, prev: undefined, today: T, firstTry: true }), true); // new question
  assert.equal(countsFor({ practice: true, prev: y, today: T, firstTry: true }), false); // practice
  assert.equal(countsFor({ practice: false, prev: y, today: T, firstTry: false }), false); // in-round retry
  assert.equal(countsFor({ practice: false, prev: entry(2, T), today: T, firstTry: true }), false); // answered today
});

test("deckCounts: splits fresh, again and due and ignores today's answers", () => {
  const q = (id, deck) => ({ id, deck });
  const questions = [
    q('q0001', 'ml'), q('q0002', 'ml'), q('q0003', 'ml'), q('q0004', 'ml'), q('q0005', 'ml'),
    q('q0006', 'math'), q('q0007', 'math'), q('q0008', 'facts'),
  ];
  const wrong = (box, lastSeen) => ({ ...entry(box, lastSeen), lastResult: 'wrong' });
  const progress = {
    // q0001: no entry -> fresh
    q0002: wrong(1, addDays(T, -1)), // due, last wrong -> again
    q0003: entry(2, addDays(T, -1)), // box 2 (1 day), seen yesterday -> due
    q0004: entry(1, T), // answered today -> not counted
    q0005: wrong(1, T), // wrong today -> not counted (once a day)
    q0006: entry(3, addDays(T, -1)), // box 3 (3 days), not due yet
    q0007: wrong(2, addDays(T, -2)), // due, last wrong -> again
    q0008: entry(5, addDays(T, -2)), // not due -> deck still listed with zeros
  };
  assert.deepEqual(deckCounts(questions, progress, T), {
    ml: { fresh: 1, again: 1, due: 1 },
    math: { fresh: 0, again: 1, due: 0 },
    facts: { fresh: 0, again: 0, due: 0 },
  });
  assert.deepEqual(deckCounts([], {}, T), {});
});
