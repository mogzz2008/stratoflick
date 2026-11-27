// Booth state machine (title -> game -> results -> next player, plus the idle attract loop).
// DOM-free so the reset and idle behavior is unit-tested exactly as it runs at the booth.
import { KIOSK } from './config.js';
import { createGame, step, summarize } from './sim.js';
import { createBot } from './bot.js';

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
/** @type {import('./bot.js').ProfileName[]} */
const ATTRACT_PROFILES = ['pro', 'regular', 'pro', 'casual'];

/**
 * @typedef {'title'|'attract'|'game'|'results'} Screen
 * @typedef {{x:number, y:number, fire:boolean, active:boolean, actions:string[]}} KioskInput
 *   active = the player touched anything this frame (mouse move, key, tap, gamepad)
 */

/**
 * @param {{leaderboard: ReturnType<typeof import('./leaderboard.js').createLeaderboard>, seed?: () => number}} deps
 */
export function createKiosk(deps) {
  const seed = deps.seed || (() => (Math.random() * 2 ** 31) | 0);
  let attractN = 0;

  /**
   * @typedef {{screen: Screen, game: import('./sim.js').Game | null, idle: number, initials: {chars: string[], cursor: number},
   *   summary: import('./sim.js').Summary | null, saved: import('./leaderboard.js').AddResult | null, previewPlace: number,
   *   attractGame: import('./sim.js').Game | null, attractBot: ReturnType<typeof createBot> | null}} KioskState
   * @returns {KioskState}
   */
  const fresh = () => ({
    /** @type {Screen} */ screen: 'title',
    /** @type {import('./sim.js').Game | null} */ game: null,
    idle: 0,
    initials: { chars: ['A', 'A', 'A'], cursor: 0 },
    /** @type {import('./sim.js').Summary | null} */ summary: null,
    /** @type {import('./leaderboard.js').AddResult | null} */ saved: null,
    previewPlace: 0,
    /** @type {import('./sim.js').Game | null} */ attractGame: null,
    /** @type {ReturnType<typeof createBot> | null} */ attractBot: null,
  });

  const k = { state: fresh(), sessions: 0, resets: 0 };

  function resetForNextPlayer() {
    k.state = fresh();
    k.resets++;
  }

  function startGame() {
    k.state = { ...fresh(), screen: 'game', game: createGame({ seed: seed() }) };
    k.sessions++;
  }

  function startAttract() {
    const s = fresh();
    s.screen = 'attract';
    s.attractGame = createGame({ seed: seed() });
    s.attractBot = createBot(ATTRACT_PROFILES[attractN++ % ATTRACT_PROFILES.length], seed());
    k.state = s;
  }

  function saveScore() {
    const s = k.state;
    if (!s.summary || s.saved) return;
    s.saved = deps.leaderboard.add({ initials: s.initials.chars.join(''), score: s.summary.score, rank: s.summary.rank, accuracy: s.summary.accuracy, reactionMs: s.summary.reactionMs });
  }

  /** @param {string} a */
  function initialsAction(a) {
    const it = k.state.initials;
    const cyc = (d) => { const i = LETTERS.indexOf(it.chars[it.cursor]); it.chars[it.cursor] = LETTERS[(i + d + LETTERS.length) % LETTERS.length]; };
    if (a === 'up') cyc(1);
    else if (a === 'down') cyc(-1);
    else if (a === 'left' || a === 'back') it.cursor = Math.max(0, it.cursor - 1);
    else if (a === 'right') it.cursor = Math.min(2, it.cursor + 1);
    else if (a.startsWith('slot:')) it.cursor = Math.max(0, Math.min(2, Number(a.slice(5)) || 0));
    else if (a.startsWith('type:')) {
      const ch = a.slice(5).toUpperCase();
      if (LETTERS.includes(ch) && ch.length === 1) { it.chars[it.cursor] = ch; it.cursor = Math.min(2, it.cursor + 1); }
    } else if (a === 'confirm') saveScore();
  }

  /**
   * Advance one frame.
   * @param {number} dt
   * @param {KioskInput} input
   * @returns {{events: import('./sim.js').GameEvent[], screenChanged: boolean}}
   */
  function update(dt, input) {
    const before = k.state.screen;
    let events = [];
    const s0 = k.state;
    s0.idle = input.active || input.actions.length ? 0 : s0.idle + dt;

    if (input.actions.includes('reset')) {
      resetForNextPlayer();
      return { events, screenChanged: before !== 'title' };
    }

    const s = k.state;
    if (s.screen === 'title') {
      if (input.fire || input.actions.includes('start')) startGame();
      else if (s.idle >= KIOSK.attractAfter) startAttract();
    } else if (s.screen === 'attract') {
      if (input.fire || input.actions.includes('start')) startGame();
      else if (input.active || input.actions.length) resetForNextPlayer();
      else {
        const g = /** @type {import('./sim.js').Game} */ (s.attractGame);
        events = step(g, dt, /** @type {any} */ (s.attractBot)(g, dt));
        if (g.phase === 'over') {
          const keepIdle = s.idle;
          startAttract();
          k.state.idle = keepIdle;
        }
      }
    } else if (s.screen === 'game') {
      const g = /** @type {import('./sim.js').Game} */ (s.game);
      events = step(g, dt, input);
      if (g.phase === 'over') {
        s.screen = 'results';
        s.summary = summarize(g);
        s.previewPlace = deps.leaderboard.placeFor(s.summary.score);
        s.idle = 0;
      } else if (s.idle >= KIOSK.abandonAfter && g.phase === 'play') {
        resetForNextPlayer(); // player walked away mid-run
      }
    } else if (s.screen === 'results') {
      for (const a of input.actions) {
        if (a === 'next') { saveScore(); resetForNextPlayer(); break; }
        if (!s.saved) initialsAction(a);
        else if (a === 'start' || a === 'confirm') { resetForNextPlayer(); break; }
      }
      if (k.state === s && s.idle >= KIOSK.resultsIdle) {
        saveScore(); // the run still counts if the player walks off without confirming
        resetForNextPlayer();
      }
    }
    return { events, screenChanged: before !== k.state.screen };
  }

  return Object.assign(k, { update, resetForNextPlayer, startGame, startAttract });
}
