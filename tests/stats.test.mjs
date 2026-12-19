import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extendDayStreak, applyRoundDone, currentDayStreak, emptyStats } from '../stats.js';
import { addDays } from '../dates.js';

const T = '2026-03-10';

test('extendDayStreak: gap 3 with 2 freezes continues and uses 2', () => {
  const r = extendDayStreak({ ...emptyStats(), dayStreak: 5, bestDayStreak: 5, lastTestDay: T }, addDays(T, 3), 2);
  assert.equal(r.stats.dayStreak, 6);
  assert.equal(r.freezesUsed, 2);
});

test('extendDayStreak: gap 3 with 1 freeze resets', () => {
  const r = extendDayStreak({ ...emptyStats(), dayStreak: 5, bestDayStreak: 5, lastTestDay: T }, addDays(T, 3), 1);
  assert.equal(r.stats.dayStreak, 1);
  assert.equal(r.freezesUsed, 0);
});

test('applyRoundDone does not touch passStreak or testsTaken', () => {
  const prev = { ...emptyStats(), passStreak: 4, bestPassStreak: 4, testsTaken: 7, dayStreak: 2, bestDayStreak: 2, lastTestDay: T };
  const r = applyRoundDone(prev, { today: addDays(T, 1) });
  assert.equal(r.stats.passStreak, 4);
  assert.equal(r.stats.testsTaken, 7);
  assert.equal(r.stats.dayStreak, 3);
  assert.equal(r.freezesUsed, 0);
});

test('currentDayStreak counts a coverable gap as alive', () => {
  const s = { ...emptyStats(), dayStreak: 5, lastTestDay: T };
  assert.equal(currentDayStreak(s, addDays(T, 3), 2), 5);
  assert.equal(currentDayStreak(s, addDays(T, 3), 1), 0);
});
