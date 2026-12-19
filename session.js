// Round state: one question at a time, misses re-queued until answered correctly.
// Pure: every function returns a new round and never mutates its input.
import { shuffle } from './scheduler.js';

export function createRound({ ids: rawIds, optionCounts, scope, practice, startedAt, rng = Math.random }) {
  const ids = [...new Set(rawIds)];
  const items = {};
  for (const id of ids) {
    if (!Number.isInteger(optionCounts[id]) || optionCounts[id] < 1) {
      throw new Error(`createRound: invalid option count for ${id}`);
    }
    const order = shuffle(Array.from({ length: optionCounts[id] }, (_, i) => i), rng);
    items[id] = { order, attempts: 0, firstCorrect: null };
  }
  return {
    v: 1, scope, practice, startedAt,
    queue: ids.slice(), pos: 0, items,
    total: ids.length, cleared: 0,
    combo: 0, bestCombo: 0, xp: 0, criticals: 0, answers: 0,
    feedback: null,
  };
}

export function currentId(round) {
  return round.pos < round.queue.length ? round.queue[round.pos] : null;
}

// Null when feedback is already showing (double tap).
export function answerRound(round, correct) {
  if (round.feedback) return null;
  const id = currentId(round);
  if (id === null) return null;
  const item = round.items[id];
  const firstTry = item.attempts === 0;
  const comboBefore = round.combo;
  let combo = round.combo;
  if (firstTry) combo = correct ? combo + 1 : 0;
  else if (!correct) combo = 0;
  const next = {
    ...round,
    items: { ...round.items, [id]: { ...item, attempts: item.attempts + 1, firstCorrect: firstTry ? correct : item.firstCorrect } },
    queue: correct ? round.queue : [...round.queue, id],
    cleared: round.cleared + (correct ? 1 : 0),
    combo,
    bestCombo: Math.max(round.bestCombo, combo),
    answers: round.answers + 1,
    feedback: { correct },
  };
  return { round: next, firstTry, comboBefore };
}

export function advance(round) {
  return { ...round, feedback: null, pos: round.pos + 1 };
}

export function addXp(round, xp, critical) {
  return { ...round, xp: round.xp + xp, criticals: round.criticals + (critical ? 1 : 0) };
}

export function isDone(round) {
  return round.pos >= round.queue.length;
}

// Removes the id's pending occurrences (the one at pos too unless its feedback is showing).
export function dropId(round, id) {
  const keepFrom = round.feedback ? round.pos + 1 : round.pos;
  let pending = 0;
  const queue = round.queue.filter((q, i) => {
    if (q === id && i >= keepFrom) { pending++; return false; }
    return true;
  });
  const items = { ...round.items };
  if (!queue.includes(id)) delete items[id];
  // Pending occurrences mean the question was never answered correctly.
  return { ...round, queue, items, total: pending > 0 ? round.total - 1 : round.total };
}

export function pruneRound(round, existsFn) {
  let r = round;
  for (const id of Object.keys(round.items)) {
    if (!existsFn(id)) r = dropId(r, id);
  }
  return r.total > 0 ? r : null;
}

export function summary(round) {
  const firstTryCorrect = Object.values(round.items).filter((i) => i.firstCorrect === true).length;
  const { total } = round;
  return {
    total, firstTryCorrect,
    accuracy: total > 0 ? Math.round((100 * firstTryCorrect) / total) : 0,
    bestCombo: round.bestCombo, xp: round.xp, criticals: round.criticals,
    perfect: total > 0 && firstTryCorrect === total,
  };
}
