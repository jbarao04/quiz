// "More decks": the non-main collections, each with its own test.

import { CONFIG } from '../config.js';
import { masteryOf } from '../stats.js';
import { load, KEYS } from '../storage.js';
import { collections, visibleQuestions, getTest } from '../data.js';
import { esc, render, largeTitle, tabbar } from '../ui.js';

export function showMore() {
  const t = getTest();
  const progress = load(KEYS.progress, {});
  render(`
    ${largeTitle('Decks')}
    <div class="deck-list">
      ${collections.slice(1).map((c) => {
        const pool = visibleQuestions(c.id);
        const m = masteryOf(pool, progress);
        const running = t && t.collection === c.id;
        return `
          <section class="card deck-card">
            <div class="deck-card-head">
              <h2>${esc(c.title)}</h2>
              <span class="muted small">${pool.length} questions · ⭐ ${m.mastered} mastered</span>
            </div>
            <div class="bar"><div style="width:${pool.length ? (m.mastered / pool.length) * 100 : 0}%"></div></div>
            ${running
              ? `<button class="btn primary" data-action="continue">Continue test<small>${t.items.filter((i) => i.chosen != null).length} / ${t.items.length} answered</small></button>`
              : `<button class="btn primary" data-action="start" data-collection="${esc(c.id)}" ${pool.length ? '' : 'disabled'}>Start test<small>${Math.min(CONFIG.testSize, pool.length)} questions</small></button>`}
          </section>`;
      }).join('')}
    </div>
    ${tabbar('decks')}
  `, 'more');
}

export const actions = {};
