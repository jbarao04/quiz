// Settings screen: grouped lists for sound, GitHub token, outbox, and backup export/import.

import { CONFIG } from '../config.js';
import { todayKey } from '../dates.js';
import { load, save, remove, KEYS, exportData, importData } from '../storage.js';
import * as gh from '../github.js';
import { questions, hiddenSet } from '../data.js';
import { esc, render, toast, icon, largeTitle, tabbar, group, row } from '../ui.js';
import { soundOn, unlockAudio, play } from '../sound.js';

export function showSettings() {
  const queue = gh.outbox();
  const n = queue.length;
  const err = load(KEYS.lastSendError, null);
  const token = gh.getToken();
  render(`
    ${largeTitle('Settings')}
    ${group(row({
      icon: icon.sound, iconBg: '#e0701b', title: 'Sound', sub: 'Chimes and effects', label: true,
      right: `<input id="sound" class="switch" type="checkbox" role="switch" aria-label="Sound" ${soundOn() ? 'checked' : ''}>`,
    }))}
    ${group([
      `<div class="row field"><input id="token" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="github_pat_…" aria-label="GitHub token" value="${esc(token)}"></div>`,
      row({ title: 'Save token', action: 'save-token', tone: 'accent' }),
      row({ title: 'Test token', action: 'check-token', tone: 'accent' }),
      token ? row({ title: 'Remove token', action: 'clear-token', tone: 'danger' }) : '',
    ], {
      title: 'GitHub token',
      foot: `A fine-grained token for <b>${esc(CONFIG.repo.owner)}/${esc(CONFIG.repo.name)}</b> with <b>Issues: Read and write</b>. Stored only on this device. See the README for setup steps.`,
    })}
    ${group([
      row({ icon: icon.outbox, iconBg: '#5c6b7a', title: n ? `${n} request${n > 1 ? 's' : ''} waiting` : 'All notes sent', sub: n ? '' : 'Nothing waiting to send' }),
      ...queue.map((x) => row({ title: x.title })),
      n ? row({ title: 'Send now', action: 'flush', tone: 'accent' }) : '',
    ], {
      title: 'Outbox',
      foot: err && n ? `<span class="bad-text">${esc(err)}</span>` : '',
    })}
    ${group([
      row({ icon: icon.upload, iconBg: '#3d4fd1', title: 'Export progress', action: 'export' }),
      row({ icon: icon.download, iconBg: '#1d8a4e', title: 'Import progress', action: 'import' }),
    ], {
      title: 'Backup',
      foot: 'Progress lives only on this device. Export a file to keep a backup or move it to another device.',
    })}
    <input id="import-file" type="file" accept="application/json,.json" hidden>
    <p class="foot">${questions.length} questions · ${hiddenSet().size} hidden on this device</p>
    ${tabbar('settings')}
  `, 'settings');
}

// Sound switch: persist, and play a short preview when turned on.
export function setSound(on) {
  save(KEYS.settings, { ...load(KEYS.settings, {}), sound: on });
  if (on) unlockAudio().then(() => play('correct'));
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
