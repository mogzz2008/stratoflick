// All game tuning lives here so balance changes are one-file diffs that the bot playtests can measure.

export const W = 1280;
export const H = 720;
/** Playable arena (keeps targets clear of the HUD strip at the top). */
export const ARENA = { x0: 70, y0: 110, x1: W - 70, y1: H - 60 };

export const COUNTDOWN = 3;

/** Three 30-second trials; each trains one competitive skill. */
export const STAGES = [
  { id: 'flick', name: 'FLICK', skill: 'Flick aim', dur: 30, hint: 'Click the orbs. Faster = more points.' },
  { id: 'track', name: 'TRACK', skill: 'Tracking', dur: 30, hint: 'Keep your crosshair on the wisp.' },
  { id: 'storm', name: 'STORM', skill: 'Target discipline', dur: 30, hint: 'Hit blue and gold. Never red.' },
];

export const RUN_SECONDS = COUNTDOWN + STAGES.reduce((s, st) => s + st.dur, 0);

/**
 * Each [a, b] pair is interpolated from stage start (a) to stage end (b).
 * Tuned with scripts/balance.mjs (see docs/BALANCE.md for the before/after numbers).
 */
export const TUNING = {
  flick: { spawnEvery: [0.85, 0.5], radius: [54, 30], life: [2.8, 1.5], maxAlive: [2, 3], minDist: 240 },
  track: { radius: [62, 42], speed: [110, 260], turnEvery: [1.3, 0.7], popTime: [1.1, 1.3], maxAlive: [1, 2] },
  storm: {
    spawnEvery: [0.72, 0.42], radius: [48, 26], life: [2.3, 1.3], maxAlive: [3, 5],
    decoyChance: [0.22, 0.38], goldChance: 0.07, goldLife: 0.95, goldRadius: 22, decoyRadius: [44, 34], minDist: 160,
  },
  /** Targets shrink to this fraction of their spawn radius by the end of their life. */
  shrinkTo: 0.55,
};

export const SCORE = {
  hit: 170,
  /** Extra points for a hit within this fraction of the radius from the center. */
  bullseyeFrac: 0.35,
  bullseye: 50,
  /** Up to this much extra for hitting instantly, falling linearly to 0 at the end of the target's life. */
  speedBonus: 90,
  trackPerSec: 300,
  trackPop: 250,
  gold: 450,
  decoyPenalty: 300,
  /** Combo grows by one multiplier step every `comboStep` consecutive hits, capped at `maxMult`. */
  comboStep: 8,
  maxMult: 3,
  /** Tracking: how long you may be off the wisp before the combo breaks. */
  trackGrace: 0.6,
  /** Tracking hitbox as a multiple of the drawn wisp radius (forgiving, like a soft aim assist). */
  trackHitbox: 1.35,
};

/** Rank titles, lowest first. Score cut-offs come from the 100-run bot playtest percentiles. */
export const RANKS = [
  { min: 0, title: 'DRIZZLE' },
  { min: 10000, title: 'GUST' },
  { min: 20000, title: 'GALE' },
  { min: 35000, title: 'TEMPEST' },
  { min: 60000, title: 'STORMBREAKER' },
  { min: 85000, title: 'SKYBOUND' },
];

export const KIOSK = {
  /** Title screen goes to the attract loop after this many idle seconds. */
  attractAfter: 20,
  /** Results / initials auto-save and reset for the next player after this many idle seconds. */
  resultsIdle: 30,
  /** A run abandoned mid-game (nobody touching anything) resets after this many seconds. */
  abandonAfter: 15,
  boardSize: 10,
};
