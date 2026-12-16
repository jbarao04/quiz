// App controller: loads questions, renders screens, handles the test flow.
// Screens: home, more (other collections), test, results, stats, add, settings. All rendering is plain
// template strings into <main id="app">; clicks are handled by one delegated
// listener that dispatches on data-action attributes.

import { CONFIG } from './config.js';
import { todayKey } from './dates.js';
import { applyAnswer, buildTest, shuffle, maxWrongFor } from './scheduler.js';
import { emptyStats, applyTestResult, currentDayStreak, masteryOf } from './stats.js';
import { load, save, remove, KEYS, exportData, importData } from './storage.js';
import * as gh from './github.js';
import { renderRich } from './render.js';

const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let questions = []; // visible + hidden; filter with visibleQuestions()
let byId = new Map();
// Collections are separate question sets with their own tests ("Main", "Paintings", …).
// The first one is the main collection, shown on the home screen; questions
// without a "collection" field belong to it. The others live behind "More".
let collections = [{ id: 'main', title: 'Main' }];
let loadProblem = null;
let screen = 'home';

// ---------------------------------------------------------------- data

async function loadQuestions() {
  try {
    const res = await fetch('questions.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    questions = Array.isArray(data.questions) ? data.questions : [];
    byId = new Map(questions.map((q) => [q.id, q]));
    if (Array.isArray(data.collections) && data.collections.length) collections = data.collections;
    const fromCache = res.headers.get('X-Quiz-Source') === 'cache';
    if (!fromCache && questions.length) cleanUpRemovedIds(data.lastId);
  } catch (e) {
    loadProblem = 'Could not load questions. Connect to the internet once so they can be cached.';
  }
}

// Drop hidden ids and progress for questions that were deleted from questions.json.
// Only ids numbered at or below the file's lastId are touched, so a stale
// copy of the file can never wipe progress for newer questions.
function cleanUpRemovedIds(lastId) {
  const num = (id) => parseInt(String(id).replace(/\D/g, ''), 10) || 0;
  const maxNum = Math.max(num(lastId), ...questions.map((q) => num(q.id)));
  const gone = (id) => !byId.has(id) && num(id) <= maxNum;

  const hidden = load(KEYS.hidden, []);
  const keptHidden = hidden.filter((id) => !gone(id));
  if (keptHidden.length !== hidden.length) save(KEYS.hidden, keptHidden);

  const progress = load(KEYS.progress, {});
  let changed = false;
  for (const id of Object.keys(progress)) if (gone(id)) { delete progress[id]; changed = true; }
  if (changed) save(KEYS.progress, progress);
}

const hiddenSet = () => new Set(load(KEYS.hidden, []));
const mainCollection = () => collections[0].id;
const collectionOf = (q) => q.collection || mainCollection();
const collectionTitle = (id) => collections.find((c) => c.id === id)?.title || id;
const visibleQuestions = (collection) => {
  const h = hiddenSet();
  return questions.filter((q) => !h.has(q.id) && (!collection || collectionOf(q) === collection));
};

// Current test: { v, collection, startedAt, index, items: [{ id, order: [optionIdx...], chosen: optionIdx|null }] }
// Tests saved before collections existed have no `collection`: they are main-collection tests.
// Bump TEST_FORMAT when test composition changes: saved tests from an older
// version are discarded if nothing in them has been answered yet.
const TEST_FORMAT = 2;
function getTest() {
  const t = load(KEYS.currentTest, null);
  if (!t || !Array.isArray(t.items)) return null;
  if ((t.v || 1) < TEST_FORMAT && t.items.every((it) => it.chosen == null)) {
    remove(KEYS.currentTest);
    return null;
  }
  // Questions deleted since the test started are dropped.
  t.items = t.items.filter((it) => byId.has(it.id));
  if (!t.items.length) return null;
  t.index = Math.min(Math.max(t.index || 0, 0), t.items.length - 1);
  t.collection ||= mainCollection();
  return t;
}
const saveTest = (t) => save(KEYS.currentTest, t);

// ---------------------------------------------------------------- shell helpers

function render(html, name) {
  screen = name;
  app.innerHTML = html;
  app.dataset.screen = name;
  window.scrollTo(0, 0);
  const auto = app.querySelector('[autofocus]');
  if (auto) auto.focus();
}

let toastTimer;
function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

const icon = {
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
};

const topbar = (title, { backTo = 'home', right = '' } = {}) => `
  <header class="topbar">
    <button class="icon-btn" data-action="go" data-to="${backTo}" aria-label="Back">${icon.back}</button>
    <h1>${esc(title)}</h1>
    <div class="topbar-right">${right}</div>
  </header>`;

function outboxNote() {
  const n = gh.outbox().length;
  if (!n) return '';
  const err = load(KEYS.lastSendError, null);
  const why = !gh.getToken() ? ' · add a token in Settings' : err ? ' · ' + esc(err) : '';
  return `<button class="outbox-note" data-action="go" data-to="settings">⏳ ${n} request${n > 1 ? 's' : ''} waiting to send${why}</button>`;
}

// ---------------------------------------------------------------- home

function showHome() {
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

// ---------------------------------------------------------------- more decks

function showMore() {
  const t = getTest();
  const progress = load(KEYS.progress, {});
  render(`
    ${topbar('More decks')}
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
  `, 'more');
}

// ---------------------------------------------------------------- test

function startTest(collection = mainCollection()) {
  const running = getTest();
  if (running && running.collection !== collection) {
    if (!confirm(`A ${collectionTitle(running.collection)} test is in progress. Discard it and start a ${collectionTitle(collection)} test?`)) return;
  }
  const pool = questions.filter((q) => collectionOf(q) === collection);
  const ids = buildTest({ questions: pool, progress: load(KEYS.progress, {}), hidden: [...hiddenSet()], today: todayKey() });
  if (!ids.length) return toast('No questions available.');
  const t = {
    v: TEST_FORMAT,
    collection,
    startedAt: new Date().toISOString(),
    index: 0,
    items: ids.map((id) => ({ id, order: shuffle(byId.get(id).options.map((_, i) => i)), chosen: null })),
  };
  saveTest(t);
  prefetchImages(ids.map((id) => byId.get(id).image));
  showTest();
}

// Load a test's images up front, so the service worker caches them and the
// test still works if the connection drops halfway.
function prefetchImages(urls) {
  for (const url of new Set(urls.filter(Boolean))) fetch(url, { mode: 'cors' }).catch(() => {});
}

// Painting (or any) image for a question. Tap to view it full screen.
const questionImage = (src) => src
  ? `<button class="q-image" data-action="zoom" aria-label="Show image full screen"><img src="${esc(src)}" alt="" crossorigin="anonymous" decoding="async"></button>`
  : '';

function showTest() {
  const t = getTest();
  if (!t) return showHome();
  const it = t.items[t.index];
  const q = byId.get(it.id);
  const n = t.items.length;
  const isLast = t.index === n - 1;
  const answered = t.items.filter((i) => i.chosen != null).length;

  render(`
    <header class="topbar test-bar">
      <button class="icon-btn" data-action="go" data-to="home" aria-label="Leave test (it is saved)">${icon.close}</button>
      <div class="progress" aria-label="Question ${t.index + 1} of ${n}">
        <span class="progress-text">${t.index + 1} / ${n}</span>
        <div class="bar"><div style="width:${(answered / n) * 100}%"></div></div>
      </div>
      <div class="topbar-right"></div>
    </header>
    <article class="card">
      ${collectionOf(q) === mainCollection() ? `<div class="deck">${esc(q.deck)}</div>` : '' /* in other collections the deck (e.g. a movement) can give the answer away */}
      ${questionImage(q.image)}
      <div class="question rich">${renderRich(q.question)}</div>
    </article>
    <div class="options" role="list">
      ${it.order.map((oi, pos) => `
        <button class="option ${it.chosen === oi ? 'selected' : ''}" role="listitem" data-action="choose" data-opt="${oi}" aria-pressed="${it.chosen === oi}">
          <span class="key">${pos + 1}</span><span class="rich">${renderRich(q.options[oi])}</span>
        </button>`).join('')}
    </div>
    <nav class="test-nav">
      <button class="btn ghost" data-action="prev" ${t.index === 0 ? 'disabled' : ''}>‹ Back</button>
      ${isLast
        ? `<button class="btn primary" data-action="submit">Submit</button>`
        : `<button class="btn ${it.chosen != null ? 'primary' : 'ghost'}" data-action="next">Next ›</button>`}
    </nav>
    <p class="hint desktop-only">Keys: 1–${q.options.length} answer · Enter next · ← →</p>
  `, 'test');
}

let advanceTimer;
function choose(opt) {
  const t = getTest();
  if (!t) return;
  clearTimeout(advanceTimer);
  t.items[t.index].chosen = opt;
  saveTest(t);
  showTest();
  if (t.index < t.items.length - 1) advanceTimer = setTimeout(() => move(1), 280);
}

function move(delta) {
  clearTimeout(advanceTimer);
  const t = getTest();
  if (!t) return;
  const i = t.index + delta;
  if (i < 0 || i >= t.items.length) return;
  t.index = i;
  saveTest(t);
  showTest();
}

function submitTest() {
  const t = getTest();
  if (!t) return;
  const unanswered = t.items.filter((i) => i.chosen == null).length;
  if (unanswered && !confirm(`${unanswered} question${unanswered > 1 ? 's are' : ' is'} unanswered and will count as wrong. Submit anyway?`)) return;

  const today = todayKey();
  const progress = load(KEYS.progress, {});
  const items = t.items.map((it) => {
    const q = byId.get(it.id);
    const correct = it.chosen === q.answer;
    progress[q.id] = applyAnswer(progress[q.id], correct, today);
    // Snapshot the question so the review still works if it is later deleted.
    return { id: q.id, deck: q.deck, question: q.question, image: q.image, options: q.options, answer: q.answer, explanation: q.explanation, chosen: it.chosen, correct };
  });
  const total = items.length;
  const correct = items.filter((i) => i.correct).length;
  const maxWrong = maxWrongFor(total);
  const passed = total - correct <= maxWrong;
  const { stats, records } = applyTestResult(load(KEYS.stats, emptyStats()), { correct, total, passed, today });

  save(KEYS.progress, progress);
  save(KEYS.stats, stats);
  save(KEYS.lastResult, { date: today, collection: t.collection, correct, total, passed, maxWrong, records, items, fresh: true });
  remove(KEYS.currentTest);
  showResults();
}

// ---------------------------------------------------------------- results

function reviewItem(it, hidden, open) {
  const your = it.chosen == null ? '<em>No answer</em>' : renderRich(it.options[it.chosen]);
  const body = `
    ${open ? '' : questionImage(it.image)}
    <div class="answers">
      ${it.correct ? '' : `<div class="ans wrong"><span>Your answer</span><div class="rich">${your}</div></div>`}
      <div class="ans right"><span>Correct answer</span><div class="rich">${renderRich(it.options[it.answer])}</div></div>
    </div>
    <div class="explanation rich">${renderRich(it.explanation)}</div>
    <div class="review-actions">
      ${hidden.has(it.id)
        ? `<span class="muted">Removed · hidden on this device</span>`
        : `<button class="btn small danger-ghost" data-action="remove-q" data-id="${esc(it.id)}">Remove question</button>`}
      <span class="muted id">${esc(it.id)}</span>
    </div>`;
  if (open) {
    return `<article class="review wrong-item"><div class="deck">${esc(it.deck.replace(/-/g, ' '))}</div>${questionImage(it.image)}<div class="question rich">${renderRich(it.question)}</div>${body}</article>`;
  }
  return `<details class="review"><summary><span class="tick">✓</span><span class="rich">${renderRich(it.question)}${it.image ? ' 🖼' : ''}</span></summary>${body}</details>`;
}

function showResults() {
  const r = load(KEYS.lastResult, null);
  if (!r) return showHome();
  const hidden = hiddenSet();
  const wrong = r.items.filter((i) => !i.correct);
  const right = r.items.filter((i) => i.correct);
  const celebrate = r.fresh && (r.records.length || r.passed);

  render(`
    ${topbar(r.collection && r.collection !== mainCollection() ? `Results · ${collectionTitle(r.collection)}` : 'Results')}
    <section class="score ${r.passed ? 'pass' : 'fail'}">
      <div class="score-num">${r.correct}<span>/ ${r.total}</span></div>
      <div class="verdict">${r.passed ? 'Passed' : 'Failed'}</div>
      <div class="muted">${r.total - r.correct} wrong · pass allows up to ${r.maxWrong}</div>
    </section>
    ${r.records.length ? `<section class="records">${r.records.map((x) => `<div class="record">${esc(x.label)}</div>`).join('')}</section>` : ''}
    <div class="results-actions">
      <button class="btn primary" data-action="start" data-collection="${esc(r.collection || mainCollection())}">New test</button>
    </div>
    ${wrong.length ? `<h2 class="section-title">Wrong (${wrong.length})</h2>${wrong.map((i) => reviewItem(i, hidden, true)).join('')}` : ''}
    ${right.length ? `<h2 class="section-title">Correct (${right.length})</h2>${right.map((i) => reviewItem(i, hidden, false)).join('')}` : ''}
    <div class="results-actions"><button class="btn primary" data-action="start" data-collection="${esc(r.collection || mainCollection())}">New test</button></div>
  `, 'results');

  if (celebrate) confetti(r.records.length ? 40 : 18);
  if (r.fresh) save(KEYS.lastResult, { ...r, fresh: false });
}

function confetti(n) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  const glyphs = ['🎉', '✨', '⭐', '🔥', '🏆'];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span');
    s.textContent = glyphs[i % glyphs.length];
    s.style.left = Math.random() * 100 + 'vw';
    s.style.animationDelay = Math.random() * 0.6 + 's';
    s.style.fontSize = 14 + Math.random() * 18 + 'px';
    layer.append(s);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 3200);
}

function removeQuestion(id) {
  const r = load(KEYS.lastResult, null);
  const q = byId.get(id) || r?.items.find((i) => i.id === id);
  if (!q) return;
  if (!confirm(`Remove ${id}?\n\nIt is hidden on this device right away, and a removal request is sent to GitHub.`)) return;
  const hidden = load(KEYS.hidden, []);
  if (!hidden.includes(id)) hidden.push(id);
  save(KEYS.hidden, hidden);
  gh.enqueue(gh.removalRequest(q, todayKey()));
  showResults();
  sendQueued('Removal request sent ✓', 'Removal request queued');
}

// ---------------------------------------------------------------- stats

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

function showStats() {
  const s = { ...emptyStats(), ...load(KEYS.stats, {}) };
  const progress = load(KEYS.progress, {});
  const titled = collections.length > 1;
  const cell = (v, label) => `<div class="stat"><b>${v}</b><i>${label}</i></div>`;
  render(`
    ${topbar('Stats')}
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
  `, 'stats');
}

// ---------------------------------------------------------------- add question

function showAdd() {
  const decks = [...new Set(questions.map((q) => q.deck))].sort();
  render(`
    ${topbar('Add question')}
    <form class="add-form" data-form="add">
      <label class="label" for="note">What do you want to remember?</label>
      <textarea id="note" rows="6" autofocus placeholder="e.g. the GELU formula&#10;or: insight: when loss plateaus early, check LR warmup first"></textarea>
      <label class="label" for="deck">Deck <span class="muted">(optional)</span></label>
      <input id="deck" list="decks" autocomplete="off" autocapitalize="none" value="${esc(load(KEYS.lastDeck, ''))}" placeholder="ml, facts, work…">
      <datalist id="decks">${decks.map((d) => `<option value="${esc(d)}">`).join('')}</datalist>
      ${gh.getToken() ? '' : `<p class="notice info small">No GitHub token on this device yet: your note is saved here and sent once you add one in <a href="#" data-action="go" data-to="settings">Settings</a>.</p>`}
      <button class="btn primary" type="submit">Send</button>
    </form>
  `, 'add');
}

function submitAdd() {
  const note = document.getElementById('note').value.trim();
  const deck = document.getElementById('deck').value.trim();
  if (!note) return toast('Write a note first.');
  save(KEYS.lastDeck, deck);
  gh.enqueue(gh.questionRequest(note, deck, todayKey()));
  showHome();
  sendQueued('Sent ✓', 'Saved · will send when possible');
}

async function sendQueued(okMsg, queuedMsg) {
  if (!gh.getToken() || !navigator.onLine) { toast(queuedMsg); return; }
  const r = await gh.flush();
  toast(r.remaining === 0 ? okMsg : r.error ? `${queuedMsg} · ${r.error}` : queuedMsg);
  if (screen === 'home' || screen === 'settings') rerender();
}

// ---------------------------------------------------------------- settings

function showSettings() {
  const n = gh.outbox().length;
  const err = load(KEYS.lastSendError, null);
  render(`
    ${topbar('Settings')}
    <section class="card form">
      <h2>GitHub token</h2>
      <p class="muted small">A fine-grained token for <b>${esc(CONFIG.repo.owner)}/${esc(CONFIG.repo.name)}</b> with <b>Issues: Read and write</b>. Stored only on this device. See the README for setup steps.</p>
      <input id="token" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="github_pat_…" value="${esc(gh.getToken())}">
      <div class="row">
        <button class="btn primary small" data-action="save-token">Save</button>
        <button class="btn ghost small" data-action="check-token">Test token</button>
        ${gh.getToken() ? '<button class="btn ghost small" data-action="clear-token">Remove</button>' : ''}
      </div>
    </section>
    <section class="card form">
      <h2>Outbox</h2>
      <p class="small">${n ? `${n} request${n > 1 ? 's' : ''} waiting to send.` : 'Nothing waiting. All notes were sent.'}</p>
      ${err && n ? `<p class="notice small">${esc(err)}</p>` : ''}
      ${n ? `<ul class="outbox-list">${gh.outbox().map((x) => `<li>${esc(x.title)}</li>`).join('')}</ul><button class="btn ghost small" data-action="flush">Send now</button>` : ''}
    </section>
    <section class="card form">
      <h2>Backup</h2>
      <p class="muted small">Progress lives only on this device. Export a file to keep a backup or move it to another device.</p>
      <div class="row">
        <button class="btn ghost small" data-action="export">Export progress</button>
        <button class="btn ghost small" data-action="import">Import progress</button>
        <input id="import-file" type="file" accept="application/json,.json" hidden>
      </div>
    </section>
    <p class="foot">${questions.length} questions · ${hiddenSet().size} hidden on this device</p>
  `, 'settings');
}

async function exportProgress() {
  const json = JSON.stringify(exportData(), null, 2);
  const name = `quiz-progress-${todayKey()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

async function importProgress(file) {
  try {
    const obj = JSON.parse(await file.text());
    if (!confirm('Replace this device’s progress, stats and hidden questions with the backup?')) return;
    importData(obj);
    toast('Progress imported ✓');
    showSettings();
  } catch (e) {
    toast(e.message || 'Import failed.');
  }
}

// Full-screen image viewer. Lives outside #app so re-renders don't touch it.
function zoomImage(src) {
  if (!src) return;
  const layer = document.createElement('div');
  layer.className = 'zoom';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-label', 'Image, tap to close');
  layer.innerHTML = `<img src="${esc(src)}" alt="" crossorigin="anonymous">`;
  layer.addEventListener('click', () => layer.remove());
  document.body.append(layer);
}
const closeZoom = () => { const z = document.querySelector('.zoom'); if (z) { z.remove(); return true; } return false; };

// ---------------------------------------------------------------- routing & events

const screens = { home: showHome, more: showMore, test: showTest, results: showResults, stats: showStats, add: showAdd, settings: showSettings };
const rerender = () => (screens[screen] || showHome)();

app.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const a = el.dataset.action;
  if (el.tagName === 'A') e.preventDefault();
  switch (a) {
    case 'go': return (screens[el.dataset.to] || showHome)();
    case 'start': return startTest(el.dataset.collection);
    case 'zoom': return zoomImage(el.querySelector('img')?.src);
    case 'continue': return showTest();
    case 'abandon':
      if (confirm('Discard the test in progress? Nothing from it will be counted.')) { remove(KEYS.currentTest); showHome(); }
      return;
    case 'choose': return choose(Number(el.dataset.opt));
    case 'prev': return move(-1);
    case 'next': return move(1);
    case 'submit': return submitTest();
    case 'remove-q': return removeQuestion(el.dataset.id);
    case 'save-token': {
      gh.setToken(document.getElementById('token').value);
      remove(KEYS.lastSendError);
      toast(gh.getToken() ? 'Token saved' : 'Token removed');
      if (gh.getToken() && gh.outbox().length) await gh.flush();
      return showSettings();
    }
    case 'clear-token': gh.setToken(''); toast('Token removed'); return showSettings();
    case 'check-token': {
      const tok = document.getElementById('token').value.trim();
      if (!tok) return toast('Paste a token first.');
      toast('Checking…');
      const r = await gh.checkToken(tok);
      return toast(r.message);
    }
    case 'flush': {
      const r = await gh.flush();
      toast(r.error || (r.remaining ? 'Still offline or no token.' : `Sent ${r.sent} ✓`));
      return showSettings();
    }
    case 'export': return exportProgress();
    case 'import': return document.getElementById('import-file').click();
  }
});

app.addEventListener('change', (e) => {
  if (e.target.id === 'import-file' && e.target.files[0]) importProgress(e.target.files[0]);
});

app.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.dataset.form === 'add') submitAdd();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && closeZoom()) return;
  if (screen === 'add' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) return submitAdd();
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (screen !== 'test') return;
  const t = getTest();
  if (!t) return;
  const it = t.items[t.index];
  if (/^[1-9]$/.test(e.key)) {
    const pos = Number(e.key) - 1;
    if (pos < it.order.length) { e.preventDefault(); choose(it.order[pos]); }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (t.index === t.items.length - 1) submitTest(); else move(1);
  } else if (e.key === 'ArrowRight') move(1);
  else if (e.key === 'ArrowLeft') move(-1);
});

window.addEventListener('online', () => gh.flush().then(() => screen === 'home' && showHome()));

// ---------------------------------------------------------------- boot

async function boot() {
  await loadQuestions();
  showHome();
  if (gh.outbox().length) gh.flush().then((r) => { if (r.sent && screen === 'home') showHome(); });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // When a new version takes over, reload once so its code runs now instead of
    // on the next launch. Skipped mid-test (the test is saved either way).
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && screen !== 'test' && screen !== 'add') location.reload();
    });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

boot();
