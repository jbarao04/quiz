// Home screen: start/continue test, stats strip, links to other screens.

import { CONFIG } from '../config.js';
import { todayKey } from '../dates.js';
import { emptyStats, currentDayStreak, masteryOf } from '../stats.js';
import { load, remove, KEYS } from '../storage.js';
import * as gh from '../github.js';
import { collections, loadProblem, mainCollection, collectionTitle, visibleQuestions, getTest } from '../data.js';
import { esc, render, icon } from '../ui.js';

function outboxNote() {
  const n = gh.outbox().length;
  if (!n) return '';
  const err = load(KEYS.lastSendError, null);
  const why = !gh.getToken() ? ' · add a token in Settings' : err ? ' · ' + esc(err) : '';
  return `<button class="outbox-note" data-action="go" data-to="settings">⏳ ${n} request${n > 1 ? 's' : ''} waiting to send${why}</button>`;
}

export function showHome() {
  const t = getTest();
  const stats = { ...emptyStats(), ...load(KEYS.stats, {}) };
  const today = todayKey();
  const main = mainCollection();
  const pool = visibleQuestions(main);
  const m = masteryOf(pool, load(KEYS.progress, {}));
  const answered = t ? t.items.filter((i) => i.chosen != null).length : 0;
  const last = load(KEYS.lastResult, null);
  const others = collections.slice(1);
  const otherTest = t && t.collection !== main;

  render(`
    <header class="home-head">
      <h1 class="brand">Quiz</h1>
      <button class="icon-btn" data-action="go" data-to="settings" aria-label="Settings">${icon.gear}</button>
    </header>
    ${outboxNote()}
    ${loadProblem ? `<p class="notice">${esc(loadProblem)}</p>` : ''}
    <div class="home-main">
      ${t
        ? `<button class="btn primary huge" data-action="continue">Continue test<small>${otherTest ? esc(collectionTitle(t.collection)) + ' · ' : ''}${answered} / ${t.items.length} answered</small></button>
           <button class="link-btn" data-action="abandon">Discard and start a new test</button>`
        : `<button class="btn primary huge" data-action="start" data-collection="${esc(main)}" ${pool.length ? '' : 'disabled'}>Start test<small>${Math.min(CONFIG.testSize, pool.length)} questions</small></button>`}
      <button class="stats-strip" data-action="go" data-to="stats" aria-label="Open stats">
        <span><b>🔥 ${currentDayStreak(stats, today)}</b><i>day streak</i></span>
        <span><b>🏆 ${stats.bestScore ? `${stats.bestScore.correct}/${stats.bestScore.total}` : '–'}</b><i>best score</i></span>
        <span><b>⭐ ${m.mastered}</b><i>mastered</i></span>
      </button>
      ${others.length ? `<button class="btn secondary" data-action="go" data-to="more">More decks<small>${others.map((c) => esc(c.title)).join(' · ')}</small></button>` : ''}
      <button class="btn secondary" data-action="go" data-to="add">+ Add question</button>
      ${last && !t ? `<button class="link-btn" data-action="go" data-to="results">Review last test (${last.correct}/${last.total})</button>` : ''}
    </div>
    <footer class="foot">${pool.length} questions in the pool</footer>
  `, 'home');
}

export const actions = {
  abandon: () => {
    if (confirm('Discard the test in progress? Nothing from it will be counted.')) { remove(KEYS.currentTest); showHome(); }
  },
};
