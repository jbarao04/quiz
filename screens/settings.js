// Settings screen: GitHub token, outbox, backup export/import.

import { CONFIG } from '../config.js';
import { todayKey } from '../dates.js';
import { load, remove, KEYS, exportData, importData } from '../storage.js';
import * as gh from '../github.js';
import { questions, hiddenSet } from '../data.js';
import { esc, render, topbar, toast } from '../ui.js';

export function showSettings() {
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

export async function importProgress(file) {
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

export const actions = {
  'save-token': async () => {
    gh.setToken(document.getElementById('token').value);
    remove(KEYS.lastSendError);
    toast(gh.getToken() ? 'Token saved' : 'Token removed');
    if (gh.getToken() && gh.outbox().length) await gh.flush();
    return showSettings();
  },
  'clear-token': () => { gh.setToken(''); toast('Token removed'); return showSettings(); },
  'check-token': async () => {
    const tok = document.getElementById('token').value.trim();
    if (!tok) return toast('Paste a token first.');
    toast('Checking…');
    const r = await gh.checkToken(tok);
    return toast(r.message);
  },
  flush: async () => {
    const r = await gh.flush();
    toast(r.error || (r.remaining ? 'Still offline or no token.' : `Sent ${r.sent} ✓`));
    return showSettings();
  },
  export: () => exportProgress(),
  import: () => document.getElementById('import-file').click(),
};
