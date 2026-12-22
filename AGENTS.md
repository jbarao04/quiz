# Instructions for coding agents

This repo is a personal memorization quiz: a static PWA (plain HTML/CSS/vanilla JS
ES modules, no build step, no dependencies) served by GitHub Pages at
`https://jbarao04.github.io/quiz/`. The owner adds rough notes from the app; they
arrive here as GitHub Issues. Your main recurring job is turning those notes into
questions.

## "Process the question inbox"

When the owner says **"process the question inbox"**, do exactly this:

1. **Read the inbox.**
   ```sh
   gh issue list --label question-request --state open --json number,title,body
   gh issue list --label remove-question --state open --json number,title,body
   ```
   Each `question-request` body is the owner's note, followed by `Deck: …` and `Date: …`.

2. **Write questions for each note.** One note can give one or more questions.
   - The question is clear and self-contained: it makes sense months later with no context.
   - Exactly one correct option. 2–4 options (prefer 4). `answer` is the 0-based index
     of the correct option. Put the correct answer at index 0 or anywhere: the app
     shuffles options every time.
   - Distractors are plausible and teach something: common mistakes such as a flipped
     sign, a swapped variable, a missing term, or a close but wrong concept. Never
     obviously silly options. Keep options similar in length and style so the
     right one doesn't stand out.
   - The explanation is short (1–3 sentences) and says *why*. It can mention why the
     most tempting distractor is wrong.
   - Math uses KaTeX: inline `$...$`, display `$$...$$`. In JSON every backslash is
     doubled: `"$\\hat{y}$"`. Write a literal dollar sign as `\\$` in JSON.
     `**bold**`, `*italic*` and `` `code` `` also work.
   - `deck` comes from the note's `Deck:` line; if it says `(none)`, pick a short
     lowercase tag that fits the collection's existing decks (`transformers`,
     `inference`, `post-training`, …).
   - **Collections.** Every question has a `collection`, one of the ids in the
     `collections` list. There is no default: the app asks which collection to study.
     - `llm` (Transformers & LLMs): architecture, training, post-training (RLHF, DPO,
       GRPO, RLVR), inference and serving, scaling numbers.
     - `paintings`: if a note is about paintings or art (or its deck is an art
       movement), use the movement slug as `deck` (`impressionism`, `baroque`, …).
     - `quotes`: quotations.
     - `geography`: one deck, `countries`: for every country (193 UN members plus
       the Vatican and Palestine) a capital question and a flag question (Wikimedia
       flag image), sharing a `geo:<country>` group.
     - `history`: event → year. Decks are eras: `ancient`, `medieval`, `early-modern`,
       `19th-century`, `early-20th-century`, `since-1945`. Wrong options are plausible
       nearby years.
     - `numbers`: numbers worth knowing (`earth`, `space`, `economy`, `people`,
       `human-body`, `physics`, `everyday-scales`). Figures that change, such as GDP,
       name their year in the question and their source in the explanation.
     - In both, vary whether the right value is the smallest, largest or in between,
       so its position never gives it away.
     - `unsorted`: a holding area for older math, probability, classic ML and
       generic RL questions, waiting to be split into Math and RL collections.
       Don't add new questions to it.
     - If a note fits none of these (for example math or RL before those collections
       exist), don't guess: comment on the issue asking where it should go.
   - All collections work the same way: none is special, decks can be studied on
     their own, and cards never show their deck name.
   - Optional `image`: an https URL shown above the question (use a Wikimedia
     thumbnail, `.../960px-...`). Optional `group`: questions with the same group
     (e.g. several about one painting, `art:<key>`) never appear in the same test.
   - `created` is today's date, `YYYY-MM-DD`.
   - **If a note is ambiguous or too thin** to write a good question, don't guess.
     Comment on the issue asking the owner, and leave it open:
     `gh issue comment <n> --body "…question…"`.

3. **Add them to `questions.json`** (the single source of truth).
   - Take the next id from `"lastId"` at the top of the file: if `lastId` is
     `q0042`, the new ids are `q0043`, `q0044`, … Then set `lastId` to the last id
     you used. `lastId` covers deleted questions too, so ids are never reused.
   - Append new questions at the end of the `questions` array.

4. **Process removals.** For each open `remove-question` issue (title `Remove q0042`),
   delete that question object from `questions.json`. Don't change `lastId`.
   If the id is already gone, just close the issue.

5. **Validate and test.** Both must pass before committing:
   ```sh
   node scripts/validate.mjs
   node --test
   ```

6. **Commit, push, close.**
   - Commit message lists the ids, e.g.
     `Questions: add q0043, q0044; remove q0012`
   - `git push`
   - Close each processed issue with a comment naming what happened:
     `gh issue close <n> --comment "Added q0043, q0044."` /
     `gh issue close <n> --comment "Removed q0012."`

### Hard rules

- **Never change the id of an existing question.** All progress on the owner's devices
  is keyed by id.
- **Never reuse an id**, even of a deleted question. Always continue from `lastId`.
- Don't rewrite or reorder existing questions unless the owner asks.
- Never commit secrets. The GitHub token lives only in each device's `localStorage`.

## Labels

The app files issues with two labels. If they're missing (for example in a fork), create them:

```sh
gh label create question-request --color 3d4fd1 --description "Note to turn into quiz questions"
gh label create remove-question --color c93a3a --description "Delete this question from questions.json"
```

## Code map

| File | What it does |
|---|---|
| `index.html` | Shell: meta tags (PWA/iOS), loads KaTeX and `app.js` |
| `app.js` | Boot (first-run XP migration), screen registration, event dispatch |
| `router.js`, `ui.js`, `data.js` | Screen switching, shared UI helpers (tabs, sheets, confetti), loaded questions and saved test |
| `screens/` | `today`, `decks` (+ collections), `round`, `exam` (test + results), `progress`, `add`, `settings` |
| `game.js` | XP, levels, daily goal, streak freezes, chests, achievements (pure, unit-tested) |
| `session.js` | Round state: queue, combo, re-queued misses (pure, unit-tested) |
| `sound.js` | Synthesized sounds and haptics |
| `scheduler.js` | Leitner boxes and test composition (pure, unit-tested) |
| `stats.js` | Streaks, records, mastery (pure, unit-tested) |
| `dates.js` | Local-timezone day keys (`YYYY-MM-DD`) |
| `storage.js` | All `localStorage` access, export/import |
| `github.js` | Outbox queue and GitHub Issues API |
| `render.js` | Safe HTML from text with `$math$` and light Markdown |
| `config.js` | Test size, new-question cap, box intervals, pass threshold, repo |
| `sw.js` | Service worker: precache shell, stale-while-revalidate; `questions.json` network-first |
| `questions.json` | All questions, plus the `collections` list |
| `scripts/validate.mjs` | Schema check for `questions.json` |
| `scripts/make-icons.mjs` | Regenerates `icons/*.png` |
| `tests/` | `node --test` unit tests |
| `vendor/katex/` | KaTeX 0.19.1 (JS, CSS, woff2 fonts). No CDN, so math works offline |

## Changing app code

- Keep it dependency-free and build-free. Use relative paths only (the site lives under `/quiz/`).
- If you add, rename or remove a file the app loads, update `SHELL` in `sw.js` and bump
  `VERSION` there. Changing an existing file needs no bump (stale-while-revalidate
  delivers it on the next launch), but bumping is harmless.
- Run `node --test` after touching `scheduler.js`, `stats.js` or `dates.js`.
- Local preview: any static server from the repo root, e.g. `npx serve .` or
  `python -m http.server`, then open `http://localhost:<port>/`.
