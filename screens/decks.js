// Decks: Anki's deck list as iOS grouped lists. Main decks start a round of that
// deck; other collections open their collection page (mastery, Round, Exam and a
// read-only deck list: there a deck name such as a movement can give the answer away).

import { CONFIG } from '../config.js';
import { todayKey } from '../dates.js';
import { deckCounts } from '../scheduler.js';
import { masteryOf } from '../stats.js';
import { loadGame, newLeft } from '../game.js';
import { load, KEYS } from '../storage.js';
import { collections, mainCollection, collectionTitle, visibleQuestions, getTest } from '../data.js';
import { go } from '../router.js';
import { esc, render, icon, largeTitle, topbar, tabbar, group, row } from '../ui.js';
import { getRound, roundSizeFor } from './round.js';

// Icon tile per known collection; others get their initial.
const COLLECTION_ICONS = {
  paintings: { glyph: '🖼', bg: '#b4693a' },
  quotes: { glyph: '❝', bg: '#5c6b7a' },
};
const collectionIcon = (c) => COLLECTION_ICONS[c.id] || { glyph: esc(c.title.slice(0, 1).toUpperCase()), bg: 'var(--accent)' };

let openId = null; // collection shown on the collection page

// Column legend for a section title. `chev`: the rows end in a chevron, so leave room for one.
const legend = (chev) => `<span class="aside" aria-hidden="true"><span class="counts legend"><span class="c-new">NEW</span><span class="c-again">AGAIN</span><span class="c-due">DUE</span></span>${chev ? '<span class="chev">›</span>' : ''}</span>`;

// New / again / due numbers. New is capped at what today's new-question allowance lets in.
// `short`: new and due only (again folded into due), for the roomier collection rows.
const cell = (v, cls) => `<span class="${v ? cls : 'c-zero'}">${v}</span>`;
function countsHtml({ fresh, again, due }, allowance, { short = false } = {}) {
  const n = Math.min(fresh, allowance);
  return short
    ? `<span class="counts">${cell(n, 'c-new')}${cell(again + due, 'c-due')}</span>`
    : `<span class="counts">${cell(n, 'c-new')}${cell(again, 'c-again')}${cell(due, 'c-due')}</span>`;
}
const countsLabel = ({ fresh, again, due }, allowance) => `${Math.min(fresh, allowance)} new, ${again} again, ${due} due`;

const sum = (byDeck) => Object.values(byDeck).reduce((t, c) => ({ fresh: t.fresh + c.fresh, again: t.again + c.again, due: t.due + c.due }), { fresh: 0, again: 0, due: 0 });
const byName = (a, b) => a.localeCompare(b);
const deckName = (d) => d.replace(/-/g, ' ');

export function showDecks() {
  const today = todayKey();
  const progress = load(KEYS.progress, {});
  const game = loadGame(load(KEYS.game), progress);
  const main = mainCollection();
  const counts = deckCounts(visibleQuestions(main), progress, today);
  const allowance = newLeft(game, today, main);
  const decks = Object.keys(counts).sort(byName);

  const mainRows = decks.map((d) => row({
    title: d, action: 'round-start',
    attrs: `data-kind="deck" data-id="${esc(d)}" aria-label="${esc(d)}: ${countsLabel(counts[d], allowance)}"`,
    right: `${countsHtml(counts[d], allowance)}<span class="chev" aria-hidden="true">›</span>`,
  }));

  const others = collections.slice(1).map((c) => {
    const pool = visibleQuestions(c.id);
    const m = masteryOf(pool, progress);
    const total = sum(deckCounts(pool, progress, today));
    const allow = newLeft(game, today, c.id);
    const ico = collectionIcon(c);
    return row({
      icon: ico.glyph, iconBg: ico.bg, title: c.title, sub: `${pool.length} cards · ${m.pct}% mastered`,
      action: 'open-collection', attrs: `data-id="${esc(c.id)}" aria-label="${esc(c.title)}: ${pool.length} cards, ${m.pct}% mastered, ${Math.min(total.fresh, allow)} new, ${total.again + total.due} due"`,
      right: `${countsHtml(total, allow, { short: true })}<span class="chev" aria-hidden="true">›</span>`,
    });
  });

  render(`
    ${largeTitle('Decks', `<button class="plus-btn" data-action="go" data-to="add" data-dir="push" aria-label="Add question">${icon.plus}</button>`)}
    ${group(mainRows.length ? mainRows : [row({ title: 'No questions yet', sub: 'Add one with +' })], {
      title: collectionTitle(main), aside: legend(true),
      foot: 'Tap a deck for a round of just that deck.',
    })}
    ${others.length ? group(others, { title: 'More decks' }) : ''}
    ${tabbar('decks')}
  `, 'decks');
}

export function showCollection() {
  const c = collections.find((x) => x.id === openId);
  if (!c || c.id === mainCollection()) return go('decks');
  const today = todayKey();
  const progress = load(KEYS.progress, {});
  const game = loadGame(load(KEYS.game), progress);
  const pool = visibleQuestions(c.id);
  const m = masteryOf(pool, progress);
  const counts = deckCounts(pool, progress, today);
  const allowance = newLeft(game, today, c.id);
  const total = sum(counts);
  const test = getTest();
  const round = getRound({ quiet: true });
  const ownRound = round?.scope?.kind === 'collection' && round.scope.id === c.id;
  const ownTest = test?.collection === c.id;
  const ico = collectionIcon(c);

  const size = roundSizeFor({ kind: 'collection', id: c.id });
  const roundBtn = ownRound
    ? `<button class="btn primary" data-action="go" data-to="round" data-dir="push">Continue round<small>${round.cleared} / ${round.total} answered</small></button>`
    : `<button class="btn primary" data-action="round-start" data-kind="collection" data-id="${esc(c.id)}" ${pool.length ? '' : 'disabled'}>Round<small>${size ? `${size} questions · ${total.again + total.due} due` : 'Done for today'}</small></button>`;
  const examBtn = ownTest
    ? `<button class="btn ghost" data-action="continue">Continue exam<small>${test.items.filter((i) => i.chosen != null).length} / ${test.items.length} answered</small></button>`
    : `<button class="btn ghost" data-action="start" data-collection="${esc(c.id)}" ${pool.length ? '' : 'disabled'}>Exam<small>${Math.min(CONFIG.testSize, pool.length)} questions</small></button>`;

  const deckRows = Object.keys(counts).sort(byName).map((d) => row({
    title: deckName(d), right: countsHtml(counts[d], allowance),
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
    ${group(deckRows, { title: 'Decks', aside: legend(false) })}
    ${tabbar('decks')}
  `, 'collection');
}

export const actions = {
  'open-collection': (el) => {
    openId = el.dataset.id;
    go('collection', { dir: 'push' });
  },
};
