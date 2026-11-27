// "Juice": particles, shockwave rings, floating score text, screen shake, hitstop and flashes.
// Pure data + update; render.js draws it. Capped so a long booth day never grows memory.
import { mulberry32 } from './rng.js';

const MAX_PARTICLES = 600;
const rnd = mulberry32(7);

/**
 * @typedef {{x:number, y:number, vx:number, vy:number, life:number, max:number, size:number, color:string}} Particle
 * @typedef {{x:number, y:number, r:number, max:number, life:number, color:string, w:number}} Ring
 * @typedef {{x:number, y:number, text:string, life:number, color:string, size:number}} Floater
 * @typedef {{particles:Particle[], rings:Ring[], floats:Floater[], trails:Map<number, {x:number, y:number}[]>,
 *   shake:number, hitstop:number, flash:number, flashColor:string, lightning:number,
 *   banner:{text:string, hint:string, t:number}|null, crossPulse:number, scorePop:number,
 *   callout:{text:string, color:string, t:number}|null, warn:number, energy:number}} Fx
 */

/** @returns {Fx} */
export function createFx() {
  return {
    /** @type {{x:number,y:number,vx:number,vy:number,life:number,max:number,size:number,color:string}[]} */ particles: [],
    /** @type {{x:number,y:number,r:number,max:number,life:number,color:string,w:number}[]} */ rings: [],
    /** @type {{x:number,y:number,text:string,life:number,color:string,size:number}[]} */ floats: [],
    /** @type {Map<number, {x:number,y:number}[]>} */ trails: new Map(),
    shake: 0,
    hitstop: 0,
    flash: 0,
    flashColor: '#fff',
    lightning: 0,
    /** @type {{text:string, hint:string, t:number} | null} */ banner: null,
    crossPulse: 0,
    /** HUD score bump (0..1) */ scorePop: 0,
    /** Big center call-out, e.g. COMBO x3 */ callout: /** @type {{text:string, color:string, t:number} | null} */ (null),
    /** Pulsing timer warning (0..1) */ warn: 0,
    /** Smoothed energy 0..1 that drives ambient speed lines */ energy: 0,
  };
}


/** @param {Fx} fx */
export function resetFx(fx) {
  fx.particles.length = 0; fx.rings.length = 0; fx.floats.length = 0; fx.trails.clear();
  fx.shake = 0; fx.hitstop = 0; fx.flash = 0; fx.lightning = 0; fx.banner = null; fx.crossPulse = 0;
  fx.scorePop = 0; fx.callout = null; fx.warn = 0; fx.energy = 0;
}

function burst(fx, x, y, n, color, speed = 380, size = 4) {
  for (let i = 0; i < n && fx.particles.length < MAX_PARTICLES; i++) {
    const a = rnd() * Math.PI * 2;
    const s = speed * (0.3 + rnd() * 0.9);
    const max = 0.35 + rnd() * 0.45;
    fx.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: max, max, size: size * (0.6 + rnd()), color });
  }
}

const ring = (fx, x, y, max, color, w = 4) => { if (fx.rings.length < 80) fx.rings.push({ x, y, r: 4, max, life: 0.4, color, w }); };
const float = (fx, x, y, text, color, size = 28) => { if (fx.floats.length < 60) fx.floats.push({ x, y, text, life: 0.9, color, size }); };

/**
 * React to simulation events.
 * @param {Fx} fx
 * @param {import('./sim.js').GameEvent[]} events
 * @param {{stages:{name:string, hint:string}[]}} meta
 */
export function applyEvents(fx, events, meta) {
  for (const e of events) {
    if ((e.pts ?? 0) > 0 && e.type !== 'tick' && e.type !== 'warn') fx.scorePop = 1;
    const x = e.x ?? 640;
    const y = e.y ?? 360;
    switch (e.type) {
      case 'hit':
        burst(fx, x, y, e.bullseye ? 26 : 16, e.bullseye ? '#ffffff' : '#7fe3ff');
        ring(fx, x, y, e.bullseye ? 90 : 64, '#bff3ff');
        float(fx, x, y - 10, `+${e.pts}${e.bullseye ? ' BULLSEYE' : ''}`, e.bullseye ? '#ffffff' : '#bff3ff', e.bullseye ? 30 : 26);
        fx.hitstop = Math.max(fx.hitstop, e.bullseye ? 0.05 : 0.03);
        fx.shake = Math.min(1, fx.shake + 0.18);
        fx.crossPulse = 1;
        break;
      case 'pop':
        burst(fx, x, y, 30, '#9dffd8', 460, 5);
        ring(fx, x, y, 110, '#9dffd8', 6);
        float(fx, x, y - 10, `+${e.pts}`, '#c9ffe9', 30);
        fx.hitstop = 0.05; fx.shake = Math.min(1, fx.shake + 0.3);
        break;
      case 'gold':
        burst(fx, x, y, 50, '#ffd76a', 560, 5);
        ring(fx, x, y, 150, '#ffe9a8', 7);
        float(fx, x, y - 14, `+${e.pts} GOLD`, '#ffe27a', 36);
        fx.hitstop = 0.08; fx.shake = Math.min(1, fx.shake + 0.45); fx.flash = 0.35; fx.flashColor = '#ffe9a8';
        break;
      case 'decoy':
        burst(fx, x, y, 40, '#ff4d6d', 500, 6);
        ring(fx, x, y, 130, '#ff4d6d', 8);
        float(fx, x, y - 10, `${e.pts} STORM CELL`, '#ff8197', 30);
        fx.shake = 1; fx.flash = 0.45; fx.flashColor = '#ff2d55'; fx.hitstop = 0.06;
        break;
      case 'combo': {
        const max = (e.mult ?? 1) >= 3;
        fx.callout = { text: max ? 'MAX COMBO x3' : `COMBO x${e.mult}`, color: max ? '#ffe27a' : '#7fe3ff', t: 0 };
        ring(fx, x, y, 180, max ? '#ffe27a' : '#7fe3ff', 8);
        burst(fx, x, y, 40, max ? '#ffe27a' : '#bff3ff', 620, 5);
        fx.flash = Math.max(fx.flash, 0.2); fx.flashColor = max ? '#ffe9a8' : '#bff3ff';
        break;
      }
      case 'warn': fx.warn = 1; break;
      case 'miss': ring(fx, x, y, 26, 'rgba(255,255,255,0.5)', 2); break;
      case 'break': float(fx, 640, 150, 'COMBO BROKEN', '#ffb3c1', 24); break;
      case 'expire': burst(fx, x, y, 8, 'rgba(200,220,255,0.6)', 120, 3); break;
      case 'dodged': burst(fx, x, y, 6, 'rgba(255,120,140,0.5)', 80, 3); break;
      case 'stage': {
        const st = meta.stages[e.stage ?? 0];
        fx.banner = { text: st.name, hint: st.hint, t: 0 };
        fx.flash = 0.25; fx.flashColor = '#ffffff';
        break;
      }
      case 'end': fx.flash = 0.5; fx.flashColor = '#ffffff'; fx.banner = { text: 'TIME', hint: '', t: 0 }; break;
      default: break;
    }
  }
}

/**
 * @param {Fx} fx
 * @param {number} dt
 * @param {import('./sim.js').Game | null} g
 */
export function updateFx(fx, dt, g) {
  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i];
    p.life -= dt;
    if (p.life <= 0) { fx.particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy = p.vy * 0.92 + 300 * dt;
  }
  for (let i = fx.rings.length - 1; i >= 0; i--) { const r = fx.rings[i]; r.life -= dt; r.r += (r.max - r.r) * Math.min(1, dt * 14); if (r.life <= 0) fx.rings.splice(i, 1); }
  for (let i = fx.floats.length - 1; i >= 0; i--) { const f = fx.floats[i]; f.life -= dt; f.y -= 60 * dt; if (f.life <= 0) fx.floats.splice(i, 1); }
  fx.shake = Math.max(0, fx.shake - dt * 2.6);
  fx.flash = Math.max(0, fx.flash - dt * 2);
  fx.crossPulse = Math.max(0, fx.crossPulse - dt * 6);
  fx.scorePop = Math.max(0, fx.scorePop - dt * 5);
  fx.warn = Math.max(0, fx.warn - dt * 2.5);
  if (fx.callout) { fx.callout.t += dt; if (fx.callout.t > 1.1) fx.callout = null; }
  const target = g && g.phase === 'play' ? Math.min(1, g.combo / 24) : 0;
  fx.energy += (target - fx.energy) * Math.min(1, dt * 3);
  fx.lightning = Math.max(0, fx.lightning - dt * 3);
  if (fx.banner) { fx.banner.t += dt; if (fx.banner.t > 2.2) fx.banner = null; }
  // Wisp trails.
  const alive = new Set();
  if (g) {
    for (const o of g.targets) {
      if (o.kind !== 'wisp') continue;
      alive.add(o.id);
      const tr = fx.trails.get(o.id) || [];
      tr.unshift({ x: o.x, y: o.y });
      if (tr.length > 18) tr.length = 18;
      fx.trails.set(o.id, tr);
    }
  }
  for (const id of fx.trails.keys()) if (!alive.has(id)) fx.trails.delete(id);
  // Random lightning in the storm trial.
  if (g && g.phase === 'play' && g.stageIdx === 2 && rnd() < dt * 0.25) fx.lightning = 1;
}
