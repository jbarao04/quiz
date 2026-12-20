// Exam flow: starting a test, answering questions, submitting, and the results review.

import { todayKey } from '../dates.js';
import { applyAnswer, buildTest, shuffle, maxWrongFor, countsFor } from '../scheduler.js';
import { loadGame, examXp, recordActivity, checkAchievements } from '../game.js';
import { achContext, celebrate, stopCelebrations, getRound } from './round.js';
import { play, haptic } from '../sound.js';
import { emptyStats, applyTestResult } from '../stats.js';
import { load, save, remove, KEYS } from '../storage.js';
import * as gh from '../github.js';
import { renderRich } from '../render.js';
import { questions, byId, collectionOf, collectionTitle, collectionById, resolveCollection, hiddenSet, getTest, saveTest, TEST_FORMAT } from '../data.js';
import { go } from '../router.js';
import { esc, render, topbar, toast, icon, confetti, zoomImage, sendQueued } from '../ui.js';

export function startTest(collection) {
  if (!collectionById(collection)) return toast('Pick a deck first.');
  // One session at a time: the same exam continues; another exam or a round asks first.
  const running = getTest();
  if (running && running.collection === collection) return go('test');
  if (running && !confirm(`A ${collectionTitle(running.collection)} exam is in progress. Discard it and start a ${collectionTitle(collection)} exam?`)) return;
  const round = getRound({ quiet: true });
  if (round) {
    if (!confirm(`A round is in progress (${round.cleared} / ${round.total} answered). Discard it and start an exam?`)) return;
    remove(KEYS.currentRound);
  }
  const pool = questions.filter((q) => collectionOf(q) === collection);
  const ids = buildTest({ questions: pool, progress: load(KEYS.progress, {}), hidden: [...hiddenSet()], today: todayKey() });
  if (!ids.length) return toast('No questions available.');
  const t = {
    v: TEST_FORMAT,
    collection,
    startedAt: new Date().toISOString(),
    index: 0,
    items: ids.map((id) => ({ id, order: shuffle(byId.get(id).options.map((_, i) => i)), chosen: null })),
  };
  saveTest(t);
  prefetchImages(ids.map((id) => byId.get(id).image));
  showTest();
}

// Load a test's images up front, so the service worker caches them and the
// test still works if the connection drops halfway.
export function prefetchImages(urls) {
  for (const url of new Set(urls.filter(Boolean))) fetch(url, { mode: 'cors' }).catch(() => {});
}

// Painting (or any) image for a question. Tap to view it full screen.
export const questionImage = (src) => src
  ? `<button class="q-image" data-action="zoom" aria-label="Show image full screen"><img src="${esc(src)}" alt="" crossorigin="anonymous" decoding="async"></button>`
  : '';

export function showTest() {
  const t = getTest();
  if (!t) return go('today');
  const it = t.items[t.index];
  const q = byId.get(it.id);
  const n = t.items.length;
  const isLast = t.index === n - 1;
  const answered = t.items.filter((i) => i.chosen != null).length;

  render(`
    <header class="round-bar">
      <button class="icon-btn" data-action="go" data-to="today" aria-label="Leave test (it is saved)">${icon.close}</button>
      <div class="bar" role="progressbar" aria-label="Question ${t.index + 1} of ${n}" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${answered}"><div style="width:${(answered / n) * 100}%"></div></div>
      <span class="combo zero" aria-label="Question number">${t.index + 1}/${n}</span>
    </header>
    <article class="card round-card">
      ${questionImage(q.image)}
      <div class="question rich">${renderRich(q.question)}</div>
    </article>
    <div class="options" role="list">
      ${it.order.map((oi, pos) => `
        <button class="option ${it.chosen === oi ? 'selected' : ''}" role="listitem" data-action="choose" data-opt="${oi}" aria-pressed="${it.chosen === oi}">
          <span class="key">${pos + 1}</span><span class="rich">${renderRich(q.options[oi])}</span>
        </button>`).join('')}
    </div>
    <nav class="test-nav">
      <button class="btn ghost" data-action="prev" ${t.index === 0 ? 'disabled' : ''}>‹ Back</button>
      ${isLast
        ? `<button class="btn primary" data-action="submit">Submit</button>`
        : `<button class="btn ${it.chosen != null ? 'primary' : 'ghost'}" data-action="next">Next ›</button>`}
    </nav>
    <p class="hint desktop-only">Keys: 1–${q.options.length} answer · Enter next · ← →</p>
  `, 'test');
}

let advanceTimer;
function choose(opt) {
  const t = getTest();
  if (!t) return;
  clearTimeout(advanceTimer);
  t.items[t.index].chosen = opt;
  saveTest(t);
  showTest();
  if (t.index < t.items.length - 1) advanceTimer = setTimeout(() => move(1), 280);
}

function move(delta) {
  clearTimeout(advanceTimer);
  const t = getTest();
  if (!t) return;
  const i = t.index + delta;
  if (i < 0 || i >= t.items.length) return;
  t.index = i;
  saveTest(t);
  showTest();
}

export function submitTest() {
  const t = getTest();
  if (!t) return;
  const unanswered = t.items.filter((i) => i.chosen == null).length;
  if (unanswered && !confirm(`${unanswered} question${unanswered > 1 ? 's are' : ' is'} unanswered and will count as wrong. Submit anyway?`)) return;

  const today = todayKey();
  const progress = load(KEYS.progress, {});
  let game = loadGame(load(KEYS.game), progress); // before progress changes (first-run migration reads it)
  let countingCorrect = 0;
  let practiceCorrect = 0;
  const items = t.items.map((it) => {
    const q = byId.get(it.id);
    const correct = it.chosen === q.answer;
    // Once-a-day rule: only the first answer of the day to a question moves its box.
    if (countsFor({ practice: false, prev: progress[q.id], today, firstTry: true })) {
      progress[q.id] = applyAnswer(progress[q.id], correct, today);
      if (correct) countingCorrect += 1;
    } else if (correct) practiceCorrect += 1;
    // Snapshot the question so the review still works if it is later deleted.
    return { id: q.id, deck: q.deck, question: q.question, image: q.image, options: q.options, answer: q.answer, explanation: q.explanation, chosen: it.chosen, correct };
  });
  const total = items.length;
  const correct = items.filter((i) => i.correct).length;
  const maxWrong = maxWrongFor(total);
  const passed = total - correct <= maxWrong;
  const perfect = total > 0 && correct === total;
  const { stats, records, freezesUsed } = applyTestResult(load(KEYS.stats, emptyStats()), { correct, total, passed, today, freezes: game.freezes });
  const xp = examXp({ countingCorrect, practiceCorrect, passed, perfect });
  const act = recordActivity(game, { today, xp, answers: items.filter((i) => i.chosen != null).length, correct });
  game = act.game;
  if (passed) game.examsPassed += 1;
  if (perfect) game.perfectExams += 1;
  game.freezes = Math.max(0, game.freezes - freezesUsed);
  save(KEYS.stats, stats); // before achContext reads it
  const ach = checkAchievements(game, achContext(game, progress), today);
  game = ach.game;

  save(KEYS.progress, progress);
  save(KEYS.stats, stats);
  save(KEYS.game, game);
  save(KEYS.lastResult, {
    date: today, collection: t.collection, correct, total, passed, maxWrong, records, items, xp, fresh: true,
    levelUp: act.levelUp, goalJustHit: act.goalJustHit, freezeEarned: act.freezeEarned, unlocked: ach.unlocked,
  });
  remove(KEYS.currentTest);
  showResults();
}

// ---------------------------------------------------------------- results

function reviewItem(it, hidden, open) {
  const your = it.chosen == null ? '<em>No answer</em>' : renderRich(it.options[it.chosen]);
  const body = `
    ${open ? '' : questionImage(it.image)}
    <div class="answers">
      ${it.correct ? '' : `<div class="ans wrong"><span>Your answer</span><div class="rich">${your}</div></div>`}
      <div class="ans right"><span>Correct answer</span><div class="rich">${renderRich(it.options[it.answer])}</div></div>
    </div>
    <div class="explanation rich">${renderRich(it.explanation)}</div>
    <div class="review-actions">
      ${hidden.has(it.id)
        ? `<span class="muted">Removed · hidden on this device</span>`
        : `<button class="btn small danger-ghost" data-action="remove-q" data-id="${esc(it.id)}">Remove question</button>`}
      <span class="muted id">${esc(it.id)}</span>
    </div>`;
  if (open) {
    return `<article class="review wrong-item"><div class="deck">${esc(it.deck.replace(/-/g, ' '))}</div>${questionImage(it.image)}<div class="question rich">${renderRich(it.question)}</div>${body}</article>`;
  }
  return `<details class="review"><summary><span class="tick">✓</span><span class="rich">${renderRich(it.question)}${it.image ? ' 🖼' : ''}</span></summary>${body}</details>`;
}

export function showResults() {
  const r = load(KEYS.lastResult, null);
  if (!r) return go('today');
  const hidden = hiddenSet();
  const wrong = r.items.filter((i) => !i.correct);
  const right = r.items.filter((i) => i.correct);
  const burst = r.fresh && (r.records.length || r.passed);
  const coll = resolveCollection(r.collection, r.items.map((i) => i.id));

  render(`
    ${topbar(coll ? `Results · ${collectionTitle(coll)}` : 'Results')}
    <section class="score ${r.passed ? 'pass' : 'fail'}">
      <div class="score-num">${r.correct}<span>/ ${r.total}</span></div>
      <div class="verdict">${r.passed ? 'Passed' : 'Failed'}</div>
      <div class="muted">${r.total - r.correct} wrong · pass allows up to ${r.maxWrong}</div>
      ${r.xp != null ? `<p class="xp-line"><b>+${r.xp} XP</b></p>` : ''}
    </section>
    ${r.records.length ? `<section class="records">${r.records.map((x) => `<div class="record">${esc(x.label)}</div>`).join('')}</section>` : ''}
    <div class="results-actions">
      <button class="btn primary" data-action="start" data-collection="${esc(coll)}">New test</button>
    </div>
    ${wrong.length ? `<h2 class="section-title">Wrong (${wrong.length})</h2>${wrong.map((i) => reviewItem(i, hidden, true)).join('')}` : ''}
    ${right.length ? `<h2 class="section-title">Correct (${right.length})</h2>${right.map((i) => reviewItem(i, hidden, false)).join('')}` : ''}
    <div class="results-actions"><button class="btn primary" data-action="start" data-collection="${esc(coll)}">New test</button></div>
  `, 'results');

  if (burst) confetti(r.records.length ? 40 : 18);
  if (r.fresh) {
    play(r.passed ? 'round' : 'wrong');
    haptic(r.passed ? 'success' : 'error');
    celebrateResult(r);
  }
  if (r.fresh) save(KEYS.lastResult, { ...r, fresh: false });
}

function celebrateResult(r) {
  stopCelebrations();
  celebrate({ levelUp: r.levelUp, goalJustHit: r.goalJustHit, freezeEarned: r.freezeEarned, unlocked: r.unlocked });
}

function removeQuestion(id) {
  const r = load(KEYS.lastResult, null);
  const q = byId.get(id) || r?.items.find((i) => i.id === id);
  if (!q) return;
  if (!confirm(`Remove ${id}?\n\nIt is hidden on this device right away, and a removal request is sent to GitHub.`)) return;
  const hidden = load(KEYS.hidden, []);
  if (!hidden.includes(id)) hidden.push(id);
  save(KEYS.hidden, hidden);
  gh.enqueue(gh.removalRequest(q, todayKey()));
  showResults();
  sendQueued('Removal request sent ✓', 'Removal request queued');
}

export const actions = {
  start: (el) => startTest(el.dataset.collection),
  zoom: (el) => zoomImage(el.querySelector('img')?.src),
  continue: () => go('test'),
  choose: (el) => choose(Number(el.dataset.opt)),
  prev: () => move(-1),
  next: () => move(1),
  submit: () => submitTest(),
  'remove-q': (el) => removeQuestion(el.dataset.id),
};

// Test-screen keys: 1–9 answer, Enter next/submit, arrows move.
export function keys(e) {
  const t = getTest();
  if (!t) return;
  const it = t.items[t.index];
  if (/^[1-9]$/.test(e.key)) {
    const pos = Number(e.key) - 1;
    if (pos < it.order.length) { e.preventDefault(); choose(it.order[pos]); }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (t.index === t.items.length - 1) submitTest(); else move(1);
  } else if (e.key === 'ArrowRight') move(1);
  else if (e.key === 'ArrowLeft') move(-1);
}
