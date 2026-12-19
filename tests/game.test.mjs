import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyGame, loadGame, levelFor, answerXp, roundBonus, examXp, rollChest,
  recordActivity, newLeft, addNew, xpVsYesterday, heatmap,
  ACHIEVEMENTS, achievementContext, checkAchievements, achievementProgress, deckMastersOf,
} from '../game.js';
import { addDays } from '../dates.js';
import { CONFIG, MAX_BOX } from '../config.js';

const T = '2026-12-14'; // a Monday
const fixed = (...vals) => { let i = 0; return () => vals[Math.min(i++, vals.length - 1)]; };

test('levelFor: 0→L1, 200→L2 (into 0, need 400), 599→L2, 600→L3', () => {
  assert.deepEqual(levelFor(0), { level: 1, into: 0, need: 200 });
  assert.deepEqual(levelFor(200), { level: 2, into: 0, need: 400 });
  assert.equal(levelFor(599).level, 2);
  assert.equal(levelFor(600).level, 3);
});

test('answerXp: counting correct, box-1, combo 3, no crit → 18', () => {
  assert.deepEqual(answerXp({ counts: true, correct: true, hard: true, comboBefore: 3, rng: () => 0.9 }), { xp: 18, critical: false });
});

test('answerXp: crit doubles → 36', () => {
  assert.deepEqual(answerXp({ counts: true, correct: true, hard: true, comboBefore: 3, rng: () => 0.01 }), { xp: 36, critical: true });
});

test('answerXp: combo bonus capped at 10', () => {
  assert.equal(answerXp({ counts: true, correct: true, hard: false, comboBefore: 50, rng: () => 0.9 }).xp, 20);
});

test('answerXp: practice correct → 2, no crit', () => {
  assert.deepEqual(answerXp({ counts: false, correct: true, hard: true, comboBefore: 5, rng: () => 0 }), { xp: 2, critical: false });
});

test('answerXp: wrong → 0', () => {
  assert.deepEqual(answerXp({ counts: true, correct: false, hard: true, comboBefore: 5, rng: () => 0 }), { xp: 0, critical: false });
});

test('roundBonus: 20, or 70 when perfect', () => {
  assert.equal(roundBonus(false), 20);
  assert.equal(roundBonus(true), 70);
});

test('examXp: 28 counting + 2 practice, passed → 194; perfect adds 150', () => {
  assert.equal(examXp({ countingCorrect: 28, practiceCorrect: 2, passed: true, perfect: false }), 194);
  assert.equal(examXp({ countingCorrect: 28, practiceCorrect: 2, passed: true, perfect: true }), 344);
  assert.equal(examXp({ countingCorrect: 10, practiceCorrect: 0, passed: false, perfect: false }), 50);
});

test('rollChest: rng 0.5 → null; 0.1 then 0.1 → freeze; at max freezes → xp in [50,150]', () => {
  assert.equal(rollChest(() => 0.5, 0), null);
  assert.deepEqual(rollChest(fixed(0.1, 0.1), 0), { kind: 'freeze' });
  const c = rollChest(fixed(0.1, 0.1, 0.5), CONFIG.maxFreezes);
  assert.equal(c.kind, 'xp');
  assert.ok(c.xp >= 50 && c.xp <= 150);
  assert.equal(rollChest(fixed(0.1, 0.9, 0), 0).xp, 50);
  assert.equal(rollChest(fixed(0.1, 0.9, 0.999999), 0).xp, 150);
});

test('recordActivity: crossing 100 answers sets goalJustHit once; second call same day → false', () => {
  const g0 = emptyGame();
  const a = recordActivity(g0, { today: T, xp: 10, answers: 99, correct: 90 });
  assert.equal(a.goalJustHit, false);
  const b = recordActivity(a.game, { today: T, xp: 10, answers: 1, correct: 1 });
  assert.equal(b.goalJustHit, true);
  assert.equal(b.game.goalDays, 1);
  assert.equal(b.game.goalStreak, 1);
  assert.equal(b.game.lastGoalDay, T);
  assert.deepEqual(b.game.days[T], { xp: 20, answers: 100, correct: 91, newBy: {} });
  const c = recordActivity(b.game, { today: T, xp: 5, answers: 5, correct: 5 });
  assert.equal(c.goalJustHit, false);
  assert.equal(c.game.goalDays, 1);
  assert.equal(g0.xp, 0); // input not mutated
});

test('recordActivity: 7th consecutive goal day earns a freeze, capped at 2', () => {
  let g = emptyGame();
  let last;
  for (let i = 0; i < 7; i++) {
    last = recordActivity(g, { today: addDays(T, i), answers: 100 });
    g = last.game;
  }
  assert.equal(g.goalStreak, 7);
  assert.equal(g.freezes, 1);
  assert.equal(last.freezeEarned, true);
  g = { ...g, freezes: 2 };
  last = recordActivity(g, { today: addDays(T, 7), answers: 100 });
  for (let i = 8; i < 14; i++) last = recordActivity(last.game, { today: addDays(T, i), answers: 100 });
  assert.equal(last.game.goalStreak, 14);
  assert.equal(last.game.freezes, 2);
  assert.equal(last.freezeEarned, false);
});

test('recordActivity: a gap day restarts the goal streak at 1 and keeps the best', () => {
  let g = recordActivity(emptyGame(), { today: T, answers: 100 }).game;
  g = recordActivity(g, { today: addDays(T, 1), answers: 100 }).game;
  g = recordActivity(g, { today: addDays(T, 3), answers: 100 }).game;
  assert.equal(g.goalStreak, 1);
  assert.equal(g.bestGoalStreak, 2);
});

test('recordActivity: levelUp reports the new level when xp crosses a threshold', () => {
  const g = { ...emptyGame(), xp: 190 };
  assert.equal(recordActivity(g, { today: T, xp: 5 }).levelUp, null);
  assert.equal(recordActivity(g, { today: T, xp: 10 }).levelUp, 2);
});

test('recordActivity: prunes days older than historyDays', () => {
  const old = addDays(T, -(CONFIG.historyDays + 1));
  const edge = addDays(T, -CONFIG.historyDays);
  const g = { ...emptyGame(), days: { [old]: { xp: 1, answers: 1, correct: 1, newBy: {} }, [edge]: { xp: 1, answers: 1, correct: 1, newBy: {} } } };
  const r = recordActivity(g, { today: T, xp: 1 }).game;
  assert.equal(r.days[old], undefined);
  assert.ok(r.days[edge]);
});

test('loadGame(undefined, progress) migrates xp from timesCorrect', () => {
  const g = loadGame(undefined, { a: { timesCorrect: 3 }, b: { timesCorrect: 2 }, c: {} });
  assert.equal(g.xp, 50);
  assert.deepEqual({ ...g, xp: 0 }, emptyGame());
  assert.equal(loadGame('junk', { a: { timesCorrect: 1 } }).xp, 10);
  assert.equal(loadGame([], {}).xp, 0);
});

test('loadGame({xp:5}, …) keeps saved fields and fills missing ones', () => {
  const g = loadGame({ xp: 5 }, { a: { timesCorrect: 9 } });
  assert.equal(g.xp, 5);
  assert.equal(g.v, 1);
  assert.deepEqual(g.days, {});
});

test('newLeft: 20 minus today newBy for that collection, never below 0', () => {
  const g = addNew(addNew(emptyGame(), T, 'main', 5), T, 'main', 3);
  assert.equal(newLeft(g, T, 'main'), 12);
  assert.equal(newLeft(g, T, 'paintings'), 20);
  assert.equal(newLeft(addNew(g, T, 'main', 50), T, 'main'), 0);
  assert.equal(newLeft(g, addDays(T, 1), 'main'), 20);
  assert.equal(emptyGame().days[T], undefined);
});

test('xpVsYesterday: today minus yesterday', () => {
  const g = { ...emptyGame(), days: { [T]: { xp: 80, answers: 0, correct: 0, newBy: {} }, [addDays(T, -1)]: { xp: 30, answers: 0, correct: 0, newBy: {} } } };
  assert.equal(xpVsYesterday(g, T), 50);
  assert.equal(xpVsYesterday(emptyGame(), T), 0);
});

test('heatmap: 2 weeks has 14 cells, first is a Monday, cells after today are future', () => {
  const wed = '2026-12-16';
  const g = { ...emptyGame(), days: { [wed]: { xp: 700, answers: 0, correct: 0, newBy: {} }, [T]: { xp: 100, answers: 0, correct: 0, newBy: {} } } };
  const h = heatmap(g, wed, 2);
  assert.equal(h.length, 14);
  assert.equal(h[0].day, '2026-12-07');
  assert.equal(new Date(h[0].day + 'T00:00:00Z').getUTCDay(), 1);
  assert.equal(h[13].day, '2026-12-20');
  const idx = h.findIndex((c) => c.day === wed);
  assert.ok(h.slice(idx + 1).every((c) => c.future && c.level === 0));
  assert.ok(h.slice(0, idx + 1).every((c) => !c.future));
  assert.equal(h[idx].level, 3);
  assert.equal(h.find((c) => c.day === T).level, 1);
  assert.equal(h[0].level, 0);
});

test('ACHIEVEMENTS has 24 unique ids', () => {
  assert.equal(ACHIEVEMENTS.length, 24);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, 24);
  assert.ok(ACHIEVEMENTS.every((a) => a.emoji && a.title && a.target > 0 && a.stat));
});

test('checkAchievements unlocks streak7 once and reports it only the first time', () => {
  const g = emptyGame();
  const ctx = achievementContext(g, { bestDayStreak: 7, mastered: 0, deckMasters: 0 });
  const first = checkAchievements(g, ctx, T);
  assert.deepEqual(first.unlocked.map((a) => a.id).sort(), ['streak3', 'streak7']);
  assert.equal(first.game.achievements.streak7, T);
  const second = checkAchievements(first.game, ctx, addDays(T, 1));
  assert.deepEqual(second.unlocked, []);
  assert.equal(second.game.achievements.streak7, T);
});

test('deckMastersOf counts only fully mastered decks', () => {
  const qs = [
    { id: 'a', deck: 'x' }, { id: 'b', deck: 'x' },
    { id: 'c', deck: 'y' }, { id: 'd', deck: 'z' },
  ];
  const progress = { a: { box: MAX_BOX }, b: { box: MAX_BOX }, c: { box: MAX_BOX }, d: { box: MAX_BOX - 1 } };
  assert.equal(deckMastersOf(qs, progress), 2);
  assert.equal(deckMastersOf(qs, { ...progress, b: { box: 1 } }), 1);
  assert.equal(deckMastersOf([], progress), 0);
});

test('achievementProgress caps at target', () => {
  const a = ACHIEVEMENTS.find((x) => x.id === 'mastered50');
  assert.deepEqual(achievementProgress(a, { mastered: 20 }), [20, 50]);
  assert.deepEqual(achievementProgress(a, { mastered: 80 }), [50, 50]);
});

test('loadGame repairs corrupt days and achievements', () => {
  const g = loadGame({ xp: 5, days: [], achievements: 'x' }, {});
  assert.deepEqual(g.days, {});
  assert.deepEqual(g.achievements, {});
  assert.equal(g.xp, 5);
  assert.deepEqual(addNew({ ...emptyGame(), days: { [T]: { xp: 0, answers: 0, correct: 0 } } }, T, 'main', 2).days[T].newBy, { main: 2 });
});
