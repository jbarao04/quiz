// Round flow: one question at a time with instant feedback (option colours, sound,
// "+N XP", combo), misses re-queued until answered, then the end-of-round screen.
// The answer feedback updates the DOM in place; only moving to the next question
// re-renders. `today` is read on every answer (a round can cross midnight).

import { CONFIG, MAX_BOX } from '../config.js';
import { todayKey } from '../dates.js';
import { applyAnswer, buildRound, mistakeIds } from '../scheduler.js';
import { emptyStats, applyRoundDone, masteryOf } from '../stats.js';
import {
  createRound, currentId, answerRound, advance, addXp, isDone, dropId, pruneRound, summary,
} from '../session.js';
import {
  loadGame, answerXp, roundBonus, rollChest, recordActivity, newLeft, addNew,
  achievementContext, checkAchievements, deckMastersOf,
} from '../game.js';
import { load, save, remove, KEYS } from '../storage.js';
import * as gh from '../github.js';
import { renderRich } from '../render.js';
import { questions, byId, hiddenSet, mainCollection, collectionOf, collectionTitle, visibleQuestions } from '../data.js';
import { go, current } from '../router.js';
import { esc, render, icon, sheet, overlay, banner, confetti, toast, sendQueued } from '../ui.js';
import { play, haptic } from '../sound.js';
import { prefetchImages, questionImage } from './exam.js';

const ADVANCE_MS = 1000;

let cur = null; // the round on screen (also saved under KEYS.currentRound)
let advanceTimer = null;
let closeSheet = null;
let end = null; // { kind: 'end', … } after a round, or { kind: 'empty', scope } for "Done for today"

// ---------------------------------------------------------------- scopes

// The collection a scope draws new questions from (null: no new questions).
const scopeCollection = (scope) => (scope.kind === 'collection' ? scope.id : scope.kind === 'deck' ? mainCollection() : null);

function scopeQuestions(scope) {
  if (scope.kind === 'collection') return questions.filter((q) => collectionOf(q) === scope.id);
  if (scope.kind === 'deck') return questions.filter((q) => collectionOf(q) === mainCollection() && q.deck === scope.id);
  return questions;
}

const scopeTitle = (scope) => (scope.kind === 'mistakes' ? 'Mistakes' : scope.kind === 'deck' ? scope.id : collectionTitle(scope.id));

// ---------------------------------------------------------------- start / load

// Builds and saves a new round, then opens it. False when nothing is left today.
export function startRound(scope, { practice = false } = {}) {
  const today = todayKey();
  const progress = load(KEYS.progress, {});
  const hidden = [...hiddenSet()];
  let game = loadGame(load(KEYS.game), progress);
  const collection = scopeCollection(scope);
  const ids = scope.kind === 'mistakes'
    ? mistakeIds({ questions, progress, hidden, today })
    : buildRound({
      questions: scopeQuestions(scope), progress, hidden, today, practice,
      newLeft: collection && !practice ? newLeft(game, today, collection) : 0,
    });
  if (!ids.length) return false;

  const fresh = ids.filter((id) => !progress[id]).length;
  if (fresh && collection) {
    game = addNew(game, today, collection, fresh);
    save(KEYS.game, game);
  }
  const optionCounts = Object.fromEntries(ids.map((id) => [id, byId.get(id).options.length]));
  cur = createRound({ ids, optionCounts, scope, practice, startedAt: new Date().toISOString() });
  save(KEYS.currentRound, cur);
  prefetchImages(ids.map((id) => byId.get(id).image));
  end = null;
  go('round', { dir: 'push' });
  return true;
}

// The saved round, with questions deleted or hidden since dropped. An answer
// whose feedback was showing when the app closed is already recorded, so it
// moves on. A round that turns out finished is credited here (end screen data
// kept for showRoundEnd) and null is returned.
export function getRound() {
  const saved = load(KEYS.currentRound, null);
  if (!saved || !Array.isArray(saved.queue) || !saved.items || typeof saved.items !== 'object') return null;
  const hidden = hiddenSet();
  let round = pruneRound(saved, (id) => byId.has(id) && !hidden.has(id));
  if (!round) { remove(KEYS.currentRound); return null; }
  if (round.feedback) round = advance(round);
  if (isDone(round)) { finishRound(round); return null; }
  if (round !== saved) save(KEYS.currentRound, round);
  return round;
}

// ---------------------------------------------------------------- round screen

export function showRound(enter = false) {
  stopTimer();
  cur = getRound();
  if (!cur) return end ? showRoundEnd() : go('home');
  const id = currentId(cur);
  const q = byId.get(id);
  const order = cur.items[id].order;
  render(`
    <header class="round-bar">
      <button class="icon-btn" data-action="round-leave" aria-label="Leave round (it is saved)">${icon.close}</button>
      <div class="bar" role="progressbar" aria-label="Round progress" aria-valuemin="0" aria-valuemax="${cur.total}" aria-valuenow="${cur.cleared}"><div id="round-fill" style="width:${pct(cur)}%"></div></div>
      <span id="combo" class="combo${cur.combo ? '' : ' zero'}" aria-label="Combo">🔥 ${cur.combo}</span>
    </header>
    <div id="crit-slot" class="crit-slot"></div>
    <article class="card round-card${enter ? ' enter' : ''}" data-action="round-hold">
      ${collectionOf(q) === mainCollection() ? `<div class="deck">${esc(q.deck)}</div>` : '' /* elsewhere the deck can give the answer away */}
      ${questionImage(q.image)}
      <div class="question rich">${renderRich(q.question)}</div>
    </article>
    <div class="options${enter ? ' enter' : ''}" role="list">
      ${order.map((oi, pos) => `
        <button class="option" role="listitem" data-action="round-answer" data-pos="${pos}">
          <span class="key">${pos + 1}</span><span class="rich">${renderRich(q.options[oi])}</span><span class="mark" aria-hidden="true"></span>
        </button>`).join('')}
    </div>
    <div id="reveal" class="reveal" hidden></div>
    <p class="hint desktop-only">Keys: 1–${order.length} answer · Enter continue</p>
  `, 'round');
}

const pct = (round) => (round.total ? (100 * round.cleared) / round.total : 0);

function answer(pos) {
  if (!cur || current() !== 'round') return;
  const today = todayKey();
  const id = currentId(cur);
  const q = byId.get(id);
  const chosen = cur.items[id].order[pos];
  if (chosen === undefined) return;
  const correct = chosen === q.answer;
  const res = answerRound(cur, correct);
  if (!res) return; // feedback already showing: double tap

  const progress = load(KEYS.progress, {});
  const prev = progress[id];
  let game = loadGame(load(KEYS.game), progress); // before progress changes (first-run migration reads it)
  const counts = !cur.practice && prev?.lastSeen !== today && res.firstTry;
  if (counts) {
    progress[id] = applyAnswer(prev, correct, today);
    save(KEYS.progress, progress);
    if (correct && prev?.timesWrong >= 3) game.comebacks += 1;
  }
  const { xp, critical } = answerXp({ counts, correct, hard: !prev || prev.box === 1, comboBefore: res.comboBefore, rng: Math.random });
  cur = addXp(res.round, xp, critical);
  const act = recordActivity(game, { today, xp, answers: 1, correct: correct ? 1 : 0 });
  game = act.game;
  if (critical) game.criticals += 1;
  game.bestCombo = Math.max(game.bestCombo, cur.combo); // so combo achievements unlock right away
  const ach = checkAchievements(game, achContext(game, progress), today);
  game = ach.game;
  save(KEYS.game, game);
  save(KEYS.currentRound, cur);

  showFeedback(pos, correct, xp, critical, q);
  celebrate({ levelUp: act.levelUp, goalJustHit: act.goalJustHit, freezeEarned: act.freezeEarned, unlocked: ach.unlocked });

  if (correct) advanceTimer = setTimeout(next, ADVANCE_MS);
  else openWrongSheet(q);
}

function achContext(game, progress) {
  const visible = visibleQuestions();
  const stats = { ...emptyStats(), ...load(KEYS.stats, {}) };
  return achievementContext(game, {
    bestDayStreak: stats.bestDayStreak,
    mastered: masteryOf(visible, progress).mastered,
    deckMasters: deckMastersOf(visible, progress),
  });
}

// In-place feedback: no render().
function showFeedback(pos, correct, xp, critical, q) {
  const buttons = [...document.querySelectorAll('.options .option')];
  const order = cur.items[q.id].order;
  buttons.forEach((b, i) => {
    const isAnswer = order[i] === q.answer;
    if (i === pos) b.classList.add(correct ? 'right' : 'wrong');
    else if (isAnswer) b.classList.add('right');
    else b.classList.add('dim');
    b.setAttribute('aria-disabled', 'true');
    const mark = b.querySelector('.mark');
    if (mark && (i === pos || isAnswer)) mark.textContent = isAnswer ? '✓' : '✕';
  });
  if (correct && xp > 0) {
    const label = document.createElement('span');
    label.className = 'xp-float';
    label.textContent = `+${xp} XP`;
    buttons[pos]?.querySelector('.mark')?.before(label);
  }
  const combo = document.getElementById('combo');
  if (combo) {
    combo.textContent = `🔥 ${cur.combo}`;
    combo.classList.toggle('zero', cur.combo === 0);
    combo.classList.remove('bump');
    if (correct && cur.combo > 0) { void combo.offsetWidth; combo.classList.add('bump'); }
  }
  const fill = document.getElementById('round-fill');
  if (fill) fill.style.width = pct(cur) + '%';
  if (critical) {
    const slot = document.getElementById('crit-slot');
    if (slot) slot.innerHTML = '<span class="crit-pill">⚡ CRITICAL · 2× XP</span>';
  }
  play(critical ? 'critical' : correct ? 'correct' : 'wrong');
  haptic(correct ? 'success' : 'error');
}

// Level-up overlay, then goal confetti, then achievement banners, one after another.
function celebrate({ levelUp, goalJustHit, freezeEarned, unlocked = [] }) {
  const steps = [];
  if (levelUp) steps.push([2600, () => {
    play('levelup');
    overlay(`<div class="big-emoji">⭐</div><h2>Level ${levelUp}</h2><p class="muted">Level up!</p>`, 2400);
  }]);
  if (goalJustHit) steps.push([1400, () => {
    play('goal');
    confetti(40);
    toast(`Daily goal reached · ${CONFIG.dailyGoal} answers 🎯`);
  }]);
  if (freezeEarned) steps.push([3400, () => banner('<span class="banner-emoji">❄️</span><span><b>Streak freeze earned</b><br><small class="muted">7 goal days in a row</small></span>')]);
  for (const a of unlocked) steps.push([3400, () => {
    play('achievement');
    banner(`<span class="banner-emoji">${a.emoji}</span><span><b>${esc(a.title)}</b><br><small class="muted">Achievement unlocked</small></span>`);
  }]);
  let at = 350; // after the answer sound
  for (const [ms, fn] of steps) { setTimeout(fn, at); at += ms; }
}

function openWrongSheet(q) {
  closeSheet = sheet(`
    <h2 class="sheet-title bad">Not quite</h2>
    <div class="ans right"><span>Answer</span><div class="rich">${renderRich(q.options[q.answer])}</div></div>
    ${q.explanation ? `<div class="explanation rich">${renderRich(q.explanation)}</div>` : ''}
    <p class="muted small">This one comes back at the end of the round.</p>
    <div class="sheet-actions">
      <button class="btn primary" data-action="round-continue" autofocus>Continue</button>
      <button class="link-btn danger" data-action="round-remove">Remove question</button>
    </div>`, { modal: true });
  document.querySelector('.sheet [autofocus]')?.focus();
}

// Tapping the card while a correct answer waits to move on holds it there.
function hold() {
  if (!cur?.feedback?.correct || !advanceTimer) return;
  stopTimer();
  const q = byId.get(currentId(cur));
  const reveal = document.getElementById('reveal');
  if (!reveal) return;
  reveal.innerHTML = `
    ${q.explanation ? `<div class="explanation rich">${renderRich(q.explanation)}</div>` : ''}
    <div class="sheet-actions">
      <button class="btn primary" data-action="round-continue">Continue</button>
      <button class="link-btn danger" data-action="round-remove">Remove question</button>
    </div>`;
  reveal.hidden = false;
  reveal.querySelector('.btn')?.focus();
}

function next() {
  stopTimer();
  if (!cur?.feedback || current() !== 'round') return;
  if (closeSheet) { closeSheet(); closeSheet = null; }
  cur = advance(cur);
  save(KEYS.currentRound, cur);
  if (isDone(cur)) {
    finishRound(cur);
    cur = null;
    go('round-end', { dir: 'push' });
  } else {
    showRound(true);
  }
}

function stopTimer() {
  clearTimeout(advanceTimer);
  advanceTimer = null;
}

function leave() {
  stopTimer();
  if (closeSheet) { closeSheet(); closeSheet = null; }
  go('home', { dir: 'pop' });
}

// Same as removing from exam results: hidden here at once, removal issue queued.
function removeCurrent() {
  if (!cur?.feedback) return;
  const id = currentId(cur);
  const q = byId.get(id);
  if (!confirm(`Remove ${id}?\n\nIt is hidden on this device right away, and a removal request is sent to GitHub.`)) return;
  const hidden = load(KEYS.hidden, []);
  if (!hidden.includes(id)) hidden.push(id);
  save(KEYS.hidden, hidden);
  gh.enqueue(gh.removalRequest(q, todayKey()));
  sendQueued('Removal request sent ✓', 'Removal request queued');
  cur = dropId(cur, id);
  if (cur.total <= 0) {
    stopTimer();
    if (closeSheet) { closeSheet(); closeSheet = null; }
    remove(KEYS.currentRound);
    cur = null;
    return go('home', { dir: 'pop' });
  }
  save(KEYS.currentRound, cur);
  next();
}

// ---------------------------------------------------------------- end of round

// Credits a finished round: bonus XP, counters, day streak (spending freezes),
// chest; then clears the saved round and keeps what the end screen shows.
function finishRound(round) {
  const today = todayKey();
  const s = summary(round);
  const progress = load(KEYS.progress, {});
  let game = loadGame(load(KEYS.game), progress);
  const bonus = roundBonus(s.perfect);
  let act = recordActivity(game, { today, xp: bonus });
  game = act.game;
  let levelUp = act.levelUp;
  if (s.perfect) game.perfectRounds += 1;
  game.roundsDone += 1;
  game.bestCombo = Math.max(game.bestCombo, round.bestCombo);

  const done = applyRoundDone(load(KEYS.stats, emptyStats()), { today, freezes: game.freezes });
  game.freezes = Math.max(0, game.freezes - done.freezesUsed);
  save(KEYS.stats, done.stats);

  // The chest is credited now (so it is never lost) and revealed on tap.
  const chest = rollChest(Math.random, game.freezes);
  if (chest?.kind === 'xp') {
    act = recordActivity(game, { today, xp: chest.xp });
    game = act.game;
    levelUp = act.levelUp || levelUp;
  } else if (chest?.kind === 'freeze') game.freezes += 1;

  const ach = checkAchievements(game, achContext(game, progress), today);
  game = ach.game;
  save(KEYS.game, game);
  remove(KEYS.currentRound);

  const reachedTop = Object.entries(round.items)
    .filter(([id, it]) => it.firstCorrect === true && progress[id]?.box === MAX_BOX && progress[id]?.lastSeen === today).length;
  end = {
    kind: 'end', scope: round.scope, practice: round.practice, summary: s, bonus, reachedTop,
    chest, chestOpen: false, levelUp, unlocked: ach.unlocked, records: done.records, fresh: true,
  };
}

export function showRoundEnd() {
  if (!end) return go('home');
  const today = todayKey();
  const game = loadGame(load(KEYS.game), load(KEYS.progress, {}));
  const answers = game.days[today]?.answers ?? 0;
  const goal = `
    <div class="goal-line">
      <span class="goal-num">${answers} / ${CONFIG.dailyGoal}</span>
      <div class="bar"><div style="width:${Math.min(100, (100 * answers) / CONFIG.dailyGoal)}%"></div></div>
      <span class="muted goal-note">${answers >= CONFIG.dailyGoal ? 'Goal ✓' : `${CONFIG.dailyGoal - answers} to go`}</span>
    </div>`;

  if (end.kind === 'empty') {
    const canPractice = end.scope.kind !== 'mistakes';
    render(`
      <section class="round-done">
        <div class="medal calm" aria-hidden="true">✓</div>
        <h1>Done for today</h1>
        <p class="muted">${end.scope.kind === 'mistakes' ? 'No recent mistakes to review.' : `You've answered everything in ${esc(scopeTitle(end.scope))} for today. Come back tomorrow.`}</p>
      </section>
      ${goal}
      <div class="end-actions">
        ${canPractice ? `<button class="btn primary" data-action="round-practice">Practice anyway<small>No box changes, practice XP only</small></button>` : ''}
        <button class="btn ${canPractice ? 'ghost' : 'primary'}" data-action="round-done">Done</button>
      </div>
    `, 'round-end');
    return;
  }

  const { summary: s, bonus, chest } = end;
  render(`
    <section class="round-done">
      <div class="medal${s.perfect ? ' perfect' : ''}" aria-hidden="true">${s.perfect ? '🏆' : '⭐'}</div>
      <h1>${s.perfect ? 'Perfect round' : 'Round complete'}</h1>
      <p class="xp-line"><b>+${s.xp + bonus} XP</b>${s.criticals ? ` · ${s.criticals} critical${s.criticals > 1 ? 's' : ''}` : ''}${end.practice ? ' · practice' : ''}</p>
    </section>
    <div class="tiles">
      <div class="tile"><b>${s.accuracy}%</b><i>first try</i></div>
      <div class="tile"><b>🔥 ${s.bestCombo}</b><i>best combo</i></div>
      <div class="tile"><b>+${end.reachedTop}</b><i>to box 5</i></div>
    </div>
    ${goal}
    ${end.records.length ? `<section class="records">${end.records.map((r) => `<div class="record">${esc(r.label)}</div>`).join('')}</section>` : ''}
    ${chest ? `<div id="chest-slot">${end.chestOpen ? chestReveal(chest) : `<button class="chest" data-action="chest-open"><span class="chest-emoji" aria-hidden="true">🎁</span><span><b>You found a chest</b><small>Tap to open</small></span></button>`}</div>` : ''}
    <div class="end-actions">
      <button class="btn primary" data-action="round-again">Another round</button>
      <button class="btn ghost" data-action="round-done">Done</button>
    </div>
  `, 'round-end');

  if (end.fresh) {
    end.fresh = false;
    play('round');
    haptic('success');
    if (s.perfect) confetti(30);
    celebrate({ levelUp: end.levelUp, unlocked: end.unlocked });
  }
}

const chestReveal = (chest) => chest.kind === 'freeze'
  ? '<div class="chest open"><span class="chest-emoji" aria-hidden="true">❄️</span><span><b>Streak freeze</b><small>Covers a missed day</small></span></div>'
  : `<div class="chest open"><span class="chest-emoji" aria-hidden="true">✨</span><span><b>+${chest.xp} XP</b><small>Bonus from the chest</small></span></div>`;

function openChest() {
  if (!end?.chest || end.chestOpen) return;
  end.chestOpen = true;
  play('chest');
  haptic('heavy');
  const slot = document.getElementById('chest-slot');
  if (slot) slot.innerHTML = chestReveal(end.chest);
}

function again(practice) {
  const scope = end?.scope ?? { kind: 'collection', id: mainCollection() };
  if (startRound(scope, { practice })) return;
  end = { kind: 'empty', scope };
  showRoundEnd();
}

// ---------------------------------------------------------------- actions & keys

export const actions = {
  'round-start': (el) => {
    const scope = el.dataset.kind === 'mistakes' ? { kind: 'mistakes' } : { kind: el.dataset.kind, id: el.dataset.id };
    if (startRound(scope)) return;
    end = { kind: 'empty', scope };
    go('round-end', { dir: 'push' });
  },
  'round-answer': (el) => answer(Number(el.dataset.pos)),
  'round-hold': () => hold(),
  'round-continue': () => next(),
  'round-remove': () => removeCurrent(),
  'round-leave': () => leave(),
  'round-again': () => again(end?.practice ?? false),
  'round-practice': () => again(true),
  'round-done': () => go('home', { dir: 'pop' }),
  'chest-open': () => openChest(),
};

// Round keys: 1–4 answer, Enter/Space continue while feedback shows.
export function keys(e) {
  if (!cur) return;
  if (/^[1-9]$/.test(e.key) && !cur.feedback) {
    const pos = Number(e.key) - 1;
    if (pos < cur.items[currentId(cur)].order.length) { e.preventDefault(); answer(pos); }
  } else if ((e.key === 'Enter' || e.key === ' ') && cur.feedback) {
    e.preventDefault();
    next();
  }
}
