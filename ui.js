// Shared UI helpers: HTML escaping, render into #app, toast, icons, top bar,
// large title, tab bar, grouped lists, sheet/overlay/banner layers, confetti,
// full-screen image viewer, and the outbox flush used by several screens.

import { setCurrent, current, rerender } from './router.js';
import * as gh from './github.js';

const app = document.getElementById('app');

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function render(html, name) {
  setCurrent(name);
  app.innerHTML = html;
  app.dataset.screen = name;
  window.scrollTo(0, 0);
  const auto = app.querySelector('[autofocus]');
  if (auto) auto.focus();
}

let toastTimer;
export function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

export const icon = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
  outbox: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z"/></svg>',
  upload: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 14v5h14v-5"/></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 14v5h14v-5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  today: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
  decks: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 3h8"/></svg>',
  progress: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19V11M12 19V5M19 19v-6"/></svg>',
  exam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  mistakes: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/></svg>',
};

export const topbar = (title, { backTo = 'today', right = '' } = {}) => `
  <header class="topbar">
    <button class="icon-btn" data-action="go" data-to="${backTo}" data-dir="pop" aria-label="Back">${icon.back}</button>
    <h1>${esc(title)}</h1>
    <div class="topbar-right">${right}</div>
  </header>`;

// iOS large title with an optional control row above it (e.g. a + button).
export const largeTitle = (text, right = '') => `
  <header class="large-title">
    <div class="navrow">${right}</div>
    <h1 class="big">${esc(text)}</h1>
  </header>`;

// Bottom tab bar. `to` is the screen each tab opens.
const TABS = [
  { id: 'today', label: 'Today', to: 'today' },
  { id: 'decks', label: 'Decks', to: 'decks' },
  { id: 'progress', label: 'Progress', to: 'progress' },
  { id: 'settings', label: 'Settings', to: 'settings' },
];
export const tabbar = (active) => `
  <nav class="tabbar" aria-label="Main">
    ${TABS.map((t) => `<button class="tab" data-action="go" data-to="${t.to}" data-dir="tab"${t.id === active ? ' aria-current="page"' : ''}>${icon[t.id]}<span>${t.label}</span></button>`).join('')}
  </nav>`;

// Grouped inset list. rows: array of row() strings. Optional section title above
// (with `aside` HTML at its right, e.g. a legend) and footnote below (foot is
// HTML; escape any user text in it).
export const group = (rows, { title = '', aside = '', foot = '' } = {}) => `
  <section class="group-wrap">
    ${title ? `<h2 class="group-title${aside ? ' has-aside' : ''}"><span>${esc(title)}</span>${aside}</h2>` : ''}
    <div class="group">${[].concat(rows).join('')}</div>
    ${foot ? `<p class="group-foot">${foot}</p>` : ''}
  </section>`;

// One row of a grouped list. With `action` it is a button (chevron unless
// `right` is given); with `label` a <label> (tapping the row toggles the
// control in `right`); otherwise a plain div. icon/right are HTML; title/sub are
// text. attrs: extra raw attributes (data-*, aria-*). tone: 'accent' | 'danger'.
export function row({ icon: ico = '', iconBg = 'var(--accent)', title = '', sub = '', right, action, attrs = '', tone = '', label = false }) {
  const cls = ['row', ico ? 'has-ico' : '', tone ? `tone-${tone}` : ''].filter(Boolean).join(' ');
  const inner = `
    ${ico ? `<span class="ico" style="background:${iconBg}" aria-hidden="true">${ico}</span>` : ''}
    <span class="row-text"><span class="row-title">${esc(title)}</span>${sub ? `<small class="row-sub">${esc(sub)}</small>` : ''}</span>
    ${right ?? (action && !tone ? '<span class="chev" aria-hidden="true">›</span>' : '')}`;
  return action
    ? `<button class="${cls}" data-action="${esc(action)}" ${attrs}>${inner}</button>`
    : label ? `<label class="${cls}" ${attrs}>${inner}</label>` : `<div class="${cls}" ${attrs}>${inner}</div>`;
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Mount a layer outside #app (re-renders don't touch it) and animate it in by
// adding .open after a style flush. Returns close(), which animates out and removes.
function layer(className, html, { label, backdropCloses = false } = {}) {
  const el = document.createElement('div');
  el.className = className;
  el.innerHTML = html;
  if (label) { el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', label); }
  document.body.append(el);
  void el.offsetHeight; // flush styles so adding .open transitions from the closed state
  el.classList.add('open');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    el.classList.remove('open');
    setTimeout(() => el.remove(), reducedMotion() ? 0 : 320);
  };
  if (backdropCloses) el.addEventListener('click', (e) => { if (e.target === el) close(); });
  return { el, close };
}

// Bottom sheet that slides up. Tapping the backdrop closes it unless modal.
// closeOnAction: any [data-action] tap inside closes it first (a picker); the
// action itself still runs through the document-level dispatcher afterwards.
export function sheet(html, { modal = false, closeOnAction = false, label = 'Sheet' } = {}) {
  const { el, close } = layer('sheet-layer', `<div class="sheet"><div class="grab" aria-hidden="true"></div>${html}</div>`, { label, backdropCloses: !modal });
  if (closeOnAction) el.addEventListener('click', (e) => { const a = e.target.closest('[data-action]'); if (a && !a.disabled) close(); });
  return close;
}

// Full-screen moment (level up, chest…) on a blurred backdrop. Closes on tap or after ms.
export function overlay(html, ms = 2400) {
  const { el, close } = layer('overlay', `<div class="overlay-card">${html}</div>`, { label: 'Notice' });
  el.addEventListener('click', close);
  if (ms) setTimeout(close, ms);
  return close;
}

// Drop-down banner from the top (achievement unlocked…). Hides itself.
export function banner(html, ms = 3200) {
  const { el, close } = layer('banner', html);
  el.setAttribute('role', 'status');
  el.addEventListener('click', close);
  setTimeout(close, ms);
  return close;
}

export function confetti(n) {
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

// Full-screen image viewer. Lives outside #app so re-renders don't touch it.
export function zoomImage(src) {
  if (!src) return;
  const layer = document.createElement('div');
  layer.className = 'zoom';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-label', 'Image, tap to close');
  layer.innerHTML = `<img src="${esc(src)}" alt="" crossorigin="anonymous">`;
  layer.addEventListener('click', () => layer.remove());
  document.body.append(layer);
}
export const closeZoom = () => { const z = document.querySelector('.zoom'); if (z) { z.remove(); return true; } return false; };

// Flush the outbox and toast the result (shared by the exam and add screens).
export async function sendQueued(okMsg, queuedMsg) {
  if (!gh.getToken() || !navigator.onLine) { toast(queuedMsg); return; }
  const r = await gh.flush();
  toast(r.remaining === 0 ? okMsg : r.error ? `${queuedMsg} · ${r.error}` : queuedMsg);
  if (current() === 'today' || current() === 'settings') rerender();
}
