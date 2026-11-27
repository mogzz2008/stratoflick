// Canvas renderer: sky arena, parallax clouds, targets, HUD and effects. Everything is drawn in code (no image assets).
import { ARENA, H, SCORE, STAGES, W } from './config.js';
import { multFor, stageProgress, timeLeft } from './sim.js';
import { mulberry32 } from './rng.js';

const PALETTES = [
  { top: '#07163a', mid: '#164a9e', bot: '#5fa8ff', glow: 'rgba(255,190,120,0.35)', cloud: '255,255,255' },
  { top: '#062250', mid: '#1767c9', bot: '#86ccff', glow: 'rgba(255,255,220,0.30)', cloud: '255,255,255' },
  { top: '#0d0824', mid: '#2a1d63', bot: '#5a3f9e', glow: 'rgba(160,120,255,0.25)', cloud: '200,190,255' },
];

/** Procedural cloud banks: 3 parallax layers of puffs, generated once from a fixed seed. */
const CLOUDS = (() => {
  const r = mulberry32(2026);
  const layers = [];
  for (let L = 0; L < 3; L++) {
    const clouds = [];
    for (let i = 0; i < 5; i++) {
      const puffs = [];
      const n = 6 + Math.floor(r() * 6);
      const w = 120 + r() * 160 + L * 50;
      for (let j = 0; j < n; j++) puffs.push({ dx: (j / (n - 1) - 0.5) * w, dy: -Math.sin((j / (n - 1)) * Math.PI) * (20 + r() * 30) - r() * 12, rad: 26 + r() * 30 + L * 10 });
      clouds.push({ x: r() * (W + 400), y: 140 + L * 180 + r() * 120, puffs });
    }
    layers.push({ clouds, speed: 8 + L * 14, alpha: 0.05 + L * 0.035 });
  }
  return layers;
})();

/**
 * @param {CanvasRenderingContext2D} c
 * @param {typeof PALETTES[number]} pal
 * @param {number} time
 * @param {number} lightning
 * @param {number} [energy]
 */
function sky(c, pal, time, lightning, energy = 0) {
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, pal.top); g.addColorStop(0.55, pal.mid); g.addColorStop(1, pal.bot);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const sun = c.createRadialGradient(980, 180, 10, 980, 180, 420);
  sun.addColorStop(0, pal.glow); sun.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = sun;
  c.fillRect(0, 0, W, H);
  // Faint arena grid, like a training range floor projected into the sky.
  c.save();
  c.strokeStyle = 'rgba(255,255,255,0.05)';
  c.lineWidth = 1;
  const off = (time * 20) % 80;
  for (let x = -80 + off; x < W + 80; x += 80) { c.beginPath(); c.moveTo(x, ARENA.y0); c.lineTo(x, ARENA.y1); c.stroke(); }
  for (let y = ARENA.y0; y <= ARENA.y1; y += 80) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  c.restore();
  for (const L of CLOUDS) {
    c.fillStyle = `rgba(${pal.cloud},${L.alpha})`;
    for (const cl of L.clouds) {
      const x = ((cl.x + time * L.speed) % (W + 400)) - 200;
      c.beginPath();
      for (const p of cl.puffs) { c.moveTo(x + p.dx + p.rad, cl.y + p.dy); c.arc(x + p.dx, cl.y + p.dy, p.rad, 0, Math.PI * 2); }
      c.fill();
    }
  }
  if (energy > 0.02) {
    // Speed streaks: the sky rushes past faster the longer your streak runs.
    c.strokeStyle = `rgba(255,255,255,${0.10 + 0.18 * energy})`;
    c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i < 28; i++) {
      const y = ARENA.y0 + ((i * 97.3) % (ARENA.y1 - ARENA.y0));
      const len = 40 + 140 * energy;
      const x = W - ((time * (600 + 900 * energy) + i * 211) % (W + len));
      c.moveTo(x, y); c.lineTo(x + len, y);
    }
    c.stroke();
  }
  if (lightning > 0) {
    c.fillStyle = `rgba(220,210,255,${0.22 * lightning})`;
    c.fillRect(0, 0, W, H);
  }
}

function lifeRing(c, x, y, r, frac, color) {
  c.strokeStyle = color;
  c.lineWidth = 4;
  c.beginPath();
  c.arc(x, y, r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
  c.stroke();
}

/**
 * @param {CanvasRenderingContext2D} c
 * @param {import('./sim.js').Target} o
 * @param {number} t
 * @param {Map<number, {x:number, y:number}[]>} trails
 */
function drawTarget(c, o, t, trails) {
  const age = t - o.born;
  const spawnK = Math.min(1, age / 0.12);
  const r = o.r * (0.6 + 0.4 * spawnK);
  c.save();
  if (o.kind === 'orb') {
    const g = c.createRadialGradient(o.x - r * 0.3, o.y - r * 0.3, r * 0.1, o.x, o.y, r * 1.6);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#9ae6ff'); g.addColorStop(0.7, 'rgba(60,170,255,0.55)'); g.addColorStop(1, 'rgba(60,170,255,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(o.x, o.y, r * 1.6, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2.5;
    c.beginPath(); c.arc(o.x, o.y, r, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(o.x, o.y, r * SCORE.bullseyeFrac, 0, Math.PI * 2); c.stroke();
    lifeRing(c, o.x, o.y, r, 1 - age / o.life, 'rgba(255,255,255,0.75)');
  } else if (o.kind === 'gold') {
    lifeRing(c, o.x, o.y, r, 1 - age / o.life, '#ffe27a');
    c.translate(o.x, o.y);
    c.rotate(t * 4);
    const g = c.createRadialGradient(0, 0, 2, 0, 0, r * 2.2);
    g.addColorStop(0, '#fffbe6'); g.addColorStop(0.3, '#ffd34d'); g.addColorStop(1, 'rgba(255,180,0,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, r * 2.2, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff3c4';
    c.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; const rr = i % 2 ? r * 0.45 : r * 1.05; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    c.closePath(); c.fill();
  } else if (o.kind === 'decoy') {
    const pulse = 1 + Math.sin(t * 10 + o.id) * 0.06;
    c.translate(o.x, o.y);
    c.rotate(-t * 1.5);
    const g = c.createRadialGradient(0, 0, 2, 0, 0, r * 1.5);
    g.addColorStop(0, '#ff9aa9'); g.addColorStop(0.45, '#d9163e'); g.addColorStop(1, 'rgba(120,0,30,0)');
    c.fillStyle = g;
    c.beginPath();
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; const rr = (i % 2 ? r * 0.78 : r * 1.25) * pulse; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    c.closePath(); c.fill();
    c.rotate(t * 1.5);
    c.strokeStyle = '#2a0010'; c.lineWidth = 6; c.lineCap = 'round';
    const k = r * 0.38;
    c.beginPath(); c.moveTo(-k, -k); c.lineTo(k, k); c.moveTo(k, -k); c.lineTo(-k, k); c.stroke();
  } else if (o.kind === 'wisp') {
    const tr = trails.get(o.id) || [];
    for (let i = tr.length - 1; i > 0; i--) {
      c.fillStyle = `rgba(160,255,220,${0.25 * (1 - i / tr.length)})`;
      c.beginPath(); c.arc(tr[i].x, tr[i].y, r * (1 - i / tr.length) * 0.8, 0, Math.PI * 2); c.fill();
    }
    const g = c.createRadialGradient(o.x, o.y, 2, o.x, o.y, r * 1.5);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, '#9dffd8'); g.addColorStop(1, 'rgba(40,220,160,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(o.x, o.y, r * 1.5, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 2; c.setLineDash([6, 8]);
    c.beginPath(); c.arc(o.x, o.y, r * SCORE.trackHitbox, t * 2, t * 2 + Math.PI * 2); c.stroke();
    c.setLineDash([]);
    lifeRing(c, o.x, o.y, r * SCORE.trackHitbox, Math.min(1, o.hp / o.popTime), '#9dffd8');
  }
  c.restore();
}

/** Title-screen life: slow floating orbs and twinkles behind the menu. */
function ambient(c, t) {
  for (let i = 0; i < 9; i++) {
    const x = (i * 157 + t * (14 + i * 3)) % (W + 120) - 60;
    const y = 160 + ((i * 89) % 420) + Math.sin(t * 1.3 + i) * 22;
    const r = 10 + (i % 4) * 6;
    const g = c.createRadialGradient(x, y, 1, x, y, r * 2.2);
    g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.4, 'rgba(127,227,255,0.45)'); g.addColorStop(1, 'rgba(127,227,255,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r * 2.2, 0, Math.PI * 2); c.fill();
  }
  c.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 40; i++) {
    const a = 0.5 + 0.5 * Math.sin(t * 3 + i * 1.7);
    c.globalAlpha = a * 0.7;
    c.fillRect((i * 331) % W, (i * 173) % H, 2, 2);
  }
  c.globalAlpha = 1;
}

function crosshair(c, x, y, pulse, color = '#ffffff') {
  c.save();
  c.translate(x, y);
  const s = 1 + pulse * 0.35;
  c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 5;
  const arms = () => { c.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(dx * 7 * s, dy * 7 * s); c.lineTo(dx * 18 * s, dy * 18 * s); } c.stroke(); };
  arms();
  c.strokeStyle = color; c.lineWidth = 2.5; arms();
  c.fillStyle = color;
  c.beginPath(); c.arc(0, 0, 2.5, 0, Math.PI * 2); c.fill();
  c.restore();
}

function text(c, s, x, y, size, color, align = 'center', weight = 800) {
  c.font = `${weight} ${size}px "Rajdhani", "Segoe UI", system-ui, sans-serif`;
  c.textAlign = /** @type {CanvasTextAlign} */ (align);
  c.textBaseline = 'middle';
  c.fillStyle = 'rgba(0,0,0,0.35)';
  c.fillText(s, x + 2, y + 3);
  c.fillStyle = color;
  c.fillText(s, x, y);
}

/**
 * @param {CanvasRenderingContext2D} c
 * @param {import('./sim.js').Game} g
 * @param {number} shownScore
 * @param {import('./fx.js').Fx} fx
 */
function hud(c, g, shownScore, fx) {
  c.fillStyle = 'rgba(4,10,30,0.45)';
  c.fillRect(0, 0, W, 84);
  text(c, Math.round(shownScore).toLocaleString('en-US'), 36, 44, 46 + 14 * fx.scorePop, fx.scorePop > 0.5 ? '#e6fbff' : '#ffffff', 'left');
  text(c, 'SCORE', 38, 14 + 2, 14, 'rgba(255,255,255,0.6)', 'left', 700);
  // Combo meter.
  const mult = multFor(g.combo);
  const into = mult >= SCORE.maxMult ? 1 : (g.combo % SCORE.comboStep) / SCORE.comboStep;
  text(c, `x${mult}`, W / 2, 34, 40 + (fx.callout ? 18 * Math.max(0, 1 - fx.callout.t * 3) : 0), mult >= SCORE.maxMult ? '#ffe27a' : '#bff3ff');
  c.fillStyle = 'rgba(255,255,255,0.15)'; c.fillRect(W / 2 - 90, 62, 180, 7);
  c.fillStyle = mult >= SCORE.maxMult ? '#ffe27a' : '#7fe3ff'; c.fillRect(W / 2 - 90, 62, 180 * into, 7);
  text(c, `${g.combo} STREAK`, W / 2 + 140, 36, 16, 'rgba(255,255,255,0.7)', 'left', 700);
  // Trials and clock.
  STAGES.forEach((st, i) => {
    const x = W - 420 + i * 112;
    const active = g.phase === 'play' && i === g.stageIdx;
    const done = i < g.stageIdx;
    c.fillStyle = active ? 'rgba(127,227,255,0.25)' : 'rgba(255,255,255,0.07)';
    c.fillRect(x, 18, 102, 30);
    if (active) { c.fillStyle = '#7fe3ff'; c.fillRect(x, 46, 102 * stageProgress(g), 3); }
    if (done) { c.fillStyle = 'rgba(127,227,255,0.6)'; c.fillRect(x, 46, 102, 3); }
    text(c, st.name, x + 51, 33, 18, active ? '#ffffff' : done ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.35)', 'center', 800);
  });
  const left = Math.max(0, timeLeft(g));
  text(c, `${Math.ceil(left)}s`, W - 36, 34, 32 + 12 * fx.warn, fx.warn > 0 || left < 10 ? '#ffb3c1' : '#ffffff', 'right');
  if (fx.warn > 0) { c.fillStyle = `rgba(255,77,109,${0.25 * fx.warn})`; c.fillRect(0, 80, W, 4); }
  text(c, STAGES[g.stageIdx].skill.toUpperCase(), W - 255, 68, 14, 'rgba(255,255,255,0.6)', 'center', 700);
}

/**
 * Draw a frame.
 * @param {CanvasRenderingContext2D} c
 * @param {{screen:string, game: import('./sim.js').Game | null, fx: import('./fx.js').Fx, time:number, pointer:{x:number,y:number}, shownScore:number, crosshair:boolean}} v
 */
export function render(c, v) {
  const g = v.game;
  const fx = v.fx;
  const stageIdx = g && g.phase !== 'countdown' ? g.stageIdx : 0;
  c.save();
  if (fx.shake > 0) {
    const s = fx.shake * fx.shake * 14;
    c.translate((Math.random() * 2 - 1) * s, (Math.random() * 2 - 1) * s);
  }
  sky(c, PALETTES[stageIdx], v.time, fx.lightning, fx.energy);
  if (v.screen === 'title' || v.screen === 'results') ambient(c, v.time);

  if (g && (v.screen === 'game' || v.screen === 'attract')) {
    for (const o of g.targets) drawTarget(c, o, g.t, fx.trails);
    for (const r of fx.rings) {
      c.strokeStyle = r.color; c.globalAlpha = Math.max(0, r.life / 0.4); c.lineWidth = r.w;
      c.beginPath(); c.arc(r.x, r.y, r.r, 0, Math.PI * 2); c.stroke();
    }
    c.globalAlpha = 1;
    for (const p of fx.particles) { c.globalAlpha = p.life / p.max; c.fillStyle = p.color; c.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
    c.globalAlpha = 1;
    for (const f of fx.floats) { c.globalAlpha = Math.min(1, f.life * 2); text(c, f.text, f.x, f.y, f.size, f.color); }
    c.globalAlpha = 1;
    hud(c, g, v.shownScore, fx);
    if (g.phase === 'countdown') {
      const n = Math.ceil(g.countdown);
      const k = g.countdown - Math.floor(g.countdown);
      text(c, String(n), W / 2, H / 2 - 10, 140 + 60 * k, '#ffffff');
      text(c, `${STAGES[0].name} TRIAL FIRST: ${STAGES[0].hint.toUpperCase()}`, W / 2, H / 2 + 110, 26, '#bff3ff');
    }
    if (fx.banner) {
      const b = fx.banner;
      c.globalAlpha = b.t < 0.2 ? b.t / 0.2 : b.t > 1.8 ? Math.max(0, (2.2 - b.t) / 0.4) : 1;
      c.fillStyle = 'rgba(4,10,30,0.55)';
      c.fillRect(0, H / 2 - 80, W, b.hint ? 160 : 120);
      text(c, b.text, W / 2 + (1 - Math.min(1, b.t / 0.2)) * -120, H / 2 - 22, 84, '#ffffff');
      if (b.hint) text(c, b.hint.toUpperCase(), W / 2, H / 2 + 44, 28, '#bff3ff', 'center', 700);
      c.globalAlpha = 1;
    }
    if (fx.callout) {
      const k = fx.callout.t;
      const sc = k < 0.12 ? 0.6 + (k / 0.12) * 0.6 : 1.2 - Math.min(0.2, (k - 0.12) * 0.8);
      c.globalAlpha = k > 0.8 ? Math.max(0, (1.1 - k) / 0.3) : 1;
      text(c, fx.callout.text, W / 2, 140 - k * 20, 54 * sc, fx.callout.color);
      c.globalAlpha = 1;
    }
    if (v.crosshair) crosshair(c, v.pointer.x, v.pointer.y, fx.crossPulse);
  }
  c.restore();
  if (fx.flash > 0) { c.globalAlpha = Math.min(0.6, fx.flash); c.fillStyle = fx.flashColor; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
  // Vignette.
  const vg = c.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,20,0.45)');
  c.fillStyle = vg; c.fillRect(0, 0, W, H);
}
