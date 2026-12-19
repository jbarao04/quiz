// Validates questions.json. Run: node scripts/validate.mjs [path]
// Exits with code 1 and lists every problem if anything is wrong.

import { readFileSync } from 'node:fs';

const path = process.argv[2] || new URL('../questions.json', import.meta.url);
const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);

let data;
try {
  data = JSON.parse(readFileSync(path, 'utf8'));
} catch (e) {
  console.error(`✗ Could not parse questions.json: ${e.message}`);
  process.exit(1);
}

if (data.version !== 1) err('root', '"version" must be 1');
if (!Array.isArray(data.questions)) {
  err('root', '"questions" must be an array');
  data.questions = [];
}

// "collections": [{ id, title, showDecks? }]. There is no default collection:
// every question names one.
const collections = data.collections;
const collectionIds = new Set();
if (!Array.isArray(collections) || !collections.length) err('root', '"collections" must be a non-empty array');
else collections.forEach((c, i) => {
  if (!c || typeof c.id !== 'string' || !/^[a-z0-9-]+$/.test(c.id)) err('root', `collections[${i}].id must be a lowercase slug`);
  else if (collectionIds.has(c.id)) err('root', `duplicate collection ${c.id}`);
  else collectionIds.add(c.id);
  if (!c || typeof c.title !== 'string' || !c.title.trim()) err('root', `collections[${i}].title must be a non-empty string`);
  if (c && c.showDecks !== undefined && typeof c.showDecks !== 'boolean') err('root', `collections[${i}].showDecks must be true or false`);
  for (const k of Object.keys(c || {})) if (!['id', 'title', 'showDecks'].includes(k)) err('root', `collections[${i}] has unknown field "${k}"`);
});

const ALLOWED = new Set(['id', 'deck', 'collection', 'group', 'question', 'image', 'options', 'answer', 'explanation', 'created']);
const seen = new Set();
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

data.questions.forEach((q, i) => {
  const where = `#${i} (${q && q.id ? q.id : 'no id'})`;
  if (!q || typeof q !== 'object' || Array.isArray(q)) return err(where, 'must be an object');

  for (const k of Object.keys(q)) if (!ALLOWED.has(k)) err(where, `unknown field "${k}"`);

  if (typeof q.id !== 'string' || !/^q\d{4,}$/.test(q.id)) err(where, '"id" must look like q0001');
  else if (seen.has(q.id)) err(where, `duplicate id ${q.id}`);
  else seen.add(q.id);

  if (!nonEmpty(q.deck)) err(where, '"deck" must be a non-empty string');
  if (!nonEmpty(q.question)) err(where, '"question" must be a non-empty string');
  if (!collectionIds.has(q.collection)) err(where, `"collection" must be one of: ${[...collectionIds].join(', ')}`);
  if (q.group !== undefined && !nonEmpty(q.group)) err(where, '"group" must be a non-empty string');
  if (q.image !== undefined && !(typeof q.image === 'string' && /^https:\/\/\S+$/.test(q.image))) err(where, '"image" must be an https URL');
  if (!nonEmpty(q.explanation)) err(where, '"explanation" must be a non-empty string');
  if (q.created !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(q.created)) err(where, '"created" must be YYYY-MM-DD');

  if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4) {
    err(where, '"options" must be an array of 2–4 strings');
  } else {
    q.options.forEach((o, j) => { if (!nonEmpty(o)) err(where, `option ${j} must be a non-empty string`); });
    const norm = q.options.map((o) => String(o).trim().replace(/\s+/g, ' ').toLowerCase());
    if (new Set(norm).size !== norm.length) err(where, 'options contain duplicates');
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) {
      err(where, `"answer" must be an integer index 0..${q.options.length - 1}`);
    }
  }

  // Unbalanced $ usually means broken math (escape a literal dollar as \$).
  for (const field of ['question', 'explanation', ...(Array.isArray(q.options) ? q.options.map((_, j) => j) : [])]) {
    const text = typeof field === 'number' ? q.options[field] : q[field];
    if (typeof text !== 'string') continue;
    const dollars = (text.replace(/\\\$/g, '').match(/\$/g) || []).length;
    if (dollars % 2) err(where, `unbalanced $ in ${typeof field === 'number' ? `option ${field}` : field}`);
  }
});

// "lastId" records the highest id ever issued (deleted ones included), so ids are never reused.
const num = (id) => parseInt(String(id).slice(1), 10);
if (typeof data.lastId !== 'string' || !/^q\d{4,}$/.test(data.lastId)) {
  errors.push('root: "lastId" must be the highest id ever issued, like q0042');
} else {
  for (const id of seen) if (num(id) > num(data.lastId)) errors.push(`root: ${id} is above "lastId" ${data.lastId}; bump lastId`);
}

if (errors.length) {
  console.error(`✗ questions.json has ${errors.length} problem(s):`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

console.log(`✓ questions.json is valid: ${data.questions.length} questions. Next id: q${String(num(data.lastId) + 1).padStart(4, '0')}.`);
