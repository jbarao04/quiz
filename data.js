// Question data: loads questions.json and answers "which questions exist" queries.
// Exports are ES module live bindings: they are reassigned inside loadQuestions().

import { load, save, remove, KEYS } from './storage.js';

export let questions = []; // visible + hidden; filter with visibleQuestions()
export let byId = new Map();
// Collections are separate question sets with their own rounds and tests
// ("Transformers & LLMs", "Paintings", …). None is the default: every question
// names its collection, and the home screen asks which one to study.
// `showDecks`: deck names are safe to show (on cards, and as decks to study
// alone); off where a deck name, such as an art movement, gives the answer away.
export let collections = [];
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
export const collectionOf = (q) => q?.collection ?? null;
export const collectionById = (id) => collections.find((c) => c.id === id) ?? null;
export const collectionTitle = (id) => collectionById(id)?.title || id;
export const showsDecks = (id) => !!collectionById(id)?.showDecks;
// The collection a saved test, result or round belongs to. Ones saved before the
// old "main" collection was split up name a collection that no longer exists:
// those take the collection of their first question that still has one.
export function resolveCollection(id, ids = []) {
  if (collectionById(id)) return id;
  for (const qid of ids) { const c = collectionOf(byId.get(qid)); if (collectionById(c)) return c; }
  return collections[0]?.id ?? null;
}
export const visibleQuestions = (collection) => {
  const h = hiddenSet();
  return questions.filter((q) => !h.has(q.id) && (!collection || collectionOf(q) === collection));
};

// Current test: { v, collection, startedAt, index, items: [{ id, order: [optionIdx...], chosen: optionIdx|null }] }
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
  t.collection = resolveCollection(t.collection, t.items.map((it) => it.id));
  return t;
}
export const saveTest = (t) => save(KEYS.currentTest, t);
