# Quiz

A personal memorization quiz in the spirit of Bom Condutor: take 30-question tests
over and over until you've mastered the pool. Questions live in `questions.json`;
progress stays on each device. Leitner boxes decide what comes up next.

Live at **https://jbarao04.github.io/quiz/**

- Plain HTML/CSS/JS, no build step, no dependencies. Works offline. Installable on iPhone.
- `+ Add question` sends a rough note to this repo as a GitHub Issue. A coding agent
  later turns it into proper questions (see [AGENTS.md](AGENTS.md)).

## Enable GitHub Pages

1. Open the repo on GitHub → **Settings** → **Pages**.
2. Under **Build and deployment**, set **Source** to *Deploy from a branch*.
3. Pick branch **main** and folder **/ (root)**, then **Save**.
4. After a minute the site is live at `https://jbarao04.github.io/quiz/`.
   Every push to `main` redeploys it.

## Install on iPhone

1. Open `https://jbarao04.github.io/quiz/` in **Safari** (it must be Safari).
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Open it from the home screen icon. It runs full screen and works offline.

The installed app has its own storage, separate from Safari. Enter the token
(below) inside the installed app, not in a Safari tab.

On Windows, open the site in Edge or Chrome. You can install it from the
address bar's *Install app* icon or just bookmark it.

## Create the GitHub token (once per device)

The app needs a token only to send notes and removal requests as Issues. Tests
work without one, and notes are queued until a token is set.

1. On GitHub: your avatar → **Settings** → **Developer settings** →
   **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
   (Direct link: https://github.com/settings/personal-access-tokens/new)
2. **Token name**: e.g. `quiz-iphone`. **Expiration**: your choice (up to 1 year,
   or no expiration). When it expires, make a new one and paste it in Settings.
3. **Resource owner**: `jbarao04`.
4. **Repository access**: *Only select repositories* → pick **quiz**.
5. **Permissions** → **Repository permissions** → **Issues**: *Read and write*.
   (*Metadata: Read-only* is added automatically. Leave everything else at *No access*.)
6. **Generate token** and copy it (`github_pat_…`).
7. In the app: ⚙️ **Settings** → paste into **GitHub token** → **Save** → **Test token**.

The token is stored only in that device's `localStorage`. It is never committed
and is sent only to `api.github.com`. Use a separate token per device so you can
revoke one without touching the other.

## Using it

- **Today** is the home tab. **Start round** asks which collection, then gives a
  short round with instant feedback: right answers move on by themselves, misses
  come back at the end of the round. Tabs: **Today**, **Decks**, **Progress**, **Settings**.
- **One session at a time:** a round or an exam. Starting another one asks to
  discard the one in progress.
- **No daily limit:** each round puts due questions first and fills the rest with
  new ones, so you can keep playing until you've seen every question today.
- **Once a day:** a question's box only changes the first time you answer it each
  day. Answer it again (Practice anyway) and you get a little practice XP, no box change.
- **XP and levels:** every correct answer earns XP (more for hard ones, combos and
  criticals). The **daily goal** is 100 answers; finishing a round or submitting an exam keeps your day
  streak, and 7 goal days in a row earn a **streak freeze**, which covers a missed day.
- **Collections:** **Transformers & LLMs**, **Quotes**, **Paintings** (13 movements
  × 3 painters × 3 paintings), **Geography** (capitals and flags), **History** (dates),
  **Numbers** (worth knowing) and **Unsorted** (older math, probability, classic ML
  and RL questions, to be split into Math and RL). None is the default.
- **Decks** lists the collections; each opens a page with Round, Exam and its decks.
  Every collection works the same way; tap a deck to study it on its own. Painting
  images load from Wikimedia and are cached on the device after the first view.
  Tap an image to see it full screen.
- **Exam mode** (the **Exam** row, which asks which collection; 30 questions): no feedback while answering, go back
  and change answers freely, then **Submit**. A test in progress is saved after
  every answer. **Passed** means at most 3 wrong (scaled down for smaller tests).
  The once-a-day rule applies, and an exam earns XP too.
- Right answer: the question moves up one box. Wrong: back to box 1. Box intervals
  are 0, 1, 3, 7 and 21 days. Box 5 counts as *mastered*.
- **Remove question** on the results screen hides it on this device and files a
  `remove-question` issue so it gets deleted from `questions.json`.
- **Settings → Export / Import progress** makes a JSON backup. Progress is
  per device on purpose; it isn't synced.
- Desktop keys: `1`–`4` answer, `Enter` continue/next/submit, `←` `→` move in an exam.

## Adding questions

Tap **+ Add question**, write a rough note ("the GELU formula"), **Send**. Then ask
a coding agent to *"process the question inbox"*. [AGENTS.md](AGENTS.md) has the
exact steps. To edit by hand, change `questions.json`, bump `lastId` for new
ids, and run:

```sh
node scripts/validate.mjs
```

## Development

```sh
node --test                  # scheduler and stats unit tests
node scripts/validate.mjs    # check questions.json
npx serve .                  # or any static server, then open the printed URL
```

Tunables (test size, new-question cap, box intervals, pass threshold) are in
`config.js`. KaTeX 0.19.1 is vendored in `vendor/katex/` (MIT license), with
woff2 fonts only, which every current browser supports.
