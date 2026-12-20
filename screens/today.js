// Today: streak and level chip, the daily-goal ring, one big Start round (or
// Continue round / Continue exam / Done for today), then Exam, Review mistakes and
// the outbox note. No collection is the default: Start round and Exam open a
// sheet to pick one. Only one round or exam is in progress at a time.

import { CONFIG } from '../config.js';
import { todayKey, daysBetween, addDays } from '../dates.js';
import { mistakeIds, deckCounts } from '../scheduler.js';
import { emptyStats, currentDayStreak } from '../stats.js';
import { loadGame, levelFor, xpVsYesterday } from '../game.js';
import { load, remove, KEYS } from '../storage.js';
import * as gh from '../github.js';
import { questions, loadProblem, collections, collectionTitle, visibleQuestions, hiddenSet, getTest } from '../data.js';
import { esc, render, icon, largeTitle, tabbar, group, row, sheet } from '../ui.js';
import { getRound, roundSizeFor, canPractice, scopeTitle } from './round.js';
import { collectionIcon } from './decks.js';

const SECONDS_PER_ANSWER = 12;
const RING_KEY = 'quiz.ringShown'; // sessionStorage: { day, answers } last drawn, so the ring grows from there
const R = 38;
const CIRC = 2 * Math.PI * R;

function outboxNote() {
  const n = gh.outbox().length;
  if (!n) return '';
  const err = load(KEYS.lastSendError, null);
  const why = !gh.getToken() ? ' · add a token in Settings' : err ? ' · ' + esc(err) : '';
  return `<button class="outbox-note" data-action="go" data-to="settings" data-dir="tab">⏳ ${n} request${n > 1 ? 's' : ''} waiting to send${why}</button>`;
}

function lastShown(today) {
  try {
    const v = JSON.parse(sessionStorage.getItem(RING_KEY));
    return v?.day === today ? Number(v.answers) || 0 : 0;
  } catch { return 0; }
}
function rememberShown(today, answers) {
  try { sessionStorage.setItem(RING_KEY, JSON.stringify({ day: today, answers })); } catch { /* private mode */ }
}

const ringOffset = (answers) => CIRC * (1 - Math.min(1, answers / CONFIG.dailyGoal));

// Activity-style ring, drawn at `from` answers; showToday animates it to today's count.
const ring = (from, answers) => `
  <svg class="ring" viewBox="0 0 92 92" aria-hidden="true">
    <circle class="ring-track" cx="46" cy="46" r="${R}"/>
    <circle id="ring-fill" class="ring-fill${from || answers ? '' : ' empty'}" cx="46" cy="46" r="${R}"
      stroke-dasharray="${CIRC.toFixed(2)}" style="stroke-dashoffset:${ringOffset(from).toFixed(2)}" transform="rotate(-90 46 46)"/>
    <text class="ring-text" x="46" y="52" text-anchor="middle">${Math.min(100, Math.round((100 * answers) / CONFIG.dailyGoal))}%</text>
  </svg>`;

function beatYesterday(game, today) {
  const diff = xpVsYesterday(game, today);
  const yesterday = game.days[addDays(today, -1)]?.xp ?? 0;
  if (diff > 0) return `<span class="ahead">▲ ${diff} XP ahead of yesterday</span>`;
  if (diff < 0) return `<span class="behind">${-diff} XP to beat yesterday</span>`;
  return yesterday ? '<span class="behind">Level with yesterday</span>' : '';
}

// Per collection: round size right now, again + due count, visible pool size.
function collectionState(progress, today) {
  return collections.map((c) => {
    const scope = { kind: 'collection', id: c.id };
    const pool = visibleQuestions(c.id);
    const due = Object.values(deckCounts(pool, progress, today)).reduce((n, x) => n + x.again + x.due, 0);
    return { c, scope, size: roundSizeFor(scope), due, pool: pool.length };
  });
}

// The main button: the one session in progress (Continue round or Continue exam),
// else Start round (opens the deck picker), or Done for today.
function mainCta({ round, test, state }) {
  if (round) {
    const where = round.scope ? `${esc(scopeTitle(round.scope))} · ` : '';
    return `<button class="btn primary cta" data-action="go" data-to="round" data-dir="push">Continue round<small>${where}${round.cleared} / ${round.total} answered${round.practice ? ' · practice' : ''}</small></button>`;
  }
  if (test) {
    const answered = test.items.filter((i) => i.chosen != null).length;
    return `<button class="btn primary cta" data-action="continue">Continue exam<small>${esc(collectionTitle(test.collection))} · ${answered} / ${test.items.length} answered</small></button>`;
  }
  if (state.some((s) => s.size)) {
    const due = state.reduce((n, s) => n + s.due, 0);
    return `<button class="btn primary cta" data-action="pick-round">Start round<small>Choose a deck${due ? ` · ${due} due` : ''}</small></button>`;
  }
  const practice = state.some((s) => canPractice(s.scope));
  return `
    <section class="done-card">
      <div class="done-head"><span class="done-check" aria-hidden="true">✓</span><span><b>Done for today</b><small>Congratulations! You've finished everything for now.</small></span></div>
      ${practice ? '<button class="btn ghost cta" data-action="pick-practice">Practice anyway<small>Choose a deck · no box changes, practice XP only</small></button>' : ''}
    </section>`;
}

// Deck picker sheet. kind: 'round' | 'practice' | 'exam'.
function pick(kind) {
  const state = collectionState(load(KEYS.progress, {}), todayKey());
  const rows = state.map(({ c, scope, size, due, pool }) => {
    const ico = collectionIcon(c);
    const base = { icon: ico.glyph, iconBg: ico.bg, title: c.title };
    if (kind === 'exam') {
      return row({ ...base, sub: pool ? `${Math.min(CONFIG.testSize, pool)} questions` : 'No questions yet', action: 'start', attrs: `data-collection="${esc(c.id)}"${pool ? '' : ' disabled'}` });
    }
    if (kind === 'practice') {
      const ok = canPractice(scope);
      return row({ ...base, sub: ok ? 'Questions answered today' : 'Nothing answered today', action: 'round-practice-anyway', attrs: `data-kind="collection" data-id="${esc(c.id)}"${ok ? '' : ' disabled'}` });
    }
    return row({ ...base, sub: size ? `${size} question${size > 1 ? 's' : ''} · ${due} due` : 'Done for today', action: 'round-start', attrs: `data-kind="collection" data-id="${esc(c.id)}"` });
  });
  const title = { round: 'Start a round', practice: 'Practice anyway', exam: 'Start an exam' }[kind];
  const foot = kind === 'exam' ? `Pass with ≤ ${CONFIG.passMaxWrong} wrong.` : kind === 'practice' ? 'No box changes, practice XP only.' : '';
  sheet(`
    <h2 class="sheet-title">${title}</h2>
    ${group(rows, { foot })}
    <div class="sheet-actions"><button class="btn ghost" data-action="sheet-dismiss">Cancel</button></div>
  `, { closeOnAction: true, label: title });
}

export function showToday() {
  const today = todayKey();
  const progress = load(KEYS.progress, {});
  const game = loadGame(load(KEYS.game), progress);
  const stats = { ...emptyStats(), ...load(KEYS.stats, {}) };
  const round = getRound({ quiet: true });
  const test = getTest();
  const last = load(KEYS.lastResult, null);
  const state = collectionState(progress, today);

  // Chip: streak (❄️ when freezes are keeping it alive) and level.
  const streak = currentDayStreak(stats, today, game.freezes);
  const frozen = streak > 0 && stats.lastTestDay && daysBetween(stats.lastTestDay, today) > 1;
  const { level } = levelFor(game.xp);
  const chip = `<button class="chip" data-action="go" data-to="progress" data-dir="tab" aria-label="${streak} day streak${frozen ? ', kept by a streak freeze' : ''}, level ${level}">
    <span class="${streak ? 'flame' : 'flame off'}">🔥 ${streak}${frozen ? ' ❄️' : ''}</span><span class="dot" aria-hidden="true">·</span><span class="lv">Lv ${level}</span></button>`;
  const plus = `<button class="plus-btn" data-action="go" data-to="add" data-dir="push" aria-label="Add question">${icon.plus}</button>`;

  // Daily goal.
  const answers = game.days[today]?.answers ?? 0;
  const from = Math.min(lastShown(today), answers);
  const remaining = Math.max(0, CONFIG.dailyGoal - answers);
  const goalNote = remaining
    ? `answers today · ~${Math.max(1, Math.ceil((remaining * SECONDS_PER_ANSWER) / 60))} min left`
    : '<span class="reached">Goal reached 🎉</span>';

  // One session at a time: while a round or an exam is in progress, Today offers
  // only to continue or discard it. Otherwise: Exam (picker) and Review mistakes.
  const active = round || test;
  const anyPool = state.some((s) => s.pool);
  const examRow = row({
    icon: icon.exam, title: 'Exam', action: 'pick-exam', attrs: anyPool ? '' : 'disabled',
    sub: `Choose a deck · ${CONFIG.testSize} questions · pass with ≤ ${CONFIG.passMaxWrong} wrong`,
  });
  const mistakes = mistakeIds({ questions, progress, hidden: [...hiddenSet()], today, practice: false, limit: Infinity }).length;
  const mistakesRow = mistakes
    ? row({ icon: icon.mistakes, iconBg: 'var(--bad)', title: 'Review mistakes', sub: `${mistakes} from this week`, action: 'round-start', attrs: 'data-kind="mistakes"' })
    : '';
  const discard = round
    ? '<button class="link-btn review-last danger" data-action="abandon-round">Discard the round in progress</button>'
    : test ? '<button class="link-btn review-last danger" data-action="abandon">Discard the exam in progress</button>' : '';

  render(`
    ${largeTitle('Today', chip + plus)}
    ${loadProblem ? `<p class="notice">${esc(loadProblem)}</p>` : ''}
    <section class="hero">
      ${ring(from, answers)}
      <div class="hero-meta">
        <b>${answers} / ${CONFIG.dailyGoal}</b>
        <span>${goalNote}</span>
        ${beatYesterday(game, today)}
      </div>
    </section>
    ${mainCta({ round, test, state })}
    ${active ? discard : group([examRow, mistakesRow])}
    ${outboxNote()}
    ${last && !active ? `<button class="link-btn review-last" data-action="go" data-to="results" data-dir="push">Review last exam (${last.correct}/${last.total})</button>` : ''}
    ${tabbar('today')}
  `, 'today');

  // Grow the ring from what was last drawn this session: flush the start value,
  // then set the end one so the CSS transition runs (none with reduced motion).
  rememberShown(today, answers);
  const fill = document.getElementById('ring-fill');
  if (fill && from !== answers) {
    void getComputedStyle(fill).strokeDashoffset;
    fill.style.strokeDashoffset = ringOffset(answers).toFixed(2);
  }
}

export const actions = {
  'pick-round': () => pick('round'),
  'pick-practice': () => pick('practice'),
  'pick-exam': () => pick('exam'),
  'sheet-dismiss': () => {}, // the sheet closes itself (closeOnAction)
  abandon: () => {
    if (confirm('Discard the exam in progress? Nothing from it will be counted.')) { remove(KEYS.currentTest); showToday(); }
  },
  'abandon-round': () => {
    if (confirm('Discard the round in progress? Answers you already gave still count.')) { remove(KEYS.currentRound); showToday(); }
  },
};
