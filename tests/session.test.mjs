import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRound, currentId, answerRound, advance, addXp, isDone, dropId, pruneRound, summary } from '../session.js';

const rng = () => 0.5;
const make = (ids = ['a', 'b', 'c']) =>
  createRound({
    ids,
    optionCounts: Object.fromEntries(ids.map((id) => [id, 4])),
    scope: { kind: 'collection', id: 'main' },
    practice: false,
    startedAt: '2026-12-19T10:00:00.000Z',
    rng,
  });
const step = (r, correct) => {
  const a = answerRound(r, correct);
  return advance(a.round);
};

test('createRound builds queue, shuffled orders and zeroed counters', () => {
  const r = make();
  assert.deepEqual(r.queue, ['a', 'b', 'c']);
  assert.equal(r.total, 3);
  assert.equal(r.pos, 0);
  assert.equal(r.feedback, null);
  assert.deepEqual([...r.items.a.order].sort(), [0, 1, 2, 3]);
  assert.equal(r.items.a.attempts, 0);
  assert.equal(r.items.a.firstCorrect, null);
  assert.equal(currentId(r), 'a');
});

test('wrong answer requeues at end and resets combo', () => {
  let r = step(make(), true);
  assert.equal(r.combo, 1);
  const before = r;
  const res = answerRound(r, false);
  assert.deepEqual(before.queue, ['a', 'b', 'c']);
  assert.equal(before.feedback, null);
  assert.equal(res.firstTry, true);
  assert.equal(res.comboBefore, 1);
  assert.equal(res.round.combo, 0);
  assert.equal(res.round.bestCombo, 1);
  assert.deepEqual(res.round.queue, ['a', 'b', 'c', 'b']);
  assert.deepEqual(res.round.feedback, { correct: false });
  assert.equal(res.round.items.b.firstCorrect, false);
  assert.equal(res.round.cleared, 1);
});

test('retry correct keeps combo and does not count as first try', () => {
  let r = make(['a', 'b']);
  r = step(r, true); // a ok, combo 1
  r = step(r, false); // b wrong, combo 0
  assert.equal(currentId(r), 'b');
  const res = answerRound(r, true);
  assert.equal(res.firstTry, false);
  assert.equal(res.comboBefore, 0);
  assert.equal(res.round.combo, 0);
  assert.equal(res.round.items.b.firstCorrect, false);
  assert.equal(res.round.items.b.attempts, 2);
  assert.equal(res.round.cleared, 2);
  assert.equal(res.round.answers, 3);
});

test('retry correct keeps a running combo untouched', () => {
  let r = make(['a', 'b']);
  r = step(r, false); // a wrong
  r = step(r, true); // b right, combo 1
  const res = answerRound(r, true); // a retry
  assert.equal(res.round.combo, 1);
});

test('second answer while feedback showing returns null', () => {
  const r = make();
  const res = answerRound(r, true);
  assert.equal(answerRound(res.round, false), null);
});

test('round ends only after every missed question is answered correctly', () => {
  let r = make(['a', 'b']);
  r = step(r, false);
  r = step(r, true);
  assert.equal(isDone(r), false);
  assert.equal(currentId(r), 'a');
  r = step(r, false);
  assert.equal(isDone(r), false);
  r = step(r, true);
  assert.equal(isDone(r), true);
  assert.equal(currentId(r), null);
  assert.equal(r.cleared, r.total);
});

test('addXp accumulates xp and criticals without mutating', () => {
  const r = make();
  const r2 = addXp(r, 12, true);
  const r3 = addXp(r2, 10, false);
  assert.equal(r.xp, 0);
  assert.equal(r3.xp, 22);
  assert.equal(r3.criticals, 1);
});

test('pruneRound drops missing ids and returns null when empty', () => {
  const r = make(['a', 'b', 'c']);
  const p = pruneRound(r, (id) => id !== 'b');
  assert.deepEqual(p.queue, ['a', 'c']);
  assert.equal(p.total, 2);
  assert.equal(p.items.b, undefined);
  assert.deepEqual(r.queue, ['a', 'b', 'c']);
  assert.equal(r.total, 3);
  assert.equal(pruneRound(r, () => false), null);
});

test('dropId keeps total for cleared questions and drops requeued copies', () => {
  let r = make(['a', 'b']);
  r = step(r, true); // a cleared
  const res = answerRound(r, false); // b wrong -> queue a b b, feedback showing
  const d = dropId(res.round, 'a');
  assert.equal(d.total, 2); // a was cleared
  assert.deepEqual(d.queue, ['a', 'b', 'b']); // earlier occurrence before pos stays
  const d2 = dropId(res.round, 'b');
  assert.equal(d2.total, 1);
  assert.deepEqual(d2.queue, ['a', 'b']); // pos entry kept while feedback showing
  assert.equal(res.round.total, 2);
});

test('summary: perfect only when every first try was correct', () => {
  let r = make(['a', 'b']);
  r = step(r, true);
  r = step(r, true);
  assert.deepEqual(summary(r), { total: 2, firstTryCorrect: 2, accuracy: 100, bestCombo: 2, xp: 0, criticals: 0, perfect: true });
  let m = make(['a', 'b', 'c']);
  m = step(m, true);
  m = step(m, false);
  m = step(m, true);
  m = step(m, true);
  const s = summary(m);
  assert.equal(s.firstTryCorrect, 2);
  assert.equal(s.accuracy, 67);
  assert.equal(s.perfect, false);
  assert.equal(summary({ ...make([]), total: 0 }).accuracy, 0);
  assert.equal(summary(make([])).perfect, false);
});

test('pruneRound keeps a finished round so the caller can finalize it', () => {
  let r = make(['a', 'b']);
  r = step(r, true);
  r = step(r, true);
  assert.equal(isDone(r), true);
  const p = pruneRound(r, () => true);
  assert.notEqual(p, null);
  assert.equal(p.total, 2);
});

test('dropId on a retried-correct question keeps total', () => {
  let r = make(['a', 'b']);
  r = step(r, false); // a wrong -> a b a
  r = step(r, true); // b ok
  r = step(r, true); // a retry ok, advanced
  assert.equal(isDone(r), true);
  const d = dropId(r, 'a');
  assert.equal(d.total, 2);
  assert.ok(d.items.a);
});

test('dropId on a missed question before retry lowers total, items survive via earlier occurrence', () => {
  let r = make(['a', 'b']);
  r = step(r, false); // a wrong -> a b a, pos 1
  const d = dropId(r, 'a');
  assert.equal(d.total, 1);
  assert.deepEqual(d.queue, ['a', 'b']);
  assert.ok(d.items.a);
});

test('createRound dedupes ids and rejects bad option counts', () => {
  const r = createRound({ ids: ['a', 'a', 'b'], optionCounts: { a: 2, b: 3 }, scope: { kind: 'deck', id: 'x' }, practice: false, startedAt: 't', rng });
  assert.deepEqual(r.queue, ['a', 'b']);
  assert.equal(r.total, 2);
  assert.throws(() => createRound({ ids: ['a', 'z'], optionCounts: { a: 2 }, scope: {}, practice: false, startedAt: 't', rng }), /z/);
  assert.throws(() => createRound({ ids: ['a'], optionCounts: { a: 0 }, scope: {}, practice: false, startedAt: 't', rng }), /a/);
});
