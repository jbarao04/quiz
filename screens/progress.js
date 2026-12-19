// Progress: level card, 20-week XP heatmap, last 7 days, achievements, then the
// streak/exam records and per-collection mastery boxes as grouped sections.

import { CONFIG } from '../config.js';
import { todayKey, addDays } from '../dates.js';
import { emptyStats, currentDayStreak, masteryOf } from '../stats.js';
import { loadGame, levelFor, heatmap, ACHIEVEMENTS, achievementContext, achievementProgress, deckMastersOf } from '../game.js';
import { load, KEYS } from '../storage.js';
import { collections, visibleQuestions } from '../data.js';
import { esc, render, largeTitle, tabbar, group, row } from '../ui.js';

const WEEKS = 20;
const num = (n) => Number(n || 0).toLocaleString('en-US');
const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`;
const initial = (day) => 'SMTWTFS'[new Date(day + 'T00:00:00Z').getUTCDay()];
const sectionTitle = (text, aside = '') =>
  `<h2 class="group-title${aside ? ' has-aside' : ''}"><span>${esc(text)}</span>${aside}</h2>`;

function levelCard(game, { streak, mastered }) {
  const { level, into, need } = levelFor(game.xp);
  const pct = need ? Math.min(100, (100 * into) / need) : 0;
  const stat = (emoji, value, label) => `<div><b><span aria-hidden="true">${emoji}</span> ${num(value)}</b><span>${label}</span></div>`;
  return `
    <section class="lvl-card">
      <div class="lvl-top"><b>Level ${level}</b><span>${num(into)} / ${num(need)} XP</span></div>
      <div class="lvl-bar" role="progressbar" aria-label="XP to level ${level + 1}" aria-valuemin="0" aria-valuemax="${need}" aria-valuenow="${into}"><div style="width:${pct.toFixed(1)}%"></div></div>
      <p class="lvl-note">${num(need - into)} XP to level ${level + 1} · ${num(game.xp)} XP total</p>
      <div class="lvl-stats">
        ${stat('🔥', streak, 'day streak')}
        ${stat('❄️', game.freezes, plural(game.freezes, 'freeze'))}
        ${stat('⭐', mastered, 'mastered')}
      </div>
    </section>`;
}

// Columns are weeks (oldest → newest), rows Monday → Sunday.
function heatSection(game, today) {
  const cells = heatmap(game, today, WEEKS);
  const active = cells.filter((c) => !c.future && c.xp > 0).length;
  return `
    <section class="group-wrap">
      ${sectionTitle(`Last ${WEEKS} weeks`)}
      <div class="heat-card">
        <div class="heat" role="img" aria-label="XP per day over the last ${WEEKS} weeks, ${active} active ${plural(active, 'day')}">
          ${cells.map((c) => c.future
            ? '<i class="future"></i>'
            : `<i class="l${c.level}${c.day === today ? ' today' : ''}" title="${c.day} · ${num(c.xp)} XP"></i>`).join('')}
        </div>
        <div class="heat-legend" aria-hidden="true">Less <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i> More</div>
      </div>
      <p class="group-foot">${active} active ${plural(active, 'day')}</p>
    </section>`;
}

function weekSection(game, today) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const xps = days.map((d) => Math.max(0, game.days[d]?.xp ?? 0));
  const max = Math.max(1, ...xps);
  const total = xps.reduce((a, b) => a + b, 0);
  return `
    <section class="group-wrap">
      ${sectionTitle('Last 7 days', `<span class="aside">${num(total)} XP</span>`)}
      <div class="week-card">
        ${days.map((d, i) => `
          <div class="week-col${d === today ? ' today' : ''}" title="${d} · ${num(xps[i])} XP">
            <span class="week-val">${xps[i] ? num(xps[i]) : ''}</span>
            <div class="week-bar"><div style="height:${((100 * xps[i]) / max).toFixed(1)}%"></div></div>
            <span class="week-day">${initial(d)}</span>
          </div>`).join('')}
      </div>
    </section>`;
}

// Unlocked first (most recent first), then locked by how close they are.
function achievementSection(game, ctx) {
  const unlocked = ACHIEVEMENTS.filter((a) => game.achievements[a.id])
    .sort((a, b) => String(game.achievements[b.id]).localeCompare(String(game.achievements[a.id])));
  const locked = ACHIEVEMENTS.filter((a) => !game.achievements[a.id])
    .map((a) => { const [cur, target] = achievementProgress(a, ctx); return { a, cur, target }; })
    .sort((x, y) => y.cur / y.target - x.cur / x.target);
  const badge = (a, cls, inner, title, p = 100) => `
    <div class="badge ${cls}" title="${esc(title)}">
      <span class="badge-medal" style="--p:${p.toFixed(1)}"><span class="badge-em" aria-hidden="true">${a.emoji}</span></span>
      <span class="badge-title">${esc(a.title)}</span>${inner}
    </div>`;
  return `
    <section class="group-wrap">
      ${sectionTitle('Achievements', `<span class="aside">${unlocked.length} of ${ACHIEVEMENTS.length}</span>`)}
      <div class="badges">
        ${unlocked.map((a) => badge(a, 'unlocked', '', `Unlocked ${game.achievements[a.id]}`)).join('')}
        ${locked.map(({ a, cur, target }) => badge(a, 'locked', `<em>${num(target - cur)} left</em>`,
          `${num(cur)} / ${num(target)}`, (100 * cur) / target)).join('')}
      </div>
    </section>`;
}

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

export function showProgress() {
  const today = todayKey();
  const progress = load(KEYS.progress, {});
  const game = loadGame(load(KEYS.game), progress);
  const s = { ...emptyStats(), ...load(KEYS.stats, {}) };
  const visible = visibleQuestions();
  const mastered = masteryOf(visible, progress).mastered;
  const ctx = achievementContext(game, { bestDayStreak: s.bestDayStreak, mastered, deckMasters: deckMastersOf(visible, progress) });
  const streak = currentDayStreak(s, today, game.freezes);
  const titled = collections.length > 1;
  const stat = (title, value) => row({ title, right: `<span class="val">${value}</span>` });

  render(`
    ${largeTitle('Progress')}
    ${levelCard(game, { streak, mastered })}
    ${heatSection(game, today)}
    ${weekSection(game, today)}
    ${achievementSection(game, ctx)}
    ${group([
      stat('Day streak', num(streak)),
      stat('Best day streak', num(s.bestDayStreak)),
      stat('Pass streak', num(s.passStreak)),
      stat('Best pass streak', num(s.bestPassStreak)),
    ], { title: 'Streaks' })}
    ${group([
      stat('Best score', s.bestScore ? `${s.bestScore.correct}/${s.bestScore.total}` : '–'),
      stat('Perfect exams', num(s.perfectTests)),
      stat('Exams taken', num(s.testsTaken)),
      stat('Exams passed', num(s.testsPassed)),
    ], { title: 'Exams' })}
    <section class="group-wrap">
      ${sectionTitle('Mastery')}
      ${collections.map((c) => masteryCard(masteryOf(visibleQuestions(c.id), progress), titled ? c.title : '')).join('')}
      <p class="group-foot">Box intervals: ${CONFIG.intervals.map((d, i) => `${i + 1}→${d}d`).join(' · ')}</p>
    </section>
    ${tabbar('progress')}
  `, 'progress');
}

export const actions = {};
