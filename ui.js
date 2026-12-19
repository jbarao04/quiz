// Shared UI helpers: HTML escaping, render into #app, toast, icons, top bar,
// confetti, full-screen image viewer, and the outbox flush used by several screens.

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
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
};

export const topbar = (title, { backTo = 'home', right = '' } = {}) => `
  <header class="topbar">
    <button class="icon-btn" data-action="go" data-to="${backTo}" aria-label="Back">${icon.back}</button>
    <h1>${esc(title)}</h1>
    <div class="topbar-right">${right}</div>
  </header>`;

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
  if (current() === 'home' || current() === 'settings') rerender();
}
