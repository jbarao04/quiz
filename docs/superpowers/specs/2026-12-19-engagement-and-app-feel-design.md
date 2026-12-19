# Engagement loop and app feel: design

Date: 2026-12-19 · Status: draft, awaiting owner approval

Decided with the owner: instant-feedback rounds as the core loop (exam kept),
~20 min / 100 answers a day as the goal, Apple-style look with the current
colours (mockups approved), approach A, and the once-a-day rule for moving a
question's box. Everything marked *(builder's call)* or not listed there is a
proposal the owner can still change.

## Why

The owner wants to spend more time in the quiz, because time in it is time spent
learning. Two goals:

1. Use the mechanics that make games and apps habit-forming (immediate feedback,
   variable rewards, streaks, goals, progress, collections) to pull them back
   every day and keep them in longer.
2. Make it feel like a polished native iPhone app: Apple-style cleanliness
   (system font, large titles, grouped lists, tab bar, sheets, spring motion).
   Anki is the model for *structure* (deck list with due counts, card-at-a-time
   review). The current colour palette stays.

Success: the owner opens it daily, does ~20 minutes (~100 answers) on a good
day, and the app feels "better" — cleaner and more alive — than today.

## Goals

- A new core loop: **rounds** of ~15 questions with instant feedback per answer.
- A game layer around it: XP, levels, combo, random "critical" answers, end-of-round
  chests, daily goal ring, streak with freezes, achievements, history.
- Apple-style UI with a bottom tab bar: **Today · Decks · Progress · Settings**.
- Keep the existing 30-question **Exam** (no feedback, pass/fail) as a separate mode.
- All existing progress, stats and ids carry over untouched.

## Non-goals

- Push notifications or reminders (needs a server; GitHub Pages is static).
- Leaderboards or anything social (single user).
- Syncing progress across devices (stays per device, export/import as today).
- Changing the Leitner scheduling rules or the `questions.json` schema.
- Changing the colour palette.

## Anti-goals (would be a failure even if it "works")

- **Rewarding volume over recall.** XP must come from correct first-try answers,
  weighted toward harder questions. No XP for wrong answers, skipping, or
  re-answering the same question. Otherwise the owner learns to farm.
- Breaking or resetting progress, ids, the streak, or the exam flow.
- Adding dependencies or a build step.
- Shaming or nagging copy. Loss aversion comes from the streak itself, softened
  by freezes, never from guilt messages.

## Constraints

- Static PWA on GitHub Pages, served under `/quiz/`; relative paths only.
- Plain HTML/CSS/vanilla JS ES modules, no dependencies, no build (see AGENTS.md).
- Primary device: iPhone home-screen app (Safari engine). No `navigator.vibrate`
  on iOS; Web Audio needs a user gesture to start; the silent switch mutes it.
- Works offline. New or renamed shell files must go in `SHELL` in `sw.js` and
  `VERSION` must be bumped.
- All storage via `storage.js` (localStorage, try/catch).
- Pure logic stays unit-testable with `node --test`.

## Approaches considered

- **A. Evolve in place (chosen).** Keep the current pattern (screen functions
  render template strings; one delegated click handler). Split `app.js` into
  per-screen modules, add pure `game.js` and `session.js`, a `sound.js`, and
  restyle `styles.css`. Screen changes use the View Transitions API where
  available; the in-round feedback updates its few elements directly instead of
  re-rendering. Lowest risk; every existing flow keeps working.
- **B. New view layer first.** A tiny keyed-update/router layer, then rebuild
  every screen on it. Smoother in-place animations everywhere, but rewrites
  working UI before adding anything, with more risk to exam, zoom and the inbox.
- **C. Vendor a UI library (Preact/htm).** Ruled out: AGENTS.md says no dependencies.

The owner picked **A**.

## The design

### 1. Round (new core loop)

- A round is `CONFIG.roundSize` = **15** questions, chosen by the existing
  `buildTest` with an overridden config (`testSize: 15`, `newPerTest` = what's
  left of the round and daily new caps), so the same priority rules apply
  (due/failed first, then new, deck-mixed, one per `group`).
- One question at a time, options shuffled. On tap:
  - **Correct:** option turns green with a quick scale pop, a chime, "+N XP" shows
    on the option, combo counter bumps. Auto-advance after ~1 s; tapping the
    card during that second holds it (shows the explanation, then a Continue button).
  - **Wrong:** chosen option red, correct option green, combo resets, a bottom
    sheet slides up with "Not quite", the explanation, and **Continue**.
- **Missed questions come back** at the end of the same round (re-queued after
  the remaining ones; again and again until answered correctly). Every round
  ends on a correct answer.
- **Once a day (owner's decision):** only the **first answer of the day** to a
  question calls `applyAnswer` and moves its box (a miss drops it to box 1 as
  today). "Answered today" means `progress[id].lastSeen === today`. Later answers
  the same day — in-round retries, later rounds, practice, exams — never change
  progress and earn only practice XP. This applies to exams too. Progress is
  saved after every counting answer, so quitting mid-round loses nothing.
- **Round selection:** rounds use `buildTest` but only over questions **not yet
  answered today**. If that leaves fewer than `roundSize`, the round is shorter.
  If it leaves none, the scope shows **"Done for today"** (Anki's
  "Congratulations, you've finished this deck for now") with a **Practice anyway**
  button: a round over today's questions, practice XP only, no box changes.
- The round in progress is saved (`currentRound` key) and resumable from Today.
  A round and an exam can both be in progress at the same time.
- Top bar: ✕ (leave, saved), progress bar (questions cleared / total including
  re-queued), combo 🔥 N.
- **End of round screen:** medal, XP earned (and criticals), tiles for
  first-try accuracy, best combo, and how many questions reached box 5; a bar
  for today's goal; an optional chest; big **Another round**, secondary **Done**.
- Desktop keys: `1`–`4` answer, `Enter`/`Space` continue.
- **Remove question in rounds** *(builder's call)*: the wrong-answer sheet and the
  held explanation both have a small "Remove question" action (same confirm,
  hide-on-device and `remove-question` issue as exam results). A question hidden
  mid-round is dropped from the saved round queue.
- **New questions per day** *(builder's call)*: at most `CONFIG.newPerRound` = 5 per
  round and `CONFIG.newPerDay` = **20** per collection per day (Anki's default),
  counted in `game.days[today].newByCollection`. Once the cap is hit, rounds fill
  with reviews and ahead-of-schedule questions as `buildTest` already does.

Round scopes:
- **Today → Start round:** main collection, all decks.
- **Decks → a main deck row:** round of that deck only.
- **Decks → a collection (Paintings, Quotes):** collection page with Round and Exam
  buttons (deck rows there are not tappable, because the movement name can give
  the answer away).
- **Today → Review mistakes:** visible questions whose `lastResult` is `wrong`
  and `lastSeen` is within the last 7 days, any collection, up to 15, most recent
  first. Row hidden when there are none.

### 2. Exam (kept)

The current 30-question test, unchanged in behaviour (no feedback, back/forward,
submit, pass ≤ 3 wrong, results with review and Remove question). Restyled to
match. Entry: Today "Exam" row (main collection) and each collection page.
Exams also award XP at submit (below) and count toward goal and streak.

### 3. Game layer (pure logic in `game.js`, unit-tested)

**XP per answer (round):**
- First-try correct: base **10**, **+5** if the question was new or in box 1
  before answering. Combo bonus: `+1` per current combo step, capped at `+10`
  (combo = consecutive first-try corrects before this one).
- **Critical:** each first-try correct has a 1-in-8 chance to double its XP
  (own sound and banner).
- Practice correct (an in-round retry, or a question already answered today):
  **2** XP, no combo bonus, no critical. Wrong: **0**. Practice answers still
  count toward the daily goal.
- Round finished: **+20**; all first-try correct: **+50** more ("perfect round").

**XP for exams:** at submit, 5 per correct (2 for questions already answered
today), **+50** pass, **+150** perfect. Exam answers to questions already
answered today don't move their box (once-a-day rule); pass/fail is unchanged.

**Levels:** going from level *n* to *n+1* costs `200·n` XP, so reaching level *L*
needs `100·L·(L−1)` total. (~1,500 XP on a 100-answer day → level 4 on day one,
~level 20 after a month, ~70 after a year.) Level-up shows a full-screen
overlay with a fanfare.

**Chest:** at the end of a round, 1-in-5 chance. Contents: 75% XP (50–150,
random), 25% a streak freeze (if fewer than 2 held; otherwise XP).

**Daily goal:** `CONFIG.dailyGoal` = **100** answers (every answered question
counts: round first attempts, retries, and exam answers at submit). Today shows
an Activity-style ring; closing it triggers confetti + sound once per day.

**Streak:** extends the existing `stats.dayStreak`. A day counts once you
**finish a round or submit an exam**. Freezes:
- Earned: +1 each time the owner hits the daily goal 7 days in a row (7, 14, …),
  and from chests. Max **2** held.
- Used automatically: when activity resumes after a gap of *g* > 1 days and
  `g − 1 ≤ freezes`, spend `g − 1` freezes and continue the streak instead of
  resetting it. The Today screen shows a streak as alive (with ❄️) if the gap so
  far can still be covered.

**Beat yesterday:** Today shows "▲ N XP ahead of yesterday" or "N XP to beat
yesterday" (today's XP vs yesterday's total).

**Achievements** (~24, each with `progress(state) → [current, target]` so locked
ones show how close they are). Proposed list:
streak 3 / 7 / 30 / 100 days · combo 10 / 25 · perfect round ×1 / ×10 ·
daily goal hit ×1 · goal hit 7 days in a row · level 5 / 10 / 25 ·
mastered (box 5) 50 / 250 / 500 · answers 100 / 1,000 / 5,000 ·
criticals ×25 · first exam passed · perfect exam ·
deck master (every visible question of one deck in box 5) ·
comeback (correct on a question you'd missed 3+ times).
Unlocking shows a toast-style banner with sound; they're listed on Progress.

**History:** per day `{ xp, answers, correct }`, kept ~400 days, for the heatmap
and charts.

### 4. Screens and navigation

Bottom tab bar (translucent, blurred) on the four main screens; hidden during a
round, an exam, results, and Add.

- **Today:** large title; chip with 🔥 streak and level; `+` (Add question).
  Hero card: goal ring + "62 / 100 answers · ~N min left" + beat-yesterday line.
  Big **Start round** (shows "15 questions · N due") or **Continue round**.
  Grouped list: Exam (or Continue exam), Review mistakes, outbox note if any.
- **Decks:** large title, `+`. "Main" section header with legend NEW / AGAIN / DUE;
  one row per main deck with coloured counts (new = never seen; again = due and
  `lastResult` wrong; due = other due). "More decks" section: one row per
  collection with icon, card count, % mastered, counts → collection page.
- **Collection page:** title, mastery bar, Round / Exam buttons, read-only deck list.
- **Progress:** level card (XP bar, streak, freezes, mastered); last ~20 weeks
  heatmap; last 7 days XP bars; achievements grid; then the existing stats
  (pass streak, best score, tests taken…) and the per-collection mastery boxes,
  as grouped lists. Replaces the current Stats screen.
- **Settings:** grouped lists: Sound on/off, GitHub token, Outbox, Backup, footer.
- **Add question:** same form, presented as a sheet-style screen.
- **Round, round end, exam, exam results:** as above.

Mockups agreed on: `.superpowers/brainstorm/*/content/app-feel.html` (not committed).

### 5. Visual and motion

- Keep the palette variables in `styles.css` (light + dark). Add a gold accent
  for medals/criticals/chests.
- System font stack (`-apple-system` first), large titles (32–34 px bold, tight
  tracking), iOS grouped inset lists with hairline separators, 12–22 px radii,
  soft shadows in light mode only.
- Screen changes: `document.startViewTransition` when available, slide for
  push/pop, fade for tab switches; plain swap otherwise. Respect
  `prefers-reduced-motion` everywhere.
- Press states: buttons scale to ~0.97 on `:active`. No text selection on chrome;
  no tap highlight; `overscroll-behavior` set so the page doesn't rubber-band the shell.
- In-round: option pop, XP label, combo bump, bottom sheet slide-up, progress bar
  animates. Goal ring animates from previous value on Today.

### 6. Sound (`sound.js`)

Synthesized with Web Audio (no files): correct chime, wrong soft thud,
critical sparkle, level-up fanfare, goal/round-complete chord, achievement
ding. Context created/resumed on the first user tap. Setting `sound` (default on).
`navigator.vibrate` short pulses where supported (no-op on iOS).

### 7. Data and storage

New keys (all via `storage.js`, added to `BACKUP_KEYS` for export/import):
- `game`: `{ v: 1, xp, freezes, goalStreak, lastGoalDay, bestCombo, criticals,
  perfectRounds, roundsDone, answersTotal, examsPassed, perfectExams,
  achievements: { [id]: 'YYYY-MM-DD' }, days: { 'YYYY-MM-DD': { xp, answers, correct } } }`
- `currentRound`: `{ v, scope, startedAt, queue: [...], items: [{ id, order,
  firstResult, attempts }], index, combo, bestCombo, xp, criticals }`
- `settings`: `{ sound: true }`

Existing keys (`progress`, `stats`, `currentTest`, `lastResult`, `hidden`, …)
keep their shape. `stats.dayStreak/lastTestDay` keep driving the streak, now
updated by rounds too; `passStreak` stays exam-only.

**Migration on first run:** create `game` with `xp = 10 × Σ timesCorrect` over
existing progress (so the owner doesn't start at level 1), achievements already
earned are unlocked silently (no celebration burst), `days` empty.

### 8. Code layout (approach A)

- `app.js`: boot, router (`go(screen)` with transitions), delegated events, keys.
- `ui.js`: `render`, toast, icons, tab bar, sheet, overlay, confetti helpers.
- `screens/today.js`, `screens/decks.js`, `screens/round.js`, `screens/exam.js`
  (test + results), `screens/progress.js`, `screens/settings.js`, `screens/add.js`.
- `session.js` (pure): round queue, re-queue on miss, completion.
- `game.js` (pure): XP, levels, critical/chest rolls (injectable RNG), daily
  goal, streak + freezes, achievements, history.
- `sound.js`: Web Audio + vibrate.
- `config.js`: add `roundSize`, `newPerRound`, `dailyGoal`, XP numbers, chance values.
- `sw.js`: add new files to `SHELL`, bump `VERSION`.
- Tests: `tests/game.test.mjs`, `tests/session.test.mjs`; existing tests keep passing.
- Update README "Using it" and AGENTS.md code map.

## Left to the builder

Exact sound design, easing curves and durations, icon drawings, copy wording,
achievement emoji/names, heatmap colour steps, chest animation, and how
`stats.js`/`game.js` split the streak code — as long as the rules above hold.
