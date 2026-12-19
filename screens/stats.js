// Stats screen: streaks, records and per-collection mastery.

import { CONFIG } from '../config.js';
import { todayKey } from '../dates.js';
import { emptyStats, currentDayStreak, masteryOf } from '../stats.js';
import { load, KEYS } from '../storage.js';
import { collections, visibleQuestions } from '../data.js';
import { esc, render, largeTitle, tabbar } from '../ui.js';

function masteryCard(m, title) {
  const maxBox = Math.max(1, ...m.boxes, m.fresh);
  return `
    <section class="card mastery">
      ${title ? `<h2 class="mastery-title">${esc(title)}</h2>` : ''}
      <div class="mastery-head"><b>${m.mastered}</b> of ${m.total} questions in box 5 <span class="pct">${m.pct}%</span></div>
      <div class="boxes">
        ${[['New', m.fresh], ...m.boxes.map((v, i) => [`Box ${i + 1}`, v])].map(([label, v], i) => `
          <div class="box-col ${i === 0 ? 'new' : ''}" title="${label}: ${v}">
            <span class="box-val">${v}</span>
            <div class="box-bar"><div style="height:${(v / maxBox) * 100}%"></div></div>
            <span class="box-label">${label}</span>
          </div>`).join('')}
      </div>
    </section>`;
}

export function showStats() {
  const s = { ...emptyStats(), ...load(KEYS.stats, {}) };
  const progress = load(KEYS.progress, {});
  const titled = collections.length > 1;
  const cell = (v, label) => `<div class="stat"><b>${v}</b><i>${label}</i></div>`;
  render(`
    ${largeTitle('Progress')}
    <section class="stat-grid">
      ${cell('🔥 ' + currentDayStreak(s, todayKey()), 'day streak')}
      ${cell(s.bestDayStreak, 'best day streak')}
      ${cell('✅ ' + s.passStreak, 'pass streak')}
      ${cell(s.bestPassStreak, 'best pass streak')}
      ${cell(s.bestScore ? `${s.bestScore.correct}/${s.bestScore.total}` : '–', 'best score')}
      ${cell(s.perfectTests, 'perfect tests')}
      ${cell(s.testsTaken, 'tests taken')}
      ${cell(s.testsPassed, 'tests passed')}
    </section>
    <h2 class="section-title">Mastery</h2>
    ${collections.map((c) => masteryCard(masteryOf(visibleQuestions(c.id), progress), titled ? c.title : '')).join('')}
    <p class="muted small">Box intervals: ${CONFIG.intervals.map((d, i) => `${i + 1}→${d}d`).join(' · ')}</p>
    ${tabbar('progress')}
  `, 'stats');
}

export const actions = {};
