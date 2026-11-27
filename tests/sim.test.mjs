import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA, COUNTDOWN, RANKS, RUN_SECONDS, SCORE, STAGES, TUNING } from '../public/src/config.js';
import { coachTip, createGame, inCircle, multFor, orbPoints, rankFor, step, summarize, tune } from '../public/src/sim.js';
import { mulberry32 } from '../public/src/rng.js';

const idle = (g) => ({ x: g.pointer.x, y: g.pointer.y, fire: false });
/** Run until `pred(g)` or `maxSec`, with a fixed 60 Hz step. */
function runUntil(g, pred, maxSec = 200, input = idle) {
  for (let i = 0; i < maxSec * 60 && !pred(g); i++) step(g, 1 / 60, input(g));
  return g;
}
const toPlay = (seed = 1) => runUntil(createGame({ seed }), (g) => g.phase === 'play');
const toStage = (idx, seed = 1) => runUntil(createGame({ seed }), (g) => g.phase === 'play' && g.stageIdx === idx);

test('rng is deterministic per seed and uniform-ish', () => {
  const a = mulberry32(42); const b = mulberry32(42); const c = mulberry32(43);
  const xs = Array.from({ length: 1000 }, () => a());
  assert.deepEqual(xs.slice(0, 5), Array.from({ length: 5 }, () => b()));
  assert.notEqual(xs[0], c());
  const m = xs.reduce((s, v) => s + v, 0) / xs.length;
  assert.ok(m > 0.45 && m < 0.55, String(m));
  assert.ok(xs.every((v) => v >= 0 && v < 1));
});

test('circle collision is inclusive at the edge and exclusive outside', () => {
  assert.ok(inCircle(10, 0, 0, 0, 10));
  assert.ok(!inCircle(10.01, 0, 0, 0, 10));
  assert.ok(inCircle(7, 7, 0, 0, 10));
  assert.ok(!inCircle(7.2, 7.2, 0, 0, 10));
});

test('orb points reward speed and precision', () => {
  assert.equal(orbPoints(0, 2, 0), SCORE.hit + SCORE.speedBonus + SCORE.bullseye);
  assert.equal(orbPoints(2, 2, 0.9), SCORE.hit);
  assert.ok(orbPoints(0.3, 2, 0.5) > orbPoints(1.2, 2, 0.5));
  assert.ok(orbPoints(1, 2, 0.1) > orbPoints(1, 2, 0.8));
});

test('combo multiplier steps every comboStep hits and caps', () => {
  assert.equal(multFor(0), 1);
  assert.equal(multFor(SCORE.comboStep - 1), 1);
  assert.equal(multFor(SCORE.comboStep), 2);
  assert.equal(multFor(10_000), SCORE.maxMult);
});

test('difficulty ramps monotonically within every trial', () => {
  for (const [k, pairs] of Object.entries({ flick: ['radius', 'life', 'spawnEvery'], storm: ['radius', 'life', 'spawnEvery'], track: ['radius'] })) {
    for (const p of pairs) {
      const vals = [0, 0.25, 0.5, 0.75, 1].map((t) => tune(TUNING[k][p], t));
      for (let i = 1; i < vals.length; i++) assert.ok(vals[i] <= vals[i - 1], `${k}.${p} should not grow: ${vals}`);
    }
  }
  const sp = [0, 0.5, 1].map((t) => tune(TUNING.track.speed, t));
  assert.ok(sp[0] < sp[1] && sp[1] < sp[2], 'wisps speed up');
  assert.ok(tune(TUNING.storm.decoyChance, 1) > tune(TUNING.storm.decoyChance, 0), 'more decoys late');
});

test('countdown, three 30 s trials, then game over at exactly the run length', () => {
  const g = createGame({ seed: 3 });
  const seen = [];
  let t = 0;
  while (g.phase !== 'over' && t < 200) {
    for (const e of step(g, 1 / 60, idle(g))) if (e.type === 'stage' || e.type === 'end') seen.push([e.type, e.stage ?? null, Math.round(t)]);
    t += 1 / 60;
  }
  assert.deepEqual(seen.map((s) => s.slice(0, 2)), [['stage', 0], ['stage', 1], ['stage', 2], ['end', null]]);
  assert.equal(Math.round(t), RUN_SECONDS);
  assert.deepEqual(seen.map((s) => s[2]), [COUNTDOWN, COUNTDOWN + 30, COUNTDOWN + 60, RUN_SECONDS]);
  assert.equal(STAGES.length, 3);
  assert.deepEqual(step(g, 1 / 60, idle(g)), [], 'a finished game ignores further input');
});

test('clicking an orb scores, builds combo and records reaction time', () => {
  const g = runUntil(toPlay(), (x) => x.targets.length > 0);
  const o = g.targets[0];
  step(g, 1 / 60, { x: o.x, y: o.y, fire: true });
  assert.equal(g.stats.hits, 1);
  assert.equal(g.combo, 1);
  assert.ok(g.score >= SCORE.hit + SCORE.bullseye);
  assert.equal(g.stats.bullseyes, 1);
  assert.equal(g.stats.reactions.length, 1);
  assert.ok(!g.targets.includes(o));
});

test('a miss-click breaks the combo but never costs points', () => {
  const g = runUntil(toPlay(), (x) => x.targets.length > 0);
  const o = g.targets[0];
  step(g, 1 / 60, { x: o.x, y: o.y, fire: true });
  const score = g.score;
  const ev = step(g, 1 / 60, { x: ARENA.x0 + 1, y: ARENA.y0 + 1, fire: true });
  assert.equal(g.combo, 0);
  assert.equal(g.stats.misses, 1);
  assert.ok(g.score >= score);
  assert.ok(ev.some((e) => e.type === 'break') && ev.some((e) => e.type === 'miss'));
});

test('an orb left alone expires, shrinking first, and breaks the combo', () => {
  const g = runUntil(toPlay(), (x) => x.targets.length > 0);
  const o = g.targets[0];
  g.combo = 4;
  runUntil(g, () => g.t - o.born > o.life * 0.5, 10);
  assert.ok(o.r < o.r0 && o.r > o.r0 * TUNING.shrinkTo);
  runUntil(g, () => !g.targets.includes(o), 10);
  assert.ok(g.stats.expired >= 1);
  assert.equal(g.combo, 0);
});

test('spawns stay inside the arena and flicks start far from the crosshair', () => {
  const g = toStage(0, 11);
  const seen = new Set();
  let far = 0;
  let total = 0;
  runUntil(g, () => {
    for (const o of g.targets) {
      if (seen.has(o.id)) continue;
      seen.add(o.id); total++;
      assert.ok(o.x - o.r0 >= ARENA.x0 - 1e-9 && o.x + o.r0 <= ARENA.x1 + 1e-9 && o.y - o.r0 >= ARENA.y0 - 1e-9 && o.y + o.r0 <= ARENA.y1 + 1e-9);
      if (o.spawnDist >= TUNING.flick.minDist) far++;
    }
    return g.stageIdx > 0;
  }, 40);
  assert.ok(total > 25, `spawned ${total}`);
  assert.ok(far / total > 0.9, `${far}/${total} spawned at flick distance`);
});

test('tracking: staying on the wisp drains it, pops it and scores; clicks are harmless', () => {
  const g = toStage(1);
  runUntil(g, () => g.targets.length > 0, 5);
  const w = g.targets[0];
  assert.equal(w.kind, 'wisp');
  const before = g.score;
  step(g, 1 / 60, { x: 5, y: 5, fire: true });
  assert.equal(g.stats.misses, 0, 'click in TRACK is not a miss');
  let popped = false;
  for (let i = 0; i < 400 && !popped; i++) popped = step(g, 1 / 60, { x: w.x, y: w.y, fire: false }).some((e) => e.type === 'pop');
  assert.ok(popped);
  assert.equal(g.stats.pops, 1);
  assert.ok(g.score - before >= SCORE.trackPop);
  assert.ok(g.stats.trackOn > 0 && g.stats.trackOn <= g.stats.trackTotal);
});

test('tracking: wandering off for longer than the grace period breaks the combo', () => {
  const g = toStage(1);
  runUntil(g, () => g.targets.length > 0, 5);
  g.combo = 9;
  runUntil(g, () => g.offTarget > SCORE.trackGrace + 0.05, 3, () => ({ x: -500, y: -500, fire: false }));
  assert.equal(g.combo, 0);
});

test('wisps bounce inside the arena', () => {
  const g = toStage(1, 5);
  runUntil(g, () => {
    for (const o of g.targets) assert.ok(o.x >= ARENA.x0 + o.r - 1e-6 && o.x <= ARENA.x1 - o.r + 1e-6 && o.y >= ARENA.y0 + o.r - 1e-6 && o.y <= ARENA.y1 - o.r + 1e-6);
    return g.stageIdx > 1;
  }, 40);
});

test('storm: decoys cost points and the combo, gold pays big, score never goes negative', () => {
  const g = toStage(2, 21);
  runUntil(g, () => g.targets.some((o) => o.kind === 'decoy'), 30);
  const d = g.targets.find((o) => o.kind === 'decoy');
  g.combo = 7;
  const ev = step(g, 1 / 60, { x: d.x, y: d.y, fire: true });
  assert.ok(ev.some((e) => e.type === 'decoy'));
  assert.equal(g.combo, 0);
  assert.equal(g.stats.decoyHits, 1);
  assert.ok(g.score >= 0);
  // Gold.
  const g2 = toStage(2, 1);
  runUntil(g2, () => g2.targets.some((o) => o.kind === 'gold'), 30);
  const gold = g2.targets.find((o) => o.kind === 'gold');
  assert.ok(gold, 'a gold target appears during STORM');
  const s0 = g2.score;
  step(g2, 1 / 60, { x: gold.x, y: gold.y, fire: true });
  assert.ok(g2.score - s0 >= SCORE.gold);
});

test('same seed + same inputs = identical run (replayable for debugging and QA)', () => {
  const play = () => {
    const g = createGame({ seed: 99 });
    const r = mulberry32(5);
    while (g.phase !== 'over') step(g, 1 / 60, { x: 640 + (r() - 0.5) * 900, y: 400 + (r() - 0.5) * 500, fire: r() < 0.05 });
    return summarize(g);
  };
  assert.deepEqual(play(), play());
});

test('summary axes are bounded 0-100 and rank matches the cut-offs', () => {
  const g = createGame({ seed: 8 });
  const r = mulberry32(1);
  while (g.phase !== 'over') step(g, 1 / 60, { x: r() * 1280, y: r() * 720, fire: r() < 0.2 });
  const s = summarize(g);
  for (const v of [s.accuracy, s.trackingPct, s.disciplinePct, ...Object.values(s.skills)]) assert.ok(v >= 0 && v <= 100, String(v));
  assert.equal(s.stageScores.length, 3);
  assert.equal(rankFor(0), RANKS[0].title);
  assert.equal(rankFor(RANKS[3].min), RANKS[3].title);
  assert.equal(rankFor(RANKS[3].min - 1), RANKS[2].title);
  assert.equal(rankFor(1e9), RANKS[RANKS.length - 1].title);
});

test('coach tip targets the weakest skill', () => {
  const base = summarize(createGame({ seed: 1 }));
  assert.equal(coachTip({ ...base, skills: { flick: 80, reaction: 70, tracking: 20, discipline: 90 } }).skill, 'tracking');
  assert.equal(coachTip({ ...base, skills: { flick: 80, reaction: 70, tracking: 60, discipline: 10 } }).skill, 'discipline');
  assert.match(coachTip({ ...base, skills: { flick: 5, reaction: 70, tracking: 60, discipline: 90 } }).tip, /^Flick/);
});
