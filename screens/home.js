// Home screen: start/continue test, stats strip, links to other screens.

import { CONFIG } from '../config.js';
import { todayKey } from '../dates.js';
import { emptyStats, currentDayStreak, masteryOf } from '../stats.js';
import { load, remove, KEYS } from '../storage.js';
import * as gh from '../github.js';
import { collections, loadProblem, mainCollection, collectionTitle, visibleQuestions, getTest } from '../data.js';
import { esc, render, icon, largeTitle, tabbar } from '../ui.js';
import { getRound } from './round.js';

function outboxNote() {
  const n = gh.outbox().length;
  if (!n) return '';
  const err = load(KEYS.lastSendError, null);
  const why = !gh.getToken() ? ' · add a token in Settings' : err ? ' · ' + esc(err) : '';
  return `<button class="outbox-note" data-action="go" data-to="settings" data-dir="tab">⏳ ${n} request${n > 1 ? 's' : ''} waiting to send${why}</button>`;
}

export function showHome() {
  const t = getTest();
  const r = getRound();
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
    ${largeTitle('Today', `<button class="plus-btn" data-action="go" data-to="add" data-dir="push" aria-label="Add question">${icon.plus}</button>`)}
    ${outboxNote()}
    ${loadProblem ? `<p class="notice">${esc(loadProblem)}</p>` : ''}
    <div class="home-main">
      ${r /* temporary entry until Today is rebuilt */
        ? `<button class="btn primary huge" data-action="go" data-to="round" data-dir="push">Continue round<small>${r.cleared} / ${r.total} cleared</small></button>`
        : `<button class="btn primary huge" data-action="round-start" data-kind="collection" data-id="${esc(main)}" ${pool.length ? '' : 'disabled'}>Start round<small>${Math.min(CONFIG.roundSize, pool.length)} questions</small></button>`}
      ${t
        ? `<button class="btn primary huge" data-action="continue">Continue test<small>${otherTest ? esc(collectionTitle(t.collection)) + ' · ' : ''}${answered} / ${t.items.length} answered</small></button>
           <button class="link-btn" data-action="abandon">Discard and start a new test</button>`
        : `<button class="btn primary huge" data-action="start" data-collection="${esc(main)}" ${pool.length ? '' : 'disabled'}>Start test<small>${Math.min(CONFIG.testSize, pool.length)} questions</small></button>`}
      <button class="stats-strip" data-action="go" data-to="stats" data-dir="tab" aria-label="Open stats">
        <span><b>🔥 ${currentDayStreak(stats, today)}</b><i>day streak</i></span>
        <span><b>🏆 ${stats.bestScore ? `${stats.bestScore.correct}/${stats.bestScore.total}` : '–'}</b><i>best score</i></span>
        <span><b>⭐ ${m.mastered}</b><i>mastered</i></span>
      </button>
      ${others.length ? `<button class="btn secondary" data-action="go" data-to="more" data-dir="tab">More decks<small>${others.map((c) => esc(c.title)).join(' · ')}</small></button>` : ''}
      ${last && !t ? `<button class="link-btn" data-action="go" data-to="results" data-dir="push">Review last test (${last.correct}/${last.total})</button>` : ''}
    </div>
    <footer class="foot">${pool.length} questions in the pool</footer>
    ${tabbar('today')}
  `, 'home');
}

export const actions = {
  abandon: () => {
    if (confirm('Discard the test in progress? Nothing from it will be counted.')) { remove(KEYS.currentTest); showHome(); }
  },
};
