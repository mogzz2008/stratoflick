# AI-Powered Workflow Story: how STRATOFLICK was built with IntelliJ IDEA and an AI coding agent

*Bonus entry for "Best AI-Powered Workflow Story" (Cloud9 x JetBrains: Sky's The Limit Hackathon 2026).*

Everything here is true and can be checked in this repo. The numbers come from files you can open: the git history, `docs/jetbrains/*` (IntelliJ's own XML reports) and `docs/balance/*` (bot playtest reports).

## The setup
- **Builder:** one developer working with an **AI coding agent**. The agent wrote and edited the code, ran every tool and read every report. The developer set the goals and reviewed the results.
- **JetBrains tooling:** **IntelliJ IDEA 2026.3 Ultimate**.
  - The project, inspection profile, code style, ESLint integration and 5 run configurations are committed in `.idea/`.
  - IntelliJ's **code inspections ran headless** (`bin/inspect.sh`) as a quality gate between AI coding passes. The agent works in a terminal, so we used the IDE's real analysis engine from the command line: the same inspections a human sees in the editor.
- **No backend, no bundler.** Plain ES modules, so the agent and the IDE look at exactly the code that ships.

## Workflow, step by step

### 1. Rules first, code second
- The agent read the official rules and the Category 3 brief before writing any code. It turned them into acceptance criteria:
  - a complete start → play → score loop
  - under 3 minutes
  - no tutorial
  - clean reset between players
  - a local leaderboard that works without Wi-Fi
  - an esports skill trained for real
  - original IP only
- It also checked the video rules: under 3 minutes, no copyrighted music. That is why every sound in the game is synthesized, and so is the music in the demo.

### 2. Architecture designed for AI + tests
- The single most useful decision: **the game is a pure, seeded simulation** (`sim.js`) with no DOM.
- The browser, the attract-mode demo, the unit tests and the balance bots all call the same `step(game, dt, input)`.
- So the agent could prove things about the *real* game in milliseconds instead of eyeballing a browser.
  - Example: "a run ends at exactly 93 s", "a decoy breaks the combo", "spawns never leave the arena".

### 3. AI playtesting: 400 bot runs per balance change
The agent wrote `bot.js`: simulated players with human limits.

| Limit | What it models |
|---|---|
| Reaction delay | Time before the player notices a target |
| Gaussian aim error | How far off the click lands |
| Hand-speed smoothing | How fast the crosshair can travel |
| Tracking lag | Chasing a moving target from behind |
| Impulsiveness | Clicking red storm cells anyway |

- There are four presets: novice, casual, regular and pro.
- `scripts/balance-lib.mjs` plays **100 seeded runs per profile** and checks **8 design goals**. Each goal is also a unit test (`tests/balance.test.mjs`), so a bad tuning change fails CI.
- The first-draft tuning is frozen in `docs/balance/v0-config.json`. You can re-run the before/after comparison yourself with `npm run balance`.

| Design goal | First draft | Tuned | How the agent fixed it |
|---|---|---|---|
| First-timer median vs. pro median | **6.5%** ❌ | **15.4%** ✅ | Combo cap x8 → x3 (step 5 → 8); base hit 100 → 170; speed bonus 120 → 90 |
| Novice time on target in TRACK | **5.7%** ❌ | **19.3%** ✅ | Wisp hitbox 1.35× its drawn radius (soft assist); slower start speed (170 → 110 px/s); bigger wisps |
| Pro score spread (luck), CV | **0.24** ❌ | **0.096** ✅ | Shorter combo snowball, so one lucky streak no longer decides a run |
| Each trial ≥ 20% of a regular's score | **52 / 10 / 38%** ❌ | **37 / 37 / 27%** ✅ | TRACK points per second 160 → 300 and pop bonus 200 → 250 |
| Skill ordering novice < casual < regular < pro | ✅ | ✅ (12.7k < 23.4k < 45.0k < 82.6k) | Kept |
| Run fits a booth slot | ✅ 93 s | ✅ 93 s | Kept |
| **Goals passing** | **4 / 8** | **8 / 8** | A few tuning iterations; one 400-run report takes seconds |

- **Honesty rule we set for the agent:** tune the *game*, never the *bots*. The bot profiles were frozen before the first measurement.
- The rank ladder (DRIZZLE → SKYBOUND) was then set from the measured medians. A first-timer lands in GUST and a pro in STORMBREAKER or SKYBOUND.

### 4. IntelliJ IDEA as the AI's code reviewer (3 inspection passes)
- AI-written JavaScript tends to "work" while leaving the type contracts implicit. IntelliJ's inspections are very good at exactly that.
- The agent ran `inspect.sh` with the committed `Stratoflick` profile, fixed everything real, and ran it again.

| Pass | Findings in our code | Main categories |
|---|---|---|
| 1 (`docs/jetbrains/inspection-pass1/`) | **187** | 104 unresolved references · 29 unused-global hints · 27 JSDoc/signature mismatches · 9 duplicated DOM lookups · 6 call-signature mismatches · 2 type mismatches · 2 ignored promises · grammar and CSS |
| 2 (`inspection-pass2/`) | **58** | Leftover type contracts in `main.js` and JSDoc on `step()` / `orbPoints()` / `kiosk.update()` |
| Final (`inspection-final/`) | **0 real** | 33 weak "unused global symbol" hints. A script searched for each one, and every symbol is in use (headless runs scoped with `-d public` don't see the importers). See `docs/jetbrains/SUMMARY.md`. |

**What IntelliJ actually caught:**
1. **A real documentation bug.**
   * The JSDoc for `playRun()` listed the parameters as `(act, g, ...)`, but the function is `playRun(g, act, stepFn)`.
   * Any developer who trusted the docs would have passed arguments in the wrong order. `JSCommentMatchesSignature` flagged it.
2. **Implicit game-state contracts.**
   * `@typedef {ReturnType<typeof createGame>}` gave the IDE nothing to resolve, which produced 104 "unresolved variable" warnings.
   * The agent wrote explicit `Game`, `RunStats`, `Summary`, `Skills`, `Fx`, `Particle`, `Entry`, `AddResult`, `CardData` and `KioskState` typedefs.
   * Every field of the 60 FPS loop's state is now documented and checked.
3. **Call-signature mismatches (6).** Some calls didn't match their declared types, mainly bot profiles passed around as loose objects and strings. The fix was explicit `BotProfile` and `ProfileName` types.
4. **Ignored promises.**
   * `AudioContext.resume()` and `document.exitFullscreen()` could reject unhandled.
   * Both now catch, which matters on a kiosk where autoplay policies differ.
5. **Duplicated DOM queries.** IntelliJ flagged 9 repeated `querySelector` lookups (`JSJQueryEfficiency`). All DOM nodes now live in a single cached `ui` table.
6. **Grammar and CSS.** Grazie wanted consistent US English. A CSS font stack had no generic fallback.

**A lesson worth sharing.**
- Our first "final" run reported findings we had already fixed: IntelliJ's headless runner had reused a stale index.
- Re-running with a **fresh system directory** (`IDEA_PROPERTIES` pointing `idea.system.path` at a new folder) gave the true result.
- If you put `inspect.sh` in a pipeline, give it a clean cache.

### 5. QA the agent could not fake
- **48 unit and simulation tests** cover the game loop, collision, scoring, the difficulty curve, kiosk reset, leaderboard persistence, the QR round-trip and the balance goals.
  - The QR test decodes the generated code with an *independent* decoder (`jsQR`).
- **22 headless-Chrome end-to-end checks** with real mouse clicks, keyboard, touch taps and a mocked gamepad. They cover:
  - responsive letterboxing on 4 screen sizes
  - live second-monitor updates
  - a **25-session soak test** (JS heap 0.8 → 1.6 MB, DOM nodes stable)
  - 60 FPS in the busiest trial
  - zero console errors
- **ESLint 9 with `--max-warnings=0`.**

### 6. The demo video is the real game
- `video/record.mjs` steps the real game frame by frame in capture mode, with the pro bot playing, and logs every game event.
- `video/build.mjs` then renders the **game's own procedural audio offline** (an `OfflineAudioContext` running the same `audio.js`) from that event log, ducks it under TTS narration, burns in captions and checks that the cut is under 3 minutes.
- Re-recording after a code change takes one command.

## What we'd tell another team
1. **Make the core simulation pure and seeded.** It is what lets an AI agent test the game itself instead of guessing.
2. **Turn design intent into numbers.** "Fun for first-timers" became "novice median ≥ 15% of pro median". Then let bots measure it on every change.
3. **Use IntelliJ inspections as the reviewer between AI passes.** They catch the contract drift that tests don't, such as wrong JSDoc, unresolved shapes and ignored promises. They also run headless, so an agent can use them.

## Timeline (Fri Nov 27, 2026, ET)
| Time | Step |
|---|---|
| 3:50 AM | Rules and Category 3 brief read and turned into acceptance criteria |
| 3:53 AM | First-draft tuning measured: 4/8 balance goals passing (`docs/balance/v0-report.md`) |
| 3:54–4:30 AM | Tuned to 8/8 while the kiosk loop, board and juice were built |
| 4:30 AM | First commit: playable game, kiosk loop, offline board, tests |
| 4:30–4:47 AM | IntelliJ passes 1 and 2, with fixes committed after each (`git log`) |
| ~4:55 AM | Final inspection pass |
| ~5:00 AM | 22/22 browser QA passing; demo recorded and edited |
