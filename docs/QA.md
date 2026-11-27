# QA report: STRATOFLICK

Last full run: Fri Nov 27, 2026, about 5:05 AM ET. Re-run everything with `npm run check && npm run qa:browser`.

| Gate | Result |
|---|---|
| ESLint 9 (`--max-warnings=0`) | **0 errors, 0 warnings** |
| Unit, simulation and balance tests (`npm test`, node:test) | **48 / 48 pass** (about 0.8 s) |
| Bot balance playtests | **400 seeded runs** (4 skill profiles × 100), **8 / 8 design goals met**. See [BALANCE.md](BALANCE.md) |
| Headless Chrome end-to-end (`npm run qa:browser`) | **22 / 22 pass**. Raw output: `docs/qa-browser-result.json` |
| IntelliJ IDEA inspections (Stratoflick profile, headless) | 187 → 58 → **0 real findings** (33 weak unused-export hints, each verified used). See [jetbrains/SUMMARY.md](jetbrains/SUMMARY.md) |
| Demo video | 2:42 (162.2 s, under the 3:00 limit), 1280×720, 30 fps, H.264 + AAC, −14 LUFS, captions burned in |

## Unit and simulation tests (48)
- **`tests/sim.test.mjs`: the game itself, run headless.**
  - Fixed run length.
  - Stage order and timing.
  - Collision maths.
  - The scoring and combo curve.
  - Decoy penalties: the score never goes negative.
  - Tracking accumulation.
  - Spawns always stay inside the arena.
  - The difficulty ramp.
  - Determinism: same seed plus same inputs gives an identical run.
  - The summary radar is bounded 0–100.
  - The coach tip targets the weakest skill.
- **`tests/kiosk.test.mjs`: the booth loop.**
  - Title → attract after 20 s idle.
  - Attract mode loops and never writes to the leaderboard.
  - One click from attract starts a real game.
  - An abandoned run resets after 15 s.
  - Results auto-save and reset after 30 s.
  - Mouse-only initials entry (up/down and slot selection).
  - NEXT PLAYER saves the score and resets.
  - A staff reset mid-run wipes every trace of the previous player.
  - 60 back-to-back sessions stay consistent.
- **`tests/leaderboard.test.mjs`: the offline board.**
  - Persistence across reloads.
  - Ties go to whoever got there first.
  - Initials sanitizing.
  - Daily rollover.
  - Pruning that keeps all of today's scores.
  - Corrupt or hostile storage, and a full disk (quota error), never crash the booth.
  - Placement ("#2 today").
- **`tests/share.test.mjs`: the QR stat card.**
  - Encode/decode round-trip.
  - Tampered and junk tokens are rejected.
  - The card URL resolves next to the game on any static host.
  - The generated QR is **decoded with an independent decoder (jsQR)** back to the exact card URL.
- **`tests/balance.test.mjs`: 400 bot runs.**
  - All 8 design goals.
  - Rank ladder placement per profile.
  - A regression test that the tuned config beats the frozen first draft (`docs/balance/v0-config.json`).

## Browser end-to-end checks (22, headless Chrome, real input events)
1. title screen renders with logo, three trials, call to action and today board
1. idle title falls into the self-playing attract loop after 20 s
1. a real mouse click on the attract screen starts a game with a 3-2-1 countdown
1. a real mouse click on an orb scores points (pointer -> canvas mapping)
1. FLICK trial: orbs, combo meter, floating score, HUD timer
1. TRACK trial: wisp appears and tracking accumulates
1. STORM trial: decoys and orbs mixed, lightning sky
1. run ends on time and the results screen shows score, rank, radar, stats and coach tip
1. initials typed on a real keyboard + Enter save to the board with a QR stat card
1. stat card page (what the QR opens) renders the player card on a phone
1. second-monitor board shows the new score
1. NEXT PLAYER (real click) resets to a clean title with the score on the board
1. board updates live (storage event) when another player finishes
1. instant reset: Escape mid-run returns to a fresh title in one frame
1. mute toggle (M) persists across reloads
1. leaderboard survives a reload (offline localStorage)
1. touch: a finger tap on an orb scores (tablet/touchscreen booths)
1. gamepad: A button starts a run and stick moves the crosshair (mocked Gamepad API)
1. responsive letterboxing: 16:9 stage fits 1080p, 1366x768, 4:3 and portrait phone
1. sustained use: 25 back-to-back full sessions with no leaks, errors or slowdown
1. real-time frame rate holds during the busiest trial (requestAnimationFrame loop)
1. zero console errors or uncaught page errors across every flow

The 22 checks cover real mouse clicks, a keyboard, touch taps and a mocked Gamepad API.

**Measured in that run:**
- **Soak test, 25 back-to-back full sessions:**
  - JS heap 0.8 → 1.6 MB after a forced GC.
  - DOM nodes 290 → 344. The extra nodes are the 25 new leaderboard rows.
  - The particle cap held at 600.
- **Frame rate:** 60 FPS during FLICK, measured with `requestAnimationFrame` in real time.
- **Console:** 0 console errors and 0 uncaught page errors.

## Screenshots (1280×720 unless noted), `docs/screenshots/`
| File | What it shows |
|---|---|
| 01-title.png | Title and today's board |
| 02-attract.png | Self-playing attract loop |
| 03-countdown.png | 3-2-1 countdown |
| 04-flick.png | FLICK trial |
| 05-track.png | TRACK trial |
| 06-storm.png | STORM trial |
| 07-results.png | Results, radar and coach tip |
| 08-saved-qr.png | Saved score with QR stat card |
| 09-booth-board-1080p.png | Second-monitor board (1920×1080) |
| 10-stat-card-phone.png | Phone stat card |
| 11-1080p.png | Letterboxing at 1080p |
| 12-portrait-phone.png | Portrait phone |

## Manual and video checks
- The demo video was recorded from the real game in capture mode, with the pro bot playing. The game audio is the game's own procedural Web Audio, rendered offline from the run's event log.
- Contents check:
  - No third-party logos.
  - No copyrighted music.
  - No Riot assets.
  - The narration names no third-party trademarks.
- Timing check: no silent gap is longer than 1.5 s.

## Known limits
- The QR stat card needs the game to be hosted at a public URL, such as GitHub Pages. The booth itself runs fully offline.
- Leaderboards are per browser profile by design, so booth data never leaves the machine. The second-monitor board must use the same browser profile.
