// Question data: loads questions.json and answers "which questions exist" queries.
// Exports are ES module live bindings: they are reassigned inside loadQuestions().

import { load, save, remove, KEYS } from './storage.js';

export let questions = []; // visible + hidden; filter with visibleQuestions()
export let byId = new Map();
// Collections are separate question sets with their own tests ("Main", "Paintings", …).
// The first one is the main collection, shown on the home screen; questions
// without a "collection" field belong to it. The others live behind "More".
export let collections = [{ id: 'main', title: 'Main' }];
export let loadProblem = null;

export async function loadQuestions() {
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

export const hiddenSet = () => new Set(load(KEYS.hidden, []));
export const mainCollection = () => collections[0].id;
export const collectionOf = (q) => q.collection || mainCollection();
export const collectionTitle = (id) => collections.find((c) => c.id === id)?.title || id;
export const visibleQuestions = (collection) => {
  const h = hiddenSet();
  return questions.filter((q) => !h.has(q.id) && (!collection || collectionOf(q) === collection));
};

// Current test: { v, collection, startedAt, index, items: [{ id, order: [optionIdx...], chosen: optionIdx|null }] }
// Tests saved before collections existed have no `collection`: they are main-collection tests.
// Bump TEST_FORMAT when test composition changes: saved tests from an older
// version are discarded if nothing in them has been answered yet.
export const TEST_FORMAT = 2;
export function getTest() {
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
export const saveTest = (t) => save(KEYS.currentTest, t);
