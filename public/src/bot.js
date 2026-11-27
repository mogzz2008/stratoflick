// A simulated player with human-like limits (reaction delay, aim error, hand speed, impulsiveness).
// It plays the attract-mode demo loop on the booth screen and the 100-run balance playtests in tests/.
import { gauss, mulberry32 } from './rng.js';

/** Skill presets, roughly: first-timer at a booth, casual gamer, regular FPS player, pro-level aimer. */
export const PROFILES = {
  novice: { reaction: 0.52, aimErr: 0.62, handTau: 0.17, trackLag: 0.2, impulsive: 0.45, misclick: 0.08, gold: 0.3 },
  casual: { reaction: 0.4, aimErr: 0.48, handTau: 0.12, trackLag: 0.14, impulsive: 0.28, misclick: 0.05, gold: 0.55 },
  regular: { reaction: 0.3, aimErr: 0.36, handTau: 0.085, trackLag: 0.09, impulsive: 0.14, misclick: 0.03, gold: 0.8 },
  pro: { reaction: 0.22, aimErr: 0.26, handTau: 0.06, trackLag: 0.05, impulsive: 0.05, misclick: 0.015, gold: 0.95 },
};

/**
 * @typedef {{reaction:number, aimErr:number, handTau:number, trackLag:number, impulsive:number, misclick:number, gold:number}} BotProfile
 * @typedef {'novice'|'casual'|'regular'|'pro'} ProfileName
 * @param {ProfileName | BotProfile} profile
 * @param {number} [seed]
 */
export function createBot(profile = 'regular', seed = 1) {
  /** @type {BotProfile} */
  const p = typeof profile === 'string' ? PROFILES[profile] : profile;
  const rnd = mulberry32(seed);
  /** @type {Map<number, {seenAt:number, ox:number, oy:number, avoid:boolean}>} */
  const memory = new Map();
  const st = { x: 640, y: 400, cooldown: 0, focus: /** @type {number|null} */ (null) };

  /**
   * Decide this frame's input.
   * @param {import('./sim.js').Game} g
   * @param {number} dt
   * @returns {import('./sim.js').Input}
   */
  return function act(g, dt) {
    st.cooldown -= dt;
    for (const o of g.targets) {
      if (!memory.has(o.id)) {
        memory.set(o.id, {
          seenAt: g.t + p.reaction * (0.75 + 0.5 * rnd()),
          ox: gauss(rnd) * p.aimErr, oy: gauss(rnd) * p.aimErr,
          avoid: o.kind === 'decoy' ? rnd() > p.impulsive : false,
        });
      }
    }
    if (memory.size > 64) for (const id of memory.keys()) if (!g.targets.some((o) => o.id === id)) memory.delete(id);
    if (g.phase !== 'play') return { x: st.x, y: st.y, fire: false };

    // Choose a target: the nearest one we have "noticed", golds first for players greedy enough to chase them.
    const visible = g.targets.filter((o) => { const m = memory.get(o.id); return m && g.t >= m.seenAt && !m.avoid; });
    let tgt = null;
    if (st.focus !== null) tgt = visible.find((o) => o.id === st.focus) || null;
    if (!tgt && visible.length) {
      const gold = visible.find((o) => o.kind === 'gold');
      tgt = gold && rnd() < p.gold ? gold
        : visible.reduce((b, o) => (Math.hypot(o.x - st.x, o.y - st.y) < Math.hypot(b.x - st.x, b.y - st.y) ? o : b));
      st.focus = tgt.id;
    }
    if (!tgt) { st.focus = null; return { x: st.x, y: st.y, fire: false }; }

    const m = memory.get(tgt.id);
    const isWisp = tgt.kind === 'wisp';
    // Trackers aim where the wisp was `trackLag` seconds ago, like a human chasing a target.
    const sp = isWisp ? 250 : 0;
    const ax = tgt.x - (isWisp ? tgt.vx * sp * p.trackLag : 0) + m.ox * tgt.r;
    const ay = tgt.y - (isWisp ? tgt.vy * sp * p.trackLag : 0) + m.oy * tgt.r;
    const k = 1 - Math.exp(-dt / p.handTau);
    st.x += (ax - st.x) * k;
    st.y += (ay - st.y) * k;

    let fire = false;
    if (!isWisp && st.cooldown <= 0) {
      const close = Math.hypot(ax - st.x, ay - st.y) < Math.max(4, tgt.r * 0.25);
      if (close || rnd() < p.misclick * dt * 10) {
        fire = true;
        st.cooldown = 0.12;
        st.focus = null;
        m.ox = gauss(rnd) * p.aimErr; m.oy = gauss(rnd) * p.aimErr; // re-roll for a retry after a miss
      }
    }
    return { x: st.x, y: st.y, fire };
  };
}

/**
 * Play a whole run headlessly and return the final game.
 * @param {import('./sim.js').Game} g
 * @param {(g: import('./sim.js').Game, dt: number) => import('./sim.js').Input} act
 * @param {(g: import('./sim.js').Game, dt: number, input: import('./sim.js').Input) => unknown} stepFn
 * @param {number} [dt]
 */
export function playRun(g, act, stepFn, dt = 1 / 60) {
  let frames = 0;
  while (g.phase !== 'over' && frames < 60 * 60 * 5) {
    stepFn(g, dt, act(g, dt));
    frames++;
  }
  return { game: g, seconds: frames * dt };
}
