// Add-question screen: a note plus optional deck, queued as a GitHub issue.

import { todayKey } from '../dates.js';
import { load, save, KEYS } from '../storage.js';
import * as gh from '../github.js';
import { questions } from '../data.js';
import { go } from '../router.js';
import { esc, render, topbar, toast, sendQueued } from '../ui.js';

export function showAdd() {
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

export function submitAdd() {
  const note = document.getElementById('note').value.trim();
  const deck = document.getElementById('deck').value.trim();
  if (!note) return toast('Write a note first.');
  save(KEYS.lastDeck, deck);
  gh.enqueue(gh.questionRequest(note, deck, todayKey()));
  go('home');
  sendQueued('Sent ✓', 'Saved · will send when possible');
}

export const actions = {};
