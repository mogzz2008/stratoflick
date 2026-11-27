// Pure, DOM-free game simulation. The browser, the attract-mode bot and the Node tests all drive this same code.
import { ARENA, COUNTDOWN, RANKS, SCORE, STAGES, TUNING } from './config.js';
import { mulberry32, range } from './rng.js';

/**
 * @typedef {'orb'|'wisp'|'decoy'|'gold'} TargetKind
 * @typedef {{id:number, kind:TargetKind, x:number, y:number, r0:number, r:number, born:number, life:number,
 *   vx:number, vy:number, turnIn:number, hp:number, popTime:number, spawnDist:number}} Target
 * @typedef {{x:number, y:number, fire:boolean}} Input pointer position in arena pixels; fire = pressed this frame
 * @typedef {{type:string, x?:number, y?:number, pts?:number, mult?:number, bullseye?:boolean, stage?:number, kind?:TargetKind}} GameEvent
 */

/** Linear interpolation. */
export const lerp = (a, b, t) => a + (b - a) * t;
/** Interpolate a [start, end] tuning pair at progress t (0..1), eased so pressure ramps late. */
export const tune = (pair, t) => lerp(pair[0], pair[1], t * t * (3 - 2 * t));

/** Circle hit test. */
export const inCircle = (px, py, cx, cy, r) => (px - cx) ** 2 + (py - cy) ** 2 <= r * r;

/** Combo multiplier for a given streak. */
export const multFor = (combo) => Math.min(SCORE.maxMult, 1 + Math.floor(combo / SCORE.comboStep));

/**
 * Points for clicking an orb.
 * @param {number} age seconds since spawn
 * @param {number} life seconds the target lives
 * @param {number} distFrac hit distance / radius
 */
export function orbPoints(age, life, distFrac) {
  const speed = Math.max(0, 1 - age / life) * SCORE.speedBonus;
  const bull = distFrac <= SCORE.bullseyeFrac ? SCORE.bullseye : 0;
  return Math.round(SCORE.hit + speed + bull);
}

/**
 * @typedef {{shots:number, hits:number, misses:number, bullseyes:number, expired:number,
 *   decoysSpawned:number, decoyHits:number, goldSpawned:number, goldHits:number,
 *   reactions:number[], flickSpeeds:number[], trackOn:number, trackTotal:number, pops:number, stageScores:number[]}} RunStats
 * @typedef {{seed:number, rnd:() => number, phase:'countdown'|'play'|'over', t:number, countdown:number, stageIdx:number,
 *   stageT:number, score:number, combo:number, bestCombo:number, offTarget:number, spawnIn:number, nextId:number,
 *   targets:Target[], pointer:{x:number, y:number}, stats:RunStats}} Game
 * @typedef {{flick:number, tracking:number, reaction:number, discipline:number}} Skills
 * @typedef {{score:number, rank:string, accuracy:number, reactionMs:number, trackingPct:number, disciplinePct:number,
 *   bestCombo:number, hits:number, bullseyes:number, goldHits:number, stageScores:number[], skills:Skills}} Summary
 */

/**
 * @param {{seed?:number}} [opts]
 * @returns {Game}
 */
export function createGame(opts = {}) {
  const seed = opts.seed ?? (Date.now() & 0x7fffffff);
  return {
    seed,
    rnd: mulberry32(seed),
    phase: /** @type {'countdown'|'play'|'over'} */ ('countdown'), // countdown -> play -> over
    t: 0, // seconds since createGame
    countdown: COUNTDOWN,
    stageIdx: 0,
    stageT: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    offTarget: 0,
    spawnIn: 0.3,
    nextId: 1,
    /** @type {Target[]} */
    targets: [],
    pointer: { x: (ARENA.x0 + ARENA.x1) / 2, y: (ARENA.y0 + ARENA.y1) / 2 },
    stats: {
      shots: 0, hits: 0, misses: 0, bullseyes: 0, expired: 0,
      decoysSpawned: 0, decoyHits: 0, goldSpawned: 0, goldHits: 0,
      /** seconds from spawn to hit, orbs only */
      reactions: /** @type {number[]} */ ([]),
      /** pixels traveled by the crosshair per flick, divided by time */
      flickSpeeds: /** @type {number[]} */ ([]),
      trackOn: 0, trackTotal: 0, pops: 0,
      stageScores: [0, 0, 0],
    },
  };
}

export const stage = (g) => STAGES[g.stageIdx];
export const stageProgress = (g) => Math.min(1, g.stageT / STAGES[g.stageIdx].dur);
export const timeLeft = (g) => (g.phase === 'countdown' ? STAGES.reduce((s, st) => s + st.dur, 0)
  : STAGES.slice(g.stageIdx).reduce((s, st) => s + st.dur, 0) - g.stageT);

function addScore(g, pts) {
  g.score = Math.max(0, g.score + pts);
  g.stats.stageScores[g.stageIdx] += pts;
}

function bumpCombo(g, events) {
  const before = multFor(g.combo);
  g.combo += 1;
  if (g.combo > g.bestCombo) g.bestCombo = g.combo;
  const after = multFor(g.combo);
  if (after > before) events.push({ type: 'combo', mult: after, x: g.pointer.x, y: g.pointer.y });
}

/** Pick a spawn point inside the arena that is far enough from the crosshair and doesn't overlap live targets. */
function spawnPoint(g, r, minDist) {
  let best = null;
  let bestScore = -1;
  for (let i = 0; i < 24; i++) {
    const x = range(g.rnd, ARENA.x0 + r, ARENA.x1 - r);
    const y = range(g.rnd, ARENA.y0 + r, ARENA.y1 - r);
    const dp = Math.hypot(x - g.pointer.x, y - g.pointer.y);
    let clear = Infinity;
    for (const o of g.targets) clear = Math.min(clear, Math.hypot(x - o.x, y - o.y) - o.r0 - r);
    if (dp >= minDist && clear > 12) return { x, y, dp };
    const s = Math.min(dp, minDist) + Math.min(clear, 200);
    if (s > bestScore) { bestScore = s; best = { x, y, dp }; }
  }
  return best;
}

/** @returns {Target} */
function makeTarget(g, kind, r, life, minDist) {
  const p = spawnPoint(g, r, minDist);
  const ang = range(g.rnd, 0, Math.PI * 2);
  return { id: g.nextId++, kind, x: p.x, y: p.y, r0: r, r, born: g.t, life, vx: Math.cos(ang), vy: Math.sin(ang), turnIn: 0, hp: 0, popTime: 0, spawnDist: p.dp };
}

function spawn(g, events) {
  const p = stageProgress(g);
  const id = stage(g).id;
  if (id === 'flick') {
    const T = TUNING.flick;
    if (g.targets.length >= Math.round(tune(T.maxAlive, p))) return;
    g.targets.push(makeTarget(g, 'orb', tune(T.radius, p), tune(T.life, p), T.minDist));
    g.spawnIn = tune(T.spawnEvery, p);
  } else if (id === 'track') {
    const T = TUNING.track;
    if (g.targets.length >= Math.round(tune(T.maxAlive, p))) { g.spawnIn = 0.2; return; }
    const w = makeTarget(g, 'wisp', tune(T.radius, p), Infinity, 200);
    w.popTime = tune(T.popTime, p);
    g.targets.push(w);
    g.spawnIn = 0.35;
  } else {
    const T = TUNING.storm;
    if (g.targets.length >= Math.round(tune(T.maxAlive, p))) { g.spawnIn = 0.1; return; }
    const roll = g.rnd();
    let t;
    if (roll < T.goldChance) {
      t = makeTarget(g, 'gold', T.goldRadius, T.goldLife, T.minDist);
      g.stats.goldSpawned++;
    } else if (roll < T.goldChance + tune(T.decoyChance, p)) {
      t = makeTarget(g, 'decoy', tune(T.decoyRadius, p), tune(T.life, p) * 1.15, 0);
      g.stats.decoysSpawned++;
    } else {
      t = makeTarget(g, 'orb', tune(T.radius, p), tune(T.life, p), T.minDist);
    }
    g.targets.push(t);
    g.spawnIn = tune(T.spawnEvery, p);
  }
  events.push({ type: 'spawn', kind: g.targets[g.targets.length - 1].kind });
}

function moveWisp(g, w, dt) {
  const p = stageProgress(g);
  const T = TUNING.track;
  w.turnIn -= dt;
  if (w.turnIn <= 0) {
    const ang = Math.atan2(w.vy, w.vx) + range(g.rnd, -2.2, 2.2);
    w.vx = Math.cos(ang); w.vy = Math.sin(ang);
    w.turnIn = tune(T.turnEvery, p) * range(g.rnd, 0.6, 1.4);
  }
  const sp = tune(T.speed, p);
  w.x += w.vx * sp * dt; w.y += w.vy * sp * dt;
  if (w.x < ARENA.x0 + w.r) { w.x = ARENA.x0 + w.r; w.vx = Math.abs(w.vx); }
  if (w.x > ARENA.x1 - w.r) { w.x = ARENA.x1 - w.r; w.vx = -Math.abs(w.vx); }
  if (w.y < ARENA.y0 + w.r) { w.y = ARENA.y0 + w.r; w.vy = Math.abs(w.vy); }
  if (w.y > ARENA.y1 - w.r) { w.y = ARENA.y1 - w.r; w.vy = -Math.abs(w.vy); }
}

function handleClick(g, x, y, events) {
  g.stats.shots++;
  // Topmost (newest) target wins when they overlap.
  for (let i = g.targets.length - 1; i >= 0; i--) {
    const o = g.targets[i];
    if (o.kind === 'wisp' || !inCircle(x, y, o.x, o.y, o.r)) continue;
    g.targets.splice(i, 1);
    const age = g.t - o.born;
    if (o.kind === 'decoy') {
      g.stats.decoyHits++;
      g.combo = 0;
      addScore(g, -SCORE.decoyPenalty);
      events.push({ type: 'decoy', x: o.x, y: o.y, pts: -SCORE.decoyPenalty });
      return;
    }
    g.stats.hits++;
    bumpCombo(g, events);
    const mult = multFor(g.combo);
    const frac = Math.hypot(x - o.x, y - o.y) / o.r;
    const bull = frac <= SCORE.bullseyeFrac;
    if (bull) g.stats.bullseyes++;
    let pts;
    if (o.kind === 'gold') {
      g.stats.goldHits++;
      pts = SCORE.gold * mult;
    } else {
      pts = orbPoints(age, o.life, frac) * mult;
      g.stats.reactions.push(age);
      if (age > 0.05) g.stats.flickSpeeds.push(o.spawnDist / age);
    }
    addScore(g, pts);
    events.push({ type: o.kind === 'gold' ? 'gold' : 'hit', x: o.x, y: o.y, pts, mult, bullseye: bull });
    return;
  }
  if (stage(g).id === 'track') return; // clicking is harmless while tracking
  g.stats.misses++;
  if (g.combo > 0) events.push({ type: 'break', x, y });
  g.combo = 0;
  events.push({ type: 'miss', x, y });
}

/**
 * Advance the simulation.
 * @param {Game} g
 * @param {number} dt seconds
 * @param {Input} input
 * @returns {GameEvent[]}
 */
export function step(g, dt, input) {
  /** @type {GameEvent[]} */
  const events = [];
  if (g.phase === 'over') return events;
  g.t += dt;
  g.pointer.x = input.x; g.pointer.y = input.y;

  if (g.phase === 'countdown') {
    const before = Math.ceil(g.countdown);
    g.countdown -= dt;
    if (Math.ceil(g.countdown) !== before && g.countdown > 0) events.push({ type: 'tick', pts: Math.ceil(g.countdown) });
    if (g.countdown <= 0) {
      g.phase = 'play';
      events.push({ type: 'stage', stage: 0 });
    }
    return events;
  }

  const leftBefore = Math.ceil(stage(g).dur - g.stageT);
  g.stageT += dt;
  const leftNow = Math.ceil(stage(g).dur - g.stageT);
  if (leftNow !== leftBefore && leftNow <= 5 && leftNow > 0) events.push({ type: 'warn', pts: leftNow });
  if (g.stageT >= stage(g).dur) {
    g.stats.expired += g.targets.filter((o) => o.kind === 'orb').length;
    g.targets = [];
    if (g.stageIdx === STAGES.length - 1) {
      g.phase = 'over';
      events.push({ type: 'end' });
      return events;
    }
    g.stageIdx++;
    g.stageT = 0;
    g.spawnIn = 0.6;
    g.offTarget = 0;
    events.push({ type: 'stage', stage: g.stageIdx });
    return events;
  }

  if (input.fire) handleClick(g, input.x, input.y, events);

  // Age, shrink, move and expire targets.
  const isTrack = stage(g).id === 'track';
  let onAny = false;
  for (let i = g.targets.length - 1; i >= 0; i--) {
    const o = g.targets[i];
    if (o.kind === 'wisp') {
      moveWisp(g, o, dt);
      g.stats.trackTotal += dt;
      if (inCircle(input.x, input.y, o.x, o.y, o.r * SCORE.trackHitbox)) {
        onAny = true;
        g.stats.trackOn += dt;
        o.hp += dt;
        addScore(g, SCORE.trackPerSec * dt * multFor(g.combo));
        if (o.hp >= o.popTime) {
          g.targets.splice(i, 1);
          g.stats.pops++;
          bumpCombo(g, events);
          const pts = SCORE.trackPop * multFor(g.combo);
          addScore(g, pts);
          events.push({ type: 'pop', x: o.x, y: o.y, pts, mult: multFor(g.combo) });
        }
      }
      continue;
    }
    const age = g.t - o.born;
    o.r = o.r0 * lerp(1, TUNING.shrinkTo, Math.min(1, age / o.life));
    if (age >= o.life) {
      g.targets.splice(i, 1);
      if (o.kind === 'orb') {
        g.stats.expired++;
        if (g.combo > 0) events.push({ type: 'break', x: o.x, y: o.y });
        g.combo = 0;
        events.push({ type: 'expire', x: o.x, y: o.y });
      } else if (o.kind === 'decoy') {
        events.push({ type: 'dodged', x: o.x, y: o.y });
      }
    }
  }
  if (isTrack && g.targets.length) {
    g.offTarget = onAny ? 0 : g.offTarget + dt;
    if (g.offTarget > SCORE.trackGrace && g.combo > 0) { g.combo = 0; events.push({ type: 'break', x: input.x, y: input.y }); }
  }

  g.spawnIn -= dt;
  if (g.spawnIn <= 0) spawn(g, events);
  g.score = Math.round(g.score * 100) / 100;
  return events;
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

/** @param {number} score */
export function rankFor(score) {
  let r = RANKS[0];
  for (const k of RANKS) if (score >= k.min) r = k;
  return r.title;
}

/**
 * Final skill profile, each axis 0-100, plus headline stats for the results screen and share card.
 * @param {Game} g
 * @returns {Summary}
 */
export function summarize(g) {
  const s = g.stats;
  const clicks = s.hits + s.misses + s.decoyHits;
  const accuracy = clicks ? s.hits / clicks : 0;
  const reaction = avg(s.reactions);
  const speedAxis = s.reactions.length ? clamp01((1.3 - reaction) / (1.3 - 0.35)) : 0;
  const tracking = s.trackTotal ? s.trackOn / s.trackTotal : 0;
  const discipline = s.decoysSpawned ? 1 - s.decoyHits / s.decoysSpawned : 1;
  const score = Math.round(g.score);
  return {
    score,
    rank: rankFor(score),
    accuracy: Math.round(accuracy * 100),
    reactionMs: Math.round(reaction * 1000),
    trackingPct: Math.round(tracking * 100),
    disciplinePct: Math.round(discipline * 100),
    bestCombo: g.bestCombo,
    hits: s.hits,
    bullseyes: s.bullseyes,
    goldHits: s.goldHits,
    stageScores: s.stageScores.map(Math.round),
    skills: {
      flick: Math.round(100 * clamp01(0.5 * speedAxis + 0.5 * clamp01((accuracy - 0.4) / 0.6))),
      tracking: Math.round(100 * clamp01(tracking)),
      reaction: Math.round(100 * speedAxis),
      discipline: Math.round(100 * clamp01(discipline)),
    },
  };
}

const TIPS = {
  flick: 'Flick: snap to the orb in one motion, then stop dead. Overshooting costs more time than a slower first move.',
  reaction: 'Reaction: keep your crosshair near the center of the arena so every orb is a short flick away.',
  tracking: 'Tracking: move with the wisp, not after it. Relax your grip and lead slightly in its direction of travel.',
  discipline: 'Discipline: read the colour before you click. One red storm cell costs as much as two clean hits.',
};

/**
 * One coaching tip aimed at the weakest skill axis, so every run teaches something.
 * @param {Summary} s
 * @returns {{skill: 'flick'|'reaction'|'tracking'|'discipline', tip: string}}
 */
export function coachTip(s) {
  /** @type {['flick'|'reaction'|'tracking'|'discipline', number][]} */
  const axes = [['flick', s.skills.flick], ['reaction', s.skills.reaction], ['tracking', s.skills.tracking], ['discipline', s.skills.discipline]];
  const [skill] = axes.reduce((lo, a) => (a[1] < lo[1] ? a : lo));
  return { skill, tip: TIPS[skill] };
}
