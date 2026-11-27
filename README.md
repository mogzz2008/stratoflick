# STRATOFLICK

**A 90-second sky-arena aim trial for esports event booths.** Three 30-second trials train three real competitive skills: **FLICK** (snap aim), **TRACK** (tracking a moving target) and **STORM** (target discipline under pressure). A local leaderboard works with no Wi-Fi, and every player leaves with a QR stat card.

Built for **Cloud9 x JetBrains: Sky's The Limit Hackathon 2026, Category 3 (Event Mini Game)**, using **IntelliJ IDEA**.

- **Play:** `https://<your-github-user>.github.io/stratoflick/` (static site, no login, no backend)
- **Booth leaderboard (second monitor):** `.../stratoflick/board.html`
- **Demo video:** `docs/demo/demo.mp4` (2:42, narrated, captions burned in)
- **How we built it (JetBrains + AI workflow story):** [`docs/AI_WORKFLOW_STORY.md`](docs/AI_WORKFLOW_STORY.md)

![Title screen](docs/screenshots/01-title.png)

## How to play (it takes 3 seconds to learn)
1. Click anywhere to play. A 3-2-1 countdown starts.
2. **FLICK (30 s):** click the blue orbs. Faster hits and bullseyes score more. Every 8 clean hits raises your combo multiplier (up to x3).
3. **TRACK (30 s):** keep your crosshair on the wisp to drain it. It speeds up and changes direction.
4. **STORM (30 s):** hit blue orbs and rare gold stars. **Never hit red storm cells**: each one costs 300 points and your streak.
5. See your score, rank (DRIZZLE → SKYBOUND), a 4-axis skill radar and a coaching tip aimed at your weakest skill. Enter 3 initials and scan the QR code for your stat card.

Controls: **mouse**, **touch**, **gamepad** (left stick + A), or keyboard for menus. **M** mutes. **F** toggles fullscreen.

| | |
|---|---|
| ![Flick](docs/screenshots/04-flick.png) | ![Track](docs/screenshots/05-track.png) |
| ![Storm](docs/screenshots/06-storm.png) | ![Results](docs/screenshots/07-results.png) |
| ![Saved with QR](docs/screenshots/08-saved-qr.png) | ![Booth board](docs/screenshots/09-booth-board-1080p.png) |

## Why it works at a booth
- **Short, fixed session.** Every run is 93 s of gameplay. With results and initials, one fan takes under 2.5 minutes, so the line keeps moving.
- **No tutorial.** One sentence per trial appears on screen as the trial starts.
- **Resets itself.**
  - Results auto-save and return to the title after 30 s idle.
  - A run abandoned mid-game resets after 15 s with no input.
  - After 20 s on the title screen, the **attract loop** starts: a bot plays live demo runs while today's top scores show.
- **Staff controls.**
  - `Esc` or `Shift+R`: instant reset from anywhere.
  - Hold the top-right corner for 3 s: reset on touch-only kiosks.
  - `Shift+X` pressed twice: clear today's board.
- **Offline leaderboard.**
  - Scores live in `localStorage` on the booth PC, with today and all-time views. The day rolls over at local midnight.
  - Open `board.html` on a second monitor from the same browser profile. It updates live through `storage` events and a `BroadcastChannel`.
- **QR stat card.** The run summary is packed into the URL fragment of `card.html`, so no server is involved. The phone needs internet to open the hosted page; the booth does not.
- **Resilient.**
  - Corrupt storage and a full disk are handled without crashing.
  - Effects are capped at 600 particles.
  - A 25-session soak test showed no leaks.

### Recommended booth setup
```bash
# Chrome in kiosk mode on the booth PC (works offline once the page has been opened once,
# or serve the repo locally with `npm run serve`):
google-chrome --kiosk --autoplay-policy=no-user-gesture-required http://localhost:8080/
# Second monitor:
google-chrome --new-window http://localhost:8080/board.html
```

## Original IP
All names, lore, art and audio are original. Visuals are drawn in code on Canvas 2D. Every sound and the music loop are synthesized at runtime with Web Audio, so there are no audio files and no licensing. Nothing comes from Riot Games titles, and no team logos are used. STRATOFLICK is an independent fan project and is not affiliated with or endorsed by Cloud9 or JetBrains. The only third-party code is `public/vendor/qrcode.js` (qrcode-generator, MIT).

## Architecture
Plain ES modules with no bundler and no runtime dependencies, so it deploys as static files.

| Module | Role |
|---|---|
| `public/src/sim.js` | Pure, seeded game simulation: spawning, collision, scoring, combo, difficulty curve, summary, coaching tip. It has no DOM, so Node tests and bots run the exact game code. |
| `public/src/config.js` | Every tuning number in one file. Balance changes are one-file diffs. |
| `public/src/bot.js` | Human-like simulated players (reaction delay, aim error, hand speed, impulsiveness). They power the attract loop and the balance tests. |
| `public/src/kiosk.js` | DOM-free booth state machine: title, attract, game, results, next player, idle timers. |
| `public/src/leaderboard.js` | Offline board: sorting, ties, daily rollover, pruning, corrupt-storage safety. |
| `public/src/render.js`, `fx.js` | Canvas renderer and "juice": particles, shockwaves, hitstop, screen shake, combo call-outs, speed streaks, lightning. |
| `public/src/audio.js` | Procedural SFX and adaptive music (tempo rises each trial). It can render offline, which is how the demo video gets real game audio. |
| `public/src/main.js` | Browser shell: input (mouse, touch, gamepad, keys), 16:9 letterboxing, DOM overlays, capture hooks for QA. |
| `public/board.html`, `card.html` | Second-monitor leaderboard and the phone stat card. |

## JetBrains tools used
- **IntelliJ IDEA 2026.3 (Ultimate)** is the project IDE. The committed `.idea/` folder includes:
  - the module (`stratoflick.iml`), with source and test roots
  - the **Stratoflick inspection profile**
  - the project code style
  - the ESLint integration
  - five **run configurations**: Play locally, Unit + balance tests, ESLint, Balance report, Browser QA
- **IntelliJ code inspections, run headless:**
  - `inspect.sh` ran three passes over `public/`. Findings in our code went from **187 → 58 → 0 real findings**.
  - The final pass used a fresh IDE cache. Its 33 remaining weak "unused export" hints were each verified as used.
  - Reports: [`docs/jetbrains/`](docs/jetbrains/) and [`docs/jetbrains/SUMMARY.md`](docs/jetbrains/SUMMARY.md).

```bash
idea/bin/inspect.sh "$PWD" "$PWD/.idea/inspectionProfiles/Stratoflick.xml" out/ -v1 -d "$PWD/public"
node scripts/inspection-summary.mjs
```

## Develop and test
```bash
npm ci
npm run serve        # http://localhost:8080
npm run lint         # ESLint 9, --max-warnings=0
npm test             # 48 tests: sim, kiosk, leaderboard, QR/share, plus 400 seeded bot playtests vs 8 balance goals
npm run balance      # print the bot playtest report (baseline vs current)
npm run qa:browser   # 22 end-to-end checks in headless Chrome; writes docs/screenshots/
```
URL flags: `?debug` (FPS overlay), `?seed=N` (reproducible runs), `?bot=pro` (bot plays real games), `?capture` (frame-stepped for QA and video).

Demo video pipeline: `node video/record.mjs && node video/stills.mjs && node video/build.mjs`. It needs ffmpeg and `edge-tts`.

## License
MIT. See [LICENSE](LICENSE).
