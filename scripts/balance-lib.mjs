// Bot playtest harness: N seeded runs per skill profile -> score distribution and balance-goal checks.
import { SCORE, TUNING } from '../public/src/config.js';
import { createGame, step, summarize } from '../public/src/sim.js';
import { createBot, playRun, PROFILES } from '../public/src/bot.js';

const quant = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
const round = (v, d) => Number(v.toFixed(d));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

function deepAssign(target, src) {
  const undo = {};
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) undo[k] = deepAssign(target[k], v);
    else { undo[k] = target[k]; target[k] = v; }
  }
  return undo;
}

/**
 * Temporarily apply a config override ({TUNING:{...}, SCORE:{...}}) while running fn.
 * @template T @param {any} override @param {() => T} fn @returns {T}
 */
export function withConfig(override, fn) {
  const undoT = deepAssign(TUNING, override?.TUNING || {});
  const undoS = deepAssign(SCORE, override?.SCORE || {});
  try { return fn(); } finally { deepAssign(TUNING, undoT); deepAssign(SCORE, undoS); }
}

/** @param {number} runs */
export function playtest(runs = 100, seed0 = 1) {
  const out = {};
  for (const name of Object.keys(PROFILES)) {
    const rows = [];
    for (let i = 0; i < runs; i++) {
      const { game, seconds } = playRun(createGame({ seed: seed0 + i }), createBot(name, 9000 + seed0 + i), step);
      rows.push({ ...summarize(game), seconds });
    }
    const scores = rows.map((r) => r.score).sort((a, b) => a - b);
    const stageShare = [0, 1, 2].map((k) => mean(rows.map((r) => r.stageScores[k] / Math.max(1, r.score))));
    out[name] = {
      runs,
      p10: quant(scores, 0.1), median: quant(scores, 0.5), p90: quant(scores, 0.9), min: scores[0], max: scores[scores.length - 1],
      cv: round(Math.sqrt(mean(scores.map((s) => (s - mean(scores)) ** 2))) / mean(scores), 3),
      accuracy: round(mean(rows.map((r) => r.accuracy)), 1),
      reactionMs: Math.round(mean(rows.map((r) => r.reactionMs))),
      tracking: round(mean(rows.map((r) => r.trackingPct)), 1),
      discipline: round(mean(rows.map((r) => r.disciplinePct)), 1),
      bestCombo: round(mean(rows.map((r) => r.bestCombo)), 1),
      stageShare: stageShare.map((v) => round(v, 3)),
      maxSeconds: Math.max(...rows.map((r) => r.seconds)),
    };
  }
  return out;
}

/** Design goals the tuning has to meet. Each returns [pass, detail]. */
export const GOALS = [
  ['Run fits a booth slot (gameplay <= 95 s)', (r) => [Object.values(r).every((p) => p.maxSeconds <= 95), `${Math.max(...Object.values(r).map((p) => p.maxSeconds)).toFixed(1)} s`]],
  ['Skill shows: medians strictly novice < casual < regular < pro', (r) => [r.novice.median < r.casual.median && r.casual.median < r.regular.median && r.regular.median < r.pro.median, `${r.novice.median} < ${r.casual.median} < ${r.regular.median} < ${r.pro.median}`]],
  ['Skill separates: regular p90 < pro median', (r) => [r.regular.p90 < r.pro.median, `${r.regular.p90} vs ${r.pro.median}`]],
  ['First-timers are not crushed: novice median >= 15% of pro median', (r) => [r.novice.median >= 0.15 * r.pro.median, `${(100 * r.novice.median / r.pro.median).toFixed(1)}%`]],
  ['Tracking is learnable: novice tracking >= 15%', (r) => [r.novice.tracking >= 15, `${r.novice.tracking}%`]],
  ['Tracking is not trivial: pro tracking <= 85%', (r) => [r.pro.tracking <= 85, `${r.pro.tracking}%`]],
  ['Score reflects skill, not luck: pro CV <= 0.20', (r) => [r.pro.cv <= 0.2, `CV ${r.pro.cv}`]],
  ['Every trial matters: each stage >= 20% of a regular player score', (r) => [r.regular.stageShare.every((s) => s >= 0.2), r.regular.stageShare.map((s) => `${Math.round(s * 100)}%`).join(' / ')]],
];

export function checkGoals(r) {
  return GOALS.map(([name, fn]) => { const [pass, detail] = fn(r); return { name, pass, detail }; });
}
