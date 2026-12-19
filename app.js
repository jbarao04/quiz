// App controller: boot, screen registration, and event dispatch.
// Screens live in screens/*.js; clicks are handled by one delegated listener
// (on document, so sheets outside #app work too) that dispatches on
// data-action attributes to the screens' `actions` maps.

import * as gh from './github.js';
import { loadQuestions } from './data.js';
import { load, save, KEYS } from './storage.js';
import { todayKey } from './dates.js';
import { loadGame, checkAchievements } from './game.js';
import { register, go, current } from './router.js';
import { closeZoom } from './ui.js';
import { unlockAudio, audioRunning } from './sound.js';
import * as today from './screens/today.js';
import * as decks from './screens/decks.js';
import * as exam from './screens/exam.js';
import * as round from './screens/round.js';
import * as progress from './screens/progress.js';
import * as add from './screens/add.js';
import * as settings from './screens/settings.js';

const app = document.getElementById('app');

register('today', today.showToday);
register('decks', decks.showDecks);
register('collection', decks.showCollection);
register('test', exam.showTest);
register('round', round.showRound);
register('round-end', round.showRoundEnd, { leave: round.stopCelebrations });
register('results', exam.showResults, { leave: round.stopCelebrations });
register('progress', progress.showProgress);
register('add', add.showAdd);
register('settings', settings.showSettings);

// Per-screen key handlers (called after the global checks below).
const keyHandlers = { test: exam.keys, round: round.keys };

// ---------------------------------------------------------------- routing & events

const actions = {
  go: (el) => go(el.dataset.to, { dir: el.dataset.dir }),
  ...today.actions, ...decks.actions, ...exam.actions, ...round.actions, ...progress.actions, ...add.actions, ...settings.actions,
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  if (el.tagName === 'A') e.preventDefault();
  return actions[el.dataset.action]?.(el, e);
});

app.addEventListener('change', (e) => {
  if (e.target.id === 'import-file' && e.target.files[0]) settings.importProgress(e.target.files[0]).then(migrateGame);
  if (e.target.id === 'sound') settings.setSound(e.target.checked);
});

app.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.dataset.form === 'add') add.submitAdd();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && closeZoom()) return;
  if (current() === 'add' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) return add.submitAdd();
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  keyHandlers[current()]?.(e);
});

// Browsers only allow audio after a user gesture. iOS has accepted different
// events over the years, so try on each of these until the context runs.
const UNLOCK_EVENTS = ['pointerdown', 'touchend', 'click'];
function unlock() {
  unlockAudio().then(() => {
    if (audioRunning()) UNLOCK_EVENTS.forEach((t) => document.removeEventListener(t, unlock, true));
  });
}
UNLOCK_EVENTS.forEach((t) => document.addEventListener(t, unlock, true));

window.addEventListener('online', () => gh.flush().then(() => current() === 'today' && today.showToday()));

// ---------------------------------------------------------------- boot

// First run with the game layer: XP comes from past correct answers, and achievements
// already earned unlock silently (no banners).
export function migrateGame() {
  if (load(KEYS.game) !== undefined) return;
  const progress = load(KEYS.progress, {});
  const game = loadGame(undefined, progress);
  const stats = load(KEYS.stats, {});
  game.examsPassed = stats.testsPassed || 0;
  game.perfectExams = stats.perfectTests || 0;
  game.answersTotal = Object.values(progress).reduce((n, e) => n + (Number(e?.timesSeen) || 0), 0);
  save(KEYS.game, checkAchievements(game, round.achContext(game, progress), todayKey()).game);
}

async function boot() {
  await loadQuestions();
  migrateGame();
  today.showToday();
  if (gh.outbox().length) gh.flush().then((r) => { if (r.sent && current() === 'today') today.showToday(); });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // When a new version takes over, reload once so its code runs now instead of
    // on the next launch. Skipped mid-test, mid-round or while adding (the test is saved either way).
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !['test', 'add', 'round', 'round-end'].includes(current())) location.reload();
    });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

boot();
