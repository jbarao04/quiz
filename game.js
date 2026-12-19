// Game layer: XP, levels, daily goal, streak freezes, chests, history. Pure: no storage, no DOM,
// no clock (`today` is passed in) and randomness only through an injected `rng`.

import { CONFIG } from './config.js';
import { addDays, daysBetween } from './dates.js';

export function emptyGame() {
  return {
    v: 1, xp: 0, freezes: 0, goalStreak: 0, bestGoalStreak: 0, goalDays: 0, lastGoalDay: null,
    bestCombo: 0, criticals: 0, perfectRounds: 0, roundsDone: 0, answersTotal: 0,
    examsPassed: 0, perfectExams: 0, comebacks: 0, achievements: {}, days: {},
  };
}

const isPlainObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Saved game, or (first run / invalid) a fresh one with XP migrated from past correct answers.
export function loadGame(saved, progress) {
  if (!isPlainObject(saved)) {
    const correct = Object.values(progress || {}).reduce((n, e) => n + (Number(e?.timesCorrect) || 0), 0);
    return { ...emptyGame(), xp: CONFIG.xp.base * correct };
  }
  return { ...emptyGame(), ...saved };
}

// Reaching level L takes 100·L·(L−1) XP in total.
export function levelFor(xp) {
  const level = Math.floor((1 + Math.sqrt(1 + xp / 25)) / 2);
  return { level, into: xp - 100 * level * (level - 1), need: 200 * level };
}

// XP for one answer. `counts` = first answer of the day to this question (full XP);
// otherwise a correct answer is practice. Wrong answers earn nothing.
export function answerXp({ counts, correct, hard, comboBefore, rng }, config = CONFIG) {
  const x = config.xp;
  if (!correct) return { xp: 0, critical: false };
  if (!counts) return { xp: x.practice, critical: false };
  let xp = x.base + (hard ? x.hard : 0) + Math.min(comboBefore, x.comboCap);
  const critical = rng() < config.critChance;
  if (critical) xp *= 2;
  return { xp, critical };
}

export function roundBonus(perfect, config = CONFIG) {
  return config.xp.roundDone + (perfect ? config.xp.perfectRound : 0);
}

export function examXp({ countingCorrect, practiceCorrect, passed, perfect }, config = CONFIG) {
  const x = config.xp;
  return countingCorrect * x.examCorrect + practiceCorrect * x.examPractice
    + (passed ? x.examPass : 0) + (perfect ? x.examPerfect : 0);
}

// Chest after a round: null, a freeze, or bonus XP (a freeze becomes XP when already at the cap).
export function rollChest(rng, freezes, config = CONFIG) {
  if (!(rng() < config.chestChance)) return null;
  const freeze = rng() < config.chestFreezeShare && freezes < config.maxFreezes;
  if (freeze) return { kind: 'freeze' };
  const [min, max] = config.chestXp;
  return { kind: 'xp', xp: min + Math.floor(rng() * (max - min + 1)) };
}

export function recordActivity(game, { today, xp = 0, answers = 0, correct = 0 }, config = CONFIG) {
  const day = game.days[today] || { xp: 0, answers: 0, correct: 0, newBy: {} };
  const nextDay = { ...day, xp: day.xp + xp, answers: day.answers + answers, correct: day.correct + correct };
  const cutoff = addDays(today, -config.historyDays);
  const days = {};
  for (const [k, v] of Object.entries(game.days)) if (k >= cutoff) days[k] = v;
  days[today] = nextDay;

  const next = { ...game, xp: game.xp + xp, answersTotal: game.answersTotal + answers, days };
  const goalJustHit = day.answers < config.dailyGoal && nextDay.answers >= config.dailyGoal;
  let freezeEarned = false;
  if (goalJustHit) {
    next.goalDays = game.goalDays + 1;
    next.goalStreak = game.lastGoalDay && daysBetween(game.lastGoalDay, today) === 1 ? game.goalStreak + 1 : 1;
    next.bestGoalStreak = Math.max(game.bestGoalStreak, next.goalStreak);
    next.lastGoalDay = today;
    if (next.goalStreak % config.freezeEvery === 0 && game.freezes < config.maxFreezes) {
      next.freezes = game.freezes + 1;
      freezeEarned = true;
    }
  }
  const before = levelFor(game.xp).level;
  const after = levelFor(next.xp).level;
  return { game: next, goalJustHit, levelUp: after > before ? after : null, freezeEarned };
}

export function newLeft(game, today, collection, config = CONFIG) {
  const used = game.days[today]?.newBy?.[collection] ?? 0;
  return Math.max(0, config.newPerDay - used);
}

export function addNew(game, today, collection, n) {
  const day = game.days[today] || { xp: 0, answers: 0, correct: 0, newBy: {} };
  const newBy = { ...day.newBy, [collection]: (day.newBy[collection] ?? 0) + n };
  return { ...game, days: { ...game.days, [today]: { ...day, newBy } } };
}

export function xpVsYesterday(game, today) {
  return (game.days[today]?.xp ?? 0) - (game.days[addDays(today, -1)]?.xp ?? 0);
}

// weeks×7 cells, oldest→newest, Monday-first columns, ending on the Sunday of today's week.
export function heatmap(game, today, weeks) {
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday
  const start = addDays(today, -dow - (weeks - 1) * 7);
  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const day = addDays(start, i);
    const future = day > today;
    const xp = future ? 0 : game.days[day]?.xp ?? 0;
    const level = xp <= 0 ? 0 : xp <= 150 ? 1 : xp <= 600 ? 2 : 3;
    cells.push({ day, xp, level, future });
  }
  return cells;
}
