// Game layer: XP, levels, daily goal, streak freezes, chests, history. Pure: no storage, no DOM,
// no clock (`today` is passed in) and randomness only through an injected `rng`.

import { CONFIG, MAX_BOX } from './config.js';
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
  const game = { ...emptyGame(), ...saved };
  if (!isPlainObject(game.days)) game.days = {};
  if (!isPlainObject(game.achievements)) game.achievements = {};
  return game;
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
  const prev = day.newBy || {};
  const newBy = { ...prev, [collection]: (prev[collection] ?? 0) + n };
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

const A = (id, emoji, title, target, stat) => ({ id, emoji, title, target, stat });
export const ACHIEVEMENTS = [
  A('streak3', '🔥', '3-day streak', 3, 'bestDayStreak'),
  A('streak7', '🔥', '7-day streak', 7, 'bestDayStreak'),
  A('streak30', '🔥', '30-day streak', 30, 'bestDayStreak'),
  A('streak100', '🔥', '100-day streak', 100, 'bestDayStreak'),
  A('combo10', '⚡', 'Combo ×10', 10, 'bestCombo'),
  A('combo25', '⚡', 'Combo ×25', 25, 'bestCombo'),
  A('perfect1', '💯', 'Perfect round', 1, 'perfectRounds'),
  A('perfect10', '💯', 'Perfect round ×10', 10, 'perfectRounds'),
  A('goal1', '🎯', 'Daily goal hit', 1, 'goalDays'),
  A('goal7', '🎯', '7 goal days in a row', 7, 'bestGoalStreak'),
  A('level5', '⭐', 'Level 5', 5, 'level'),
  A('level10', '🌟', 'Level 10', 10, 'level'),
  A('level25', '👑', 'Level 25', 25, 'level'),
  A('mastered50', '🧠', '50 questions mastered', 50, 'mastered'),
  A('mastered250', '🧠', '250 questions mastered', 250, 'mastered'),
  A('mastered500', '🧠', '500 questions mastered', 500, 'mastered'),
  A('answers100', '✅', '100 answers', 100, 'answersTotal'),
  A('answers1000', '✅', '1,000 answers', 1000, 'answersTotal'),
  A('answers5000', '✅', '5,000 answers', 5000, 'answersTotal'),
  A('crit25', '💥', '25 critical hits', 25, 'criticals'),
  A('exam1', '🎓', 'Exam passed', 1, 'examsPassed'),
  A('examPerfect', '🏆', 'Perfect exam', 1, 'perfectExams'),
  A('deckMaster', '📚', 'Deck mastered', 1, 'deckMasters'),
  A('comeback', '🌱', 'Comeback', 1, 'comebacks'),
];

export function achievementContext(game, { bestDayStreak, mastered, deckMasters }) {
  return {
    bestDayStreak, mastered, deckMasters, level: levelFor(game.xp).level,
    bestCombo: game.bestCombo, perfectRounds: game.perfectRounds, goalDays: game.goalDays,
    bestGoalStreak: game.bestGoalStreak, answersTotal: game.answersTotal, criticals: game.criticals,
    examsPassed: game.examsPassed, perfectExams: game.perfectExams, comebacks: game.comebacks,
  };
}

// Records today's date for each newly met achievement; never re-reports one already unlocked.
export function checkAchievements(game, ctx, today) {
  const unlocked = ACHIEVEMENTS.filter((a) => !game.achievements[a.id] && (ctx[a.stat] ?? 0) >= a.target);
  if (!unlocked.length) return { game, unlocked };
  const achievements = { ...game.achievements };
  for (const a of unlocked) achievements[a.id] = today;
  return { game: { ...game, achievements }, unlocked };
}

export function achievementProgress(a, ctx) {
  return [Math.min(ctx[a.stat] ?? 0, a.target), a.target];
}

// Decks (by `deck`) in which every question is in the top box. Empty decks never exist here.
export function deckMastersOf(questions, progress) {
  const decks = new Map();
  for (const q of questions) {
    const done = progress?.[q.id]?.box === MAX_BOX;
    decks.set(q.deck, (decks.get(q.deck) ?? true) && done);
  }
  return [...decks.values()].filter(Boolean).length;
}
