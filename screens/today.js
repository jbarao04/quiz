// Today: streak and level chip, the daily-goal ring, one big Start round (or
// Continue round / Done for today), then Exam, Review mistakes and the outbox note.

import { CONFIG } from '../config.js';
import { todayKey, daysBetween, addDays } from '../dates.js';
import { mistakeIds, deckCounts } from '../scheduler.js';
import { emptyStats, currentDayStreak } from '../stats.js';
import { loadGame, levelFor, xpVsYesterday } from '../game.js';
import { load, remove, KEYS } from '../storage.js';
import * as gh from '../github.js';
import { questions, loadProblem, mainCollection, collectionTitle, visibleQuestions, hiddenSet, getTest } from '../data.js';
import { esc, render, icon, largeTitle, tabbar, group, row } from '../ui.js';
import { getRound, roundSizeFor, canPractice } from './round.js';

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

// The main round button: Continue round, Start round, or Done for today.
function roundCta({ round, main, counts }) {
  if (round) {
    const where = round.scope?.kind === 'mistakes' ? 'Mistakes · '
      : round.scope?.kind === 'deck' ? `${esc(round.scope.id)} · `
      : round.scope?.id && round.scope.id !== main ? `${esc(collectionTitle(round.scope.id))} · ` : '';
    return `<button class="btn primary cta" data-action="go" data-to="round" data-dir="push">Continue round<small>${where}${round.cleared} / ${round.total} answered${round.practice ? ' · practice' : ''}</small></button>`;
  }
  const scope = { kind: 'collection', id: main };
  const size = roundSizeFor(scope);
  if (size) {
    const due = Object.values(counts).reduce((n, c) => n + c.again + c.due, 0);
    return `<button class="btn primary cta" data-action="round-start" data-kind="collection" data-id="${esc(main)}">Start round<small>${size} question${size > 1 ? 's' : ''} · ${due} due</small></button>`;
  }
  const practice = canPractice(scope);
  return `
    <section class="done-card">
      <div class="done-head"><span class="done-check" aria-hidden="true">✓</span><span><b>Done for today</b><small>Congratulations! You've finished everything for now.</small></span></div>
      ${practice ? `<button class="btn ghost cta" data-action="round-practice-anyway" data-kind="collection" data-id="${esc(main)}">Practice anyway<small>No box changes, practice XP only</small></button>` : ''}
    </section>`;
}

export function showToday() {
  const today = todayKey();
  const main = mainCollection();
  const progress = load(KEYS.progress, {});
  const game = loadGame(load(KEYS.game), progress);
  const stats = { ...emptyStats(), ...load(KEYS.stats, {}) };
  const round = getRound({ quiet: true });
  const test = getTest();
  const last = load(KEYS.lastResult, null);
  const counts = deckCounts(visibleQuestions(main), progress, today);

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

  // Exam row (main collection, or the exam in progress anywhere).
  const mainPool = visibleQuestions(main).length;
  const examRow = test
    ? row({
      icon: icon.exam, title: 'Continue exam', action: 'continue',
      sub: `${test.collection !== main ? collectionTitle(test.collection) + ' · ' : ''}${test.items.filter((i) => i.chosen != null).length} / ${test.items.length} answered`,
    })
    : row({
      icon: icon.exam, title: 'Exam', action: 'start', attrs: `data-collection="${esc(main)}"${mainPool ? '' : ' disabled'}`,
      sub: `${Math.min(CONFIG.testSize, mainPool)} questions · pass with ≤ ${CONFIG.passMaxWrong} wrong`,
    });
  const mistakes = mistakeIds({ questions, progress, hidden: [...hiddenSet()], today, practice: false, limit: Infinity }).length;
  const mistakesRow = mistakes
    ? row({ icon: icon.mistakes, iconBg: 'var(--bad)', title: 'Review mistakes', sub: `${mistakes} from this week`, action: 'round-start', attrs: 'data-kind="mistakes"' })
    : '';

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
    ${roundCta({ round, main, counts })}
    ${group([examRow, mistakesRow], {
      foot: test ? '<button class="link-btn inline danger" data-action="abandon">Discard the exam in progress</button>' : '',
    })}
    ${outboxNote()}
    ${last && !test ? `<button class="link-btn review-last" data-action="go" data-to="results" data-dir="push">Review last exam (${last.correct}/${last.total})</button>` : ''}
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
  abandon: () => {
    if (confirm('Discard the exam in progress? Nothing from it will be counted.')) { remove(KEYS.currentTest); showToday(); }
  },
};
