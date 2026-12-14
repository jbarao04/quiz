// Outbox of GitHub Issues (question requests and removal requests).
// Every note is queued in localStorage first, then sent; it is only removed from
// the queue after GitHub confirms the issue was created. Nothing is ever lost.

import { CONFIG } from './config.js';
import { load, save, remove, KEYS } from './storage.js';

const API = 'https://api.github.com';

export function getToken() {
  return (load(KEYS.token, '') || '').trim();
}

export function setToken(token) {
  if (token) save(KEYS.token, token.trim());
  else remove(KEYS.token);
}

export function outbox() {
  return load(KEYS.outbox, []);
}

export function enqueue({ title, body, labels }) {
  const list = outbox();
  list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title, body, labels, createdAt: new Date().toISOString() });
  save(KEYS.outbox, list);
}

async function api(path, token, init = {}) {
  return fetch(API + path, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
}

const repoPath = () => `/repos/${CONFIG.repo.owner}/${CONFIG.repo.name}`;

// Checks that the token can see the repo. Returns a short human message.
export async function checkToken(token) {
  try {
    const res = await api(repoPath(), token);
    if (res.ok) return { ok: true, message: `Token works for ${CONFIG.repo.owner}/${CONFIG.repo.name}.` };
    return { ok: false, message: describeError(res.status) };
  } catch {
    return { ok: false, message: 'Could not reach GitHub (offline?).' };
  }
}

function describeError(status) {
  if (status === 401) return 'GitHub rejected the token (401). It may be expired or mistyped.';
  if (status === 403) return 'The token lacks permission (403). It needs Issues: Read and write on this repo.';
  if (status === 404) return 'Repo not found (404). Check the token is scoped to this repo.';
  if (status === 410) return 'Issues are disabled on the repo (410).';
  if (status === 422) return 'GitHub refused the issue (422).';
  return `GitHub error ${status}.`;
}

let flushing = null;

// Sends queued issues in order. Safe to call often; concurrent calls share one run.
// Returns { sent, remaining, error }.
export function flush() {
  if (!flushing) flushing = doFlush().finally(() => (flushing = null));
  return flushing;
}

async function doFlush() {
  const token = getToken();
  let sent = 0;
  if (!token) return { sent, remaining: outbox().length, error: null };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { sent, remaining: outbox().length, error: null };

  while (outbox().length) {
    const item = outbox()[0];
    let res;
    try {
      res = await api(`${repoPath()}/issues`, token, {
        method: 'POST',
        body: JSON.stringify({ title: item.title, body: item.body, labels: item.labels }),
      });
    } catch {
      return { sent, remaining: outbox().length, error: null }; // network failure: retry later
    }
    if (!res.ok) {
      const error = describeError(res.status);
      save(KEYS.lastSendError, error);
      return { sent, remaining: outbox().length, error };
    }
    // Remove exactly the item we sent (the queue may have grown meanwhile).
    save(KEYS.outbox, outbox().filter((x) => x.id !== item.id));
    remove(KEYS.lastSendError);
    sent++;
  }
  return { sent, remaining: 0, error: null };
}

// ---- Issue builders ----

export function questionRequest(note, deck, today) {
  const firstLine = note.split('\n').find((l) => l.trim()) || 'Question request';
  const title = firstLine.trim().length > 70 ? firstLine.trim().slice(0, 67) + '…' : firstLine.trim();
  const body = `${note.trim()}\n\n---\nDeck: ${deck || '(none)'}\nDate: ${today}\n`;
  return { title, body, labels: [CONFIG.labels.request] };
}

export function removalRequest(question, today) {
  const options = question.options.map((o, i) => `${i === question.answer ? '- [x]' : '- [ ]'} ${o}`).join('\n');
  const body = `Please delete **${question.id}** from \`questions.json\`.\n\n> ${question.question.replace(/\n/g, '\n> ')}\n\n${options}\n\nDeck: ${question.deck}\nRequested: ${today}\n`;
  return { title: `Remove ${question.id}`, body, labels: [CONFIG.labels.remove] };
}
