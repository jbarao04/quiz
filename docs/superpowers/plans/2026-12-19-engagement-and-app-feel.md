# Engagement Loop and App Feel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the quiz into an instant-feedback "rounds" app with XP, levels, combo, criticals, chests, a daily goal ring, streak freezes and achievements, in an Apple-style tab-bar UI, while keeping the 30-question exam and all existing progress.

**Architecture:** Approach A from the spec: keep template-string screens and one delegated click handler. New pure modules (`session.js`, `game.js`, `buildRound` in `scheduler.js`, freeze-aware streak in `stats.js`) are unit-tested with `node --test`. `app.js` is split into `data.js`, `router.js`, `ui.js`, `sound.js` and `screens/*.js`. The round screen updates its feedback elements in place instead of re-rendering.

**Tech Stack:** Plain HTML/CSS/vanilla JS ES modules, Web Audio, View Transitions API (progressive), `node --test`. No dependencies, no build.

**Spec:** `docs/superpowers/specs/2026-12-19-engagement-and-app-feel-design.md`

## Global Constraints

- No dependencies, no build step; relative paths only (site lives under `/quiz/`).
- Every new file the app loads goes in `SHELL` in `sw.js`; bump `VERSION` (`v4` → `v5`) once, in the last task.
- All localStorage access through `storage.js`.
- Never change question ids or the shape of existing keys (`progress`, `stats`, `currentTest`, `lastResult`, `hidden`, `outbox`).
- Palette variables in `styles.css` stay (light and dark); add only `--gold` (`#d99a1e` light / `#f3b33d` dark).
- Respect `prefers-reduced-motion` for every animation and transition.
- Once-a-day rule: only the first answer of the day to a question (`progress[id].lastSeen !== today`) calls `applyAnswer` and earns full XP. Applies to rounds and exams.
- XP comes only from correct answers; wrong = 0.
- Config values (exact): `roundSize: 15`, `newPerRound: 5`, `newPerDay: 20`, `dailyGoal: 100`, `maxFreezes: 2`, `freezeEvery: 7`, `historyDays: 400`, `critChance: 1/8`, `chestChance: 1/5`, `chestFreezeShare: 0.25`, `chestXp: [50, 150]`, `xp: { base: 10, hard: 5, comboCap: 10, practice: 2, roundDone: 20, perfectRound: 50, examCorrect: 5, examPractice: 2, examPass: 50, examPerfect: 150 }`.
- Levels: reaching level L needs `100·L·(L−1)` total XP.
- Work on branch `engagement-app-feel`; commit after each task; do not push.
- After each task: `node --test` and `node scripts/validate.mjs` pass.

## Review Focus

1. **Double tap on an option while feedback is showing** → the second tap is ignored; one answer is recorded. (Task 8 step: `answerRound` ignores answers when `round.feedback` is set.)
2. **A saved round refers to questions since deleted or hidden** → those ids are dropped on load; an empty round is discarded. (Task 3 test `pruneRound`.)
3. **Service worker update arrives mid-round** → no reload while on the round screen. (Task 6: add `'round'` to the `controllerchange` guard.)
4. **Importing an old backup with no `game` key** → game state is rebuilt by migration on next load, not crashed or zeroed. (Task 4 test `loadGame` with undefined.)
5. **Midnight passes during a round** → each answer uses `todayKey()` at answer time, so the first answer after midnight counts for the new day. (Task 8: `today` is read per answer, never cached on the round.)

---

### Task 1: Config, storage keys, freeze-aware streak

**Files:**
- Modify: `config.js`, `storage.js`, `stats.js`
- Test: `tests/stats.test.mjs` (new)

**Interfaces:**
- Produces: `CONFIG` values above. `KEYS.game = 'game'`, `KEYS.currentRound = 'currentRound'`, `KEYS.settings = 'settings'`, all three added to `BACKUP_KEYS`.
- Produces: `extendDayStreak(stats, today, freezes = 0) → { stats, freezesUsed, records }` — the day-streak part currently inside `applyTestResult`, with freezes: gap 0 unchanged; gap 1 +1; gap g>1 and `g−1 ≤ freezes` → +1 and `freezesUsed = g−1`; else reset to 1. Updates `lastTestDay`, `bestDayStreak`, pushes the existing `dayStreak` record.
- Produces: `applyTestResult(prev, { correct, total, passed, today, freezes = 0 }) → { stats, records, freezesUsed }` (now calls `extendDayStreak`).
- Produces: `applyRoundDone(prev, { today, freezes = 0 }) → { stats, records, freezesUsed }` — streak only; no pass streak, no testsTaken.
- Produces: `currentDayStreak(stats, today, freezes = 0)` — alive if gap ≤ 1 or `gap − 1 ≤ freezes`.

- [ ] **Step 1: Create branch** `git switch -c engagement-app-feel`
- [ ] **Step 2: Write failing tests** in `tests/stats.test.mjs`:
  - `extendDayStreak: gap 3 with 2 freezes continues and uses 2` → from `{dayStreak:5,lastTestDay:T}` at `addDays(T,3)` with freezes 2: `dayStreak 6`, `freezesUsed 2`.
  - `extendDayStreak: gap 3 with 1 freeze resets` → `dayStreak 1`, `freezesUsed 0`.
  - `applyRoundDone does not touch passStreak or testsTaken`.
  - `currentDayStreak counts a coverable gap as alive` → lastTestDay T, today `addDays(T,3)`, freezes 2 → returns the streak; freezes 1 → 0.
- [ ] **Step 3:** Run `node --test` → new tests FAIL.
- [ ] **Step 4:** Implement in `stats.js`, add config values and keys. Existing `stats: streaks and records` test must still pass unchanged.
- [ ] **Step 5:** Run `node --test` → all PASS.
- [ ] **Step 6: Commit** `Streak freezes, round config and storage keys`

### Task 2: `buildRound` in scheduler

**Files:**
- Modify: `scheduler.js`
- Test: `tests/scheduler.test.mjs`

**Interfaces:**
- Consumes: `buildTest`, `mixDecks`, `CONFIG`.
- Produces: `buildRound({ questions, progress, hidden, today, newLeft, practice = false, rng, config = CONFIG }) → string[]`.
  - Normal: pool = questions with no entry or `lastSeen !== today`. New questions allowed = `min(config.newPerRound, newLeft)`; pick them with `mixDecks(fresh, rng).slice(0, allowed)` and drop the other new ones from the pool. Then `buildTest` with `{ ...config, testSize: config.roundSize, newPerTest: allowed }`.
  - Practice: pool = questions with `lastSeen === today` only; no new; same `buildTest` call.
  - Returns `[]` when the pool is empty (the screen shows "Done for today").

- [ ] **Step 1: Write failing tests:**
  - `buildRound: skips questions answered today` → 20 questions, 10 with `lastSeen: T`; result has no id from those 10.
  - `buildRound: new questions capped by newLeft` → 30 new, `newLeft: 3` → exactly 3 ids, all new.
  - `buildRound: at most newPerRound new` → 30 new, `newLeft: 20` → 5 ids.
  - `buildRound: practice only uses today's questions` → result ⊆ today's ids, length ≤ 15.
  - `buildRound: empty when everything was answered today and not practice` → `[]`.
- [ ] **Step 2:** `node --test` → FAIL.
- [ ] **Step 3:** Implement `buildRound`.
- [ ] **Step 4:** `node --test` → PASS.
- [ ] **Step 5: Commit** `buildRound: once-a-day pool and daily new cap`

### Task 3: `session.js` round state (pure)

**Files:**
- Create: `session.js`
- Test: `tests/session.test.mjs`

**Interfaces:**
- Produces (all pure; return new objects):
  - `createRound({ ids, optionCounts, scope, practice, startedAt, rng }) → Round` where `Round = { v: 1, scope, practice, startedAt, queue: string[], pos: 0, items: { [id]: { order: number[], attempts: 0, firstCorrect: null } }, total: ids.length, cleared: 0, combo: 0, bestCombo: 0, xp: 0, criticals: 0, answers: 0, feedback: null }`. `scope` is `{ kind: 'collection'|'deck'|'mistakes', id }`.
  - `currentId(round) → string | null`.
  - `answerRound(round, correct) → { round, firstTry: boolean, comboBefore: number } | null` — returns `null` if `round.feedback` is set (double tap). Sets `feedback = { correct }`, `attempts++`, `answers++`; on first try sets `firstCorrect`. Combo: first-try correct → `combo+1`, update `bestCombo`; wrong → `combo = 0`; retry correct → unchanged. Wrong → push id to end of `queue`. Correct → `cleared++`.
  - `advance(round) → Round` — clears `feedback`, `pos++`.
  - `addXp(round, xp, critical) → Round`.
  - `isDone(round) → boolean` (`pos >= queue.length`).
  - `dropId(round, id) → Round` — removes the id from `queue` after `pos` (and at `pos` if no feedback is showing) and from `total` if never cleared.
  - `pruneRound(round, existsFn) → Round | null` — drops ids where `!existsFn(id)` via `dropId`; `null` if nothing left.
  - `summary(round) → { total, firstTryCorrect, accuracy (0–100 int), bestCombo, xp, criticals, perfect }`.

- [ ] **Step 1: Write failing tests:** `wrong answer requeues at end and resets combo`; `retry correct keeps combo and does not count as first try`; `second answer while feedback showing returns null`; `round ends only after every missed question is answered correctly`; `pruneRound drops missing ids and returns null when empty`; `summary: perfect only when every first try was correct`.
- [ ] **Step 2:** `node --test` → FAIL.
- [ ] **Step 3:** Implement `session.js`.
- [ ] **Step 4:** `node --test` → PASS.
- [ ] **Step 5: Commit** `session.js: round queue with requeue on miss`

### Task 4: `game.js` core (XP, levels, goal, freezes, chest, history, migration)

**Files:**
- Create: `game.js`
- Test: `tests/game.test.mjs`

**Interfaces:**
- Produces:
  - `emptyGame() → Game` with `{ v: 1, xp: 0, freezes: 0, goalStreak: 0, bestGoalStreak: 0, goalDays: 0, lastGoalDay: null, bestCombo: 0, criticals: 0, perfectRounds: 0, roundsDone: 0, answersTotal: 0, examsPassed: 0, perfectExams: 0, comebacks: 0, achievements: {}, days: {} }`; a day is `{ xp, answers, correct, newBy: { [collection]: n } }`.
  - `loadGame(saved, progress) → Game` — `saved` undefined/invalid → `{ ...emptyGame(), xp: 10 × Σ timesCorrect }`; otherwise `{ ...emptyGame(), ...saved }`.
  - `levelFor(xp) → { level, into, need }` (`level = floor((1 + sqrt(1 + xp/25)) / 2)`, `into = xp − 100·L·(L−1)`, `need = 200·L`).
  - `answerXp({ counts, correct, hard, comboBefore, rng }, config) → { xp, critical }`.
  - `roundBonus(perfect, config) → number` (20 or 70).
  - `examXp({ countingCorrect, practiceCorrect, passed, perfect }, config) → number`.
  - `rollChest(rng, freezes, config) → null | { kind: 'xp', xp } | { kind: 'freeze' }` (freeze becomes XP when `freezes >= maxFreezes`).
  - `recordActivity(game, { today, xp = 0, answers = 0, correct = 0 }, config) → { game, goalJustHit: boolean, levelUp: number | null, freezeEarned: boolean }` — adds to totals and `days[today]`; when today's answers first reach `dailyGoal`: `goalDays++`, `goalStreak` = previous +1 if `lastGoalDay` is yesterday else 1, update `bestGoalStreak`, `lastGoalDay = today`, and on `goalStreak % freezeEvery === 0` add a freeze (capped). Prunes days older than `historyDays`.
  - `newLeft(game, today, collection, config) → number`; `addNew(game, today, collection, n) → Game`.
  - `xpVsYesterday(game, today) → number` (today xp − yesterday xp).
  - `heatmap(game, today, weeks) → { day, xp, level: 0|1|2|3 }[]` — `weeks × 7` cells ending today, aligned so each column is a week starting Monday; level from xp: 0, ≤150, ≤600, more.

- [ ] **Step 1: Write failing tests** (inject `rng` as a fixed function):
  - `levelFor: 0→L1, 200→L2 (into 0, need 400), 599→L2, 600→L3`.
  - `answerXp: counting correct, box-1, combo 3, no crit → 18`; `crit doubles → 36`; `combo bonus capped at 10`; `practice correct → 2, no crit`; `wrong → 0`.
  - `examXp: 28 counting + 2 practice, passed → 28·5 + 2·2 + 50 = 194`; `perfect adds 150`.
  - `rollChest: rng 0.5 → null; rng 0.1 then 0.1 → freeze; at max freezes → xp in [50,150]`.
  - `recordActivity: crossing 100 answers sets goalJustHit once; second call same day → false`.
  - `recordActivity: 7th consecutive goal day earns a freeze, capped at 2`.
  - `recordActivity: levelUp reports the new level when xp crosses a threshold`.
  - `loadGame(undefined, progress) migrates xp from timesCorrect` and `loadGame({xp:5}, …) keeps saved fields and fills missing ones`.
  - `newLeft: 20 minus today's newBy for that collection, never below 0`.
- [ ] **Step 2:** `node --test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `node --test` → PASS.
- [ ] **Step 5: Commit** `game.js: XP, levels, daily goal, freezes, chest`

### Task 5: Achievements

**Files:**
- Modify: `game.js`
- Test: `tests/game.test.mjs`

**Interfaces:**
- Produces: `ACHIEVEMENTS: { id, emoji, title, target, stat }[]` — exactly these 24 (`stat` names a field of the context):
  `streak3/7/30/100` (stat `bestDayStreak`), `combo10/25` (`bestCombo`), `perfect1/10` (`perfectRounds`), `goal1` (`goalDays`), `goal7` (`bestGoalStreak`, 7), `level5/10/25` (`level`), `mastered50/250/500` (`mastered`), `answers100/1000/5000` (`answersTotal`), `crit25` (`criticals`), `exam1` (`examsPassed`), `examPerfect` (`perfectExams`), `deckMaster` (`deckMasters`, 1), `comeback` (`comebacks`, 1).
- Produces: `achievementContext(game, { bestDayStreak, mastered, deckMasters }) → ctx` (adds `level` from `levelFor`).
- Produces: `checkAchievements(game, ctx, today) → { game, unlocked: Achievement[] }` — records `achievements[id] = today` for each newly met one.
- Produces: `achievementProgress(a, ctx) → [current (capped at target), target]`.
- Produces: `deckMastersOf(questions, progress) → number` — decks (by `deck`) whose questions all have `box === MAX_BOX`. Rounds, exams and Progress all build the context with it.

- [ ] **Step 1: Write failing tests:** `ACHIEVEMENTS has 24 unique ids`; `checkAchievements unlocks streak7 once and reports it only the first time`; `deckMastersOf counts only fully mastered decks`; `achievementProgress caps at target`.
- [ ] **Step 2:** `node --test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `node --test` → PASS.
- [ ] **Step 5: Commit** `Achievements`

### Task 6: Split `app.js` (no behaviour change)

**Files:**
- Create: `data.js`, `router.js`, `ui.js`, `screens/home.js`, `screens/exam.js`, `screens/stats.js`, `screens/settings.js`, `screens/add.js`, `screens/more.js`
- Modify: `app.js`, `sw.js` (`SHELL` only)

**Interfaces:**
- `data.js`: `loadQuestions()`, live exports `questions`, `byId`, `collections`, `loadProblem`; `hiddenSet()`, `mainCollection()`, `collectionOf(q)`, `collectionTitle(id)`, `visibleQuestions(collection?)`.
- `router.js`: `register(name, showFn)`, `go(name, { dir } = {})` with `dir` in `'push' | 'pop' | 'tab' | undefined`, `rerender()`, `current() → name`. `go` wraps the swap in `document.startViewTransition` when available and motion is allowed, setting `document.documentElement.dataset.nav = dir` for CSS.
- `ui.js`: `esc`, `render(html, name)`, `toast(msg)`, `icon`, `topbar(title, opts)`, `confetti(n)`, `zoomImage(src)`, `closeZoom()`.
- Each screen module exports `show…()` functions and `actions: { [dataAction]: (el, event) => void }`; `app.js` merges all `actions` maps into its one delegated listener, keeps `keydown` routing per screen (`screen.keys?.(e)`), boot, and the SW `controllerchange` guard extended to skip `'round'`.

- [ ] **Step 1:** Move code verbatim into the modules; `app.js` becomes boot + router registration + event dispatch.
- [ ] **Step 2:** Add every new file to `SHELL` in `sw.js`.
- [ ] **Step 3:** `node --test` and `node scripts/validate.mjs` → PASS.
- [ ] **Step 4: Verify in browser** (`preview_start` with name `quiz`): home renders, start an exam, answer with keys `1`–`4`, submit, results show, zoom on a painting image, Stats, Settings, Add question screen. Console has no errors.
- [ ] **Step 5: Commit** `Split app.js into screens and shared modules`

### Task 7: Apple-style shell: styles, tab bar, Settings, Add

**Files:**
- Modify: `styles.css`, `ui.js`, `screens/settings.js`, `screens/add.js`, `index.html` (only if a meta tag is needed)
- Create: `sound.js`

**Interfaces:**
- `ui.js` adds: `tabbar(active)` for `'today' | 'decks' | 'progress' | 'settings'` (buttons `data-action="go" data-to=… data-dir="tab"`); `largeTitle(text, right = '')`; `group(rows)` / `row({ icon, iconBg, title, sub, right, action, attrs })` for grouped inset lists; `sheet(html) → close()` (slides up from bottom, backdrop tap closes unless `{ modal: true }`); `overlay(html, ms)`; `banner(html)` (top drop-down, auto-hide).
- `sound.js`: `unlockAudio()` (call on first `pointerdown`), `play(name)` for `'correct'|'wrong'|'critical'|'levelup'|'goal'|'round'|'achievement'|'chest'`, `haptic(kind)` (`navigator.vibrate` if present), reading `load(KEYS.settings).sound !== false`.
- CSS from the approved mockup (`.superpowers/brainstorm/*/content/app-feel.html`): system font stack, `.big` large title, grouped inset list with hairline separators, translucent blurred tab bar with `env(safe-area-inset-bottom)`, `:active` scale 0.97, `user-select: none` on chrome, `overscroll-behavior-y: none`, `::view-transition` rules for push/pop/tab keyed on `html[data-nav]`, `--gold`.

- [ ] **Step 1:** Restyle; Settings becomes grouped lists with a **Sound** switch (`settings.sound`, default true); Add keeps its form behaviour.
- [ ] **Step 2:** `node --test` → PASS.
- [ ] **Step 3: Verify in browser** at mobile size (`resize_window` preset `mobile`), light and dark: Settings toggles sound and persists after reload; Add sends to the outbox as before; screenshot both.
- [ ] **Step 4: Commit** `Apple-style shell, tab bar, sounds`

### Task 8: Round screen and end-of-round

**Files:**
- Create: `screens/round.js`
- Modify: `app.js` (register), `sw.js` (`SHELL`)

**Interfaces:**
- Consumes: `buildRound` (Task 2), `session.js` (Task 3), `game.js` (Tasks 4–5), `applyAnswer`, `applyRoundDone`/`currentDayStreak` (Task 1), `sound.js`/`ui.js` (Task 7).
- Produces: `startRound(scope, { practice = false } = {})` → builds ids with `newLeft(game, today, collection)`, saves `KEYS.currentRound`, records `addNew` for new ids, goes to `'round'`; returns `false` if `buildRound` returned `[]`. `showRound()`, `showRoundEnd()`, `getRound()` (loads + `pruneRound` with `byId.has` and not hidden).

Behaviour per answer (read `today = todayKey()` each time):
1. `answerRound`; `null` → ignore.
2. `counts = !round.practice && progress[id]?.lastSeen !== today && firstTry`. If `counts`: `progress[id] = applyAnswer(...)`, save. If counts, correct and `prev.timesWrong >= 3` → `game.comebacks++`.
3. `answerXp({ counts, correct, hard: !prev || prev.box === 1, comboBefore, rng: Math.random })` → `addXp`; `recordActivity(game, { today, xp, answers: 1, correct: +correct })`; critical → `game.criticals++`.
4. Update the DOM in place: option classes `right`/`wrong`/`dim`, "+N XP" on the option, combo text, progress bar width = `cleared / total`. Sounds `correct`/`critical`/`wrong`.
5. Correct → auto-advance after 1000 ms unless the card was tapped (then show explanation + Continue). Wrong → `sheet` with "Not quite", explanation, **Continue**, and "Remove question" (hides + enqueues removal like exam results; `dropId`).
6. On `levelUp` → overlay + `levelup` sound; on `goalJustHit` → confetti + `goal` sound; then `checkAchievements` → `banner` + `achievement` sound per unlock.

End of round (`isDone`): add `roundBonus(summary.perfect)` XP, `perfectRounds++` if perfect, `roundsDone++`, `bestCombo`, `applyRoundDone(stats, { today, freezes: game.freezes })` and subtract `freezesUsed` from `game.freezes`; `rollChest`; save; remove `currentRound`; render medal, XP, tiles (first-try %, best combo, reached box 5 this round), goal bar, chest reveal, **Another round** (same scope) and **Done** (to Today). Keys: `1`–`4` answer, `Enter`/`Space` continue.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** `node --test` → PASS.
- [ ] **Step 3: Verify in browser** (mobile size): start a round from a temporary entry (Today comes in Task 9; call `startRound` from the console if needed), answer one right and one wrong, confirm the wrong one returns at the end, double-click an option and confirm one answer is recorded (`progress` `timesSeen` +1), leave and resume mid-round, finish and see the end screen. Check `localStorage['quiz.game']` totals. Screenshot right answer, wrong sheet, end screen.
- [ ] **Step 4: Commit** `Rounds: instant feedback, combo, XP, end screen`

### Task 9: Today, Decks and collection page

**Files:**
- Create: `screens/today.js`, `screens/decks.js`
- Delete: `screens/home.js`, `screens/more.js` (replaced)
- Modify: `app.js`, `sw.js` (`SHELL`), `scheduler.js` (export helper below)
- Test: `tests/scheduler.test.mjs`

**Interfaces:**
- Produces in `scheduler.js`: `deckCounts(questions, progress, today, config = CONFIG) → { [deck]: { fresh, again, due } }` — `fresh` = no entry; `again` = due and `lastResult === 'wrong'` and not answered today; `due` = other due, not answered today.
- `today.js`: `showToday()` — chip (🔥 `currentDayStreak(stats, today, game.freezes)` with ❄️ when covered by freezes, `Lv`), `+` → Add, hero ring (answers today / `dailyGoal`, `~N min left` at 12 s per answer, `xpVsYesterday` line), **Start round** / **Continue round** (main collection scope) or "Done for today" + **Practice anyway**, grouped rows: Exam / Continue exam, Review mistakes (visible, `lastResult === 'wrong'`, `lastSeen` within 7 days, hidden when 0; scope `mistakes`), outbox note, "Review last test" link. Ring animates from the last shown value (`sessionStorage`).
- `decks.js`: `showDecks()` — Main section with NEW/AGAIN/DUE legend and a row per main deck (tap → `startRound({ kind: 'deck', id })`, "Done for today" sheet with Practice anyway when empty); More decks rows per collection → `showCollection(id)`: title, mastery bar, Round / Exam (or Continue) buttons, read-only deck list.

- [ ] **Step 1: Write failing test** `deckCounts: splits fresh, again and due and ignores today's answers`.
- [ ] **Step 2:** `node --test` → FAIL; implement `deckCounts`; → PASS.
- [ ] **Step 3:** Implement screens; Today is the boot screen; tab bar on Today and Decks.
- [ ] **Step 4: Verify in browser** (mobile, light + dark): ring and counts, start round from Today and from a deck, a fully answered deck shows Done for today and Practice anyway works with no box change, collection page Round and Exam, running-exam conflict confirm still works. Screenshots.
- [ ] **Step 5: Commit** `Today and Decks screens`

### Task 10: Progress screen

**Files:**
- Create: `screens/progress.js`
- Delete: `screens/stats.js`
- Modify: `app.js`, `sw.js` (`SHELL`)

**Interfaces:**
- Consumes: `levelFor`, `heatmap(game, today, 20)`, `ACHIEVEMENTS`, `achievementContext`, `achievementProgress`, `masteryOf`, stats.
- Produces: `showProgress()` — level card (XP bar `into/need`, streak, ❄️ freezes, ⭐ mastered), 20-week heatmap (7 rows), last-7-days XP bars, achievements grid (unlocked with date in `title`, locked greyed with "N left"), then the old stats cells and per-collection mastery boxes as grouped sections.
- `deckMasters` for the context comes from `deckMastersOf(visibleQuestions(), progress)` (Task 5).

- [ ] **Step 1:** Implement.
- [ ] **Step 2: Verify in browser:** numbers match `localStorage` state; empty state (fresh profile) renders without NaN. Screenshot.
- [ ] **Step 3: Commit** `Progress screen`

### Task 11: Exam on the new rules, restyled

**Files:**
- Modify: `screens/exam.js`

**Interfaces:**
- Consumes: `applyTestResult(..., { freezes })`, `examXp`, `recordActivity`, `checkAchievements`.
- Submit: an item counts only if `progress[id]?.lastSeen !== today` (once-a-day); counting items call `applyAnswer`. `examXp({ countingCorrect, practiceCorrect, passed, perfect })`; `recordActivity` with `answers: total`; `examsPassed`/`perfectExams` increments; subtract `freezesUsed`; level-up / goal / achievements celebrations as in rounds. Results add an "+N XP" line. Pass/fail rule and review list unchanged. Restyle test and results screens to the new look (large progress bar, option cards like rounds without colours).

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** `node --test` → PASS.
- [ ] **Step 3: Verify in browser:** answer a question in a round, then meet it in an exam the same day: its box is unchanged after submit and it earns 2 XP; pass/fail and Remove question still work. Screenshot results.
- [ ] **Step 4: Commit** `Exam: once-a-day rule, XP and new look`

### Task 12: Boot migration, docs, version bump

**Files:**
- Modify: `app.js`, `sw.js`, `README.md`, `AGENTS.md`

- [ ] **Step 1:** On boot: `game = loadGame(load(KEYS.game), progress)`; if `KEYS.game` was missing, run `checkAchievements` and save without celebrations. Also after `importProgress`.
- [ ] **Step 2:** `sw.js` `VERSION = 'v5'`; confirm `SHELL` lists every file under `screens/` plus `data.js`, `router.js`, `ui.js`, `sound.js`, `session.js`, `game.js`.
- [ ] **Step 3:** README "Using it": rounds, once-a-day rule, daily goal, streak freezes, exam mode. AGENTS.md code map: new files.
- [ ] **Step 4:** `node --test` and `node scripts/validate.mjs` → PASS.
- [ ] **Step 5: Verify in browser:** clear `quiz.game` only, reload → level reflects migrated XP and no celebration burst; offline reload (DevTools offline via SW) still loads. Final screenshots of Today, a round, Decks, Progress.
- [ ] **Step 6: Commit** `Migrate existing progress to XP; docs; SW v5`
