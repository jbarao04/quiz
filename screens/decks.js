// Decks: every collection as an iOS grouped list. A collection opens its page
// (mastery, Round, Exam and its decks); a deck row starts a round of just that
// deck. All collections work the same way.

import { CONFIG } from '../config.js';
import { todayKey } from '../dates.js';
import { deckCounts } from '../scheduler.js';
import { masteryOf } from '../stats.js';
import { load, KEYS } from '../storage.js';
import { collections, visibleQuestions, getTest } from '../data.js';
import { go } from '../router.js';
import { esc, render, icon, largeTitle, topbar, tabbar, group, row } from '../ui.js';
import { getRound, roundSizeFor, scopeTitle } from './round.js';

// Icon tile per known collection; others get their initial.
const COLLECTION_ICONS = {
  llm: { glyph: '✦', bg: '#3d4fd1' },
  unsorted: { glyph: '∑', bg: '#7a8290' },
  paintings: { glyph: '🖼', bg: '#b4693a' },
  quotes: { glyph: '❝', bg: '#5c6b7a' },
  geography: { glyph: '🌍', bg: '#2f8f6b' },
  history: { glyph: '🏛', bg: '#8a5a44' },
  numbers: { glyph: '#', bg: '#2b7a9b' },
};
export const collectionIcon = (c) => COLLECTION_ICONS[c.id] || { glyph: esc(c.title.slice(0, 1).toUpperCase()), bg: 'var(--accent)' };

let openId = null; // collection shown on the collection page

// Column legend for a section title. `chev`: the rows end in a chevron, so leave room for one.
const legend = (chev) => `<span class="aside" aria-hidden="true"><span class="counts legend"><span class="c-new">NEW</span><span class="c-again">AGAIN</span><span class="c-due">DUE</span></span>${chev ? '<span class="chev">›</span>' : ''}</span>`;

// New / again / due numbers. `short`: new and due only (again folded into due),
// for the roomier collection rows.
const cell = (v, cls) => `<span class="${v ? cls : 'c-zero'}">${v}</span>`;
function countsHtml({ fresh, again, due }, { short = false } = {}) {
  return short
    ? `<span class="counts">${cell(fresh, 'c-new')}${cell(again + due, 'c-due')}</span>`
    : `<span class="counts">${cell(fresh, 'c-new')}${cell(again, 'c-again')}${cell(due, 'c-due')}</span>`;
}
const countsLabel = ({ fresh, again, due }) => `${fresh} new, ${again} again, ${due} due`;

const sum = (byDeck) => Object.values(byDeck).reduce((t, c) => ({ fresh: t.fresh + c.fresh, again: t.again + c.again, due: t.due + c.due }), { fresh: 0, again: 0, due: 0 });
const byName = (a, b) => a.localeCompare(b);
const deckName = (d) => d.replace(/-/g, ' ');

export function showDecks() {
  const today = todayKey();
  const progress = load(KEYS.progress, {});

  const rows = collections.map((c) => {
    const pool = visibleQuestions(c.id);
    const m = masteryOf(pool, progress);
    const total = sum(deckCounts(pool, progress, today));
    const ico = collectionIcon(c);
    return row({
      icon: ico.glyph, iconBg: ico.bg, title: c.title, sub: `${pool.length} cards · ${m.pct}% mastered`,
      action: 'open-collection', attrs: `data-id="${esc(c.id)}" aria-label="${esc(c.title)}: ${pool.length} cards, ${m.pct}% mastered, ${total.fresh} new, ${total.again + total.due} due"`,
      right: `${countsHtml(total, { short: true })}<span class="chev" aria-hidden="true">›</span>`,
    });
  });

  render(`
    ${largeTitle('Decks', `<button class="plus-btn" data-action="go" data-to="add" data-dir="push" aria-label="Add question">${icon.plus}</button>`)}
    ${group(rows.length ? rows : [row({ title: 'No questions yet', sub: 'Add one with +' })])}
    ${tabbar('decks')}
  `, 'decks');
}

export function showCollection() {
  const c = collections.find((x) => x.id === openId);
  if (!c) return go('decks');
  const today = todayKey();
  const progress = load(KEYS.progress, {});
  const pool = visibleQuestions(c.id);
  const m = masteryOf(pool, progress);
  const counts = deckCounts(pool, progress, today);
  const total = sum(counts);
  const test = getTest();
  const round = getRound({ quiet: true });
  const ownRound = (round?.scope?.kind === 'collection' && round.scope.id === c.id) || (round?.scope?.kind === 'deck' && round.scope.collection === c.id);
  const ownTest = test?.collection === c.id;
  const ico = collectionIcon(c);

  const size = roundSizeFor({ kind: 'collection', id: c.id });
  const roundBtn = ownRound
    ? `<button class="btn primary" data-action="go" data-to="round" data-dir="push">Continue round<small>${round.scope.kind === 'deck' ? `${esc(scopeTitle(round.scope))} · ` : ''}${round.cleared} / ${round.total} answered</small></button>`
    : `<button class="btn primary" data-action="round-start" data-kind="collection" data-id="${esc(c.id)}" ${pool.length ? '' : 'disabled'}>Round<small>${size ? `${size} questions · ${total.again + total.due} due` : 'Done for today'}</small></button>`;
  const examBtn = ownTest
    ? `<button class="btn ghost" data-action="continue">Continue exam<small>${test.items.filter((i) => i.chosen != null).length} / ${test.items.length} answered</small></button>`
    : `<button class="btn ghost" data-action="start" data-collection="${esc(c.id)}" ${pool.length ? '' : 'disabled'}>Exam<small>${Math.min(CONFIG.testSize, pool.length)} questions</small></button>`;

  const deckRows = Object.keys(counts).sort(byName).map((d) => row({
    title: deckName(d), action: 'round-start',
    attrs: `data-kind="deck" data-id="${esc(d)}" data-collection="${esc(c.id)}" aria-label="${esc(deckName(d))}: ${countsLabel(counts[d])}"`,
    right: `${countsHtml(counts[d])}<span class="chev" aria-hidden="true">›</span>`,
  }));

  render(`
    ${topbar(c.title, { backTo: 'decks' })}
    <section class="coll-hero">
      <div class="coll-top">
        <span class="ico big-ico" style="background:${ico.bg}" aria-hidden="true">${ico.glyph}</span>
        <div class="coll-meta">
          <b>${pool.length} cards</b>
          <span>${m.mastered} mastered · ${m.pct}%</span>
        </div>
      </div>
      <div class="bar" role="progressbar" aria-label="Mastered" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${m.pct}"><div style="width:${m.pct}%"></div></div>
    </section>
    <div class="coll-actions">${roundBtn}${examBtn}</div>
    ${group(deckRows, { title: 'Decks', aside: legend(true), foot: 'Tap a deck for a round of just that deck.' })}
    ${tabbar('decks')}
  `, 'collection');
}

export const actions = {
  'open-collection': (el) => {
    openId = el.dataset.id;
    go('collection', { dir: 'push' });
  },
};
