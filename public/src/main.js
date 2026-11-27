// Browser shell: wires input (mouse, touch, keyboard, gamepad), audio, rendering and the DOM overlays to the kiosk.
import { H, KIOSK, STAGES, W } from './config.js';
import { createKiosk, LETTERS } from './kiosk.js';
import { createLeaderboard, dayKey, memoryStorage } from './leaderboard.js';
import { createBot } from './bot.js';
import { createAudio } from './audio.js';
import { applyEvents, createFx, resetFx, updateFx } from './fx.js';
import { render } from './render.js';
import { coachTip } from './sim.js';
import { cardUrl, encodeCard } from './share.js';
import qrcode from '../vendor/qrcode.js';

const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture'); // deterministic frame stepping for automated QA / video capture
const BOT = params.get('bot'); // e.g. ?bot=pro lets the playtest bot drive real games (demo footage)
const DEBUG = params.has('debug');

/** @type {Storage | ReturnType<typeof memoryStorage>} */
let storage;
try { localStorage.setItem('stratoflick.probe', '1'); storage = localStorage; } catch { storage = memoryStorage(); }
const leaderboard = createLeaderboard(storage);
const seedBase = Number(params.get('seed')) || 0;
let seedN = 0;
const kiosk = createKiosk({ leaderboard, seed: seedBase ? () => seedBase + seedN++ : undefined });
const audio = createAudio();
const fx = createFx();
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('stratoflick') : null;

const $ = (sel) => /** @type {HTMLElement} */ (document.querySelector(sel));
/** Every DOM node the game touches, looked up once at startup. */
const ui = {
  attractBest: $('#attractBest'),
  attractBoard: $('#attractBoard'),
  autoReset: $('#autoReset'),
  debug: $('#debug'),
  entry: $('#entry'),
  game: $('#game'),
  mute: $('#mute'),
  next: $('#next'),
  ok: $('#ok'),
  qr: $('#qr'),
  rPlace: $('#rPlace'),
  rRank: $('#rRank'),
  rScore: $('#rScore'),
  rStages: $('#rStages'),
  rStats: $('#rStats'),
  rTip: $('#rTip'),
  rTipSkill: $('#rTipSkill'),
  radar: $('#radar'),
  results: $('#results'),
  sAll: $('#sAll'),
  sPlace: $('#sPlace'),
  saved: $('#saved'),
  skip: $('#skip'),
  staff: $('#staff'),
  stage: $('#stage'),
  titleBoard: $('#titleBoard'),
  toast: $('#toast'),
};
const canvas = /** @type {HTMLCanvasElement} */ (ui.game);
const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));
const stageEl = ui.stage;

// ---------- layout: fixed 1280x720 logical stage, letterboxed to any booth display ----------
function fit() {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  stageEl.style.transform = `translate(-50%, -50%) scale(${s})`;
  const dpr = Math.min(2, (window.devicePixelRatio || 1) * s);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', fit);
fit();

// ---------- input ----------
const pointer = { x: W / 2, y: H / 2 };
let pendingFire = false;
let active = false;
/** @type {string[]} */
let actions = [];
let botAct = null;

function toLogical(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
}
stageEl.addEventListener('pointermove', (e) => { Object.assign(pointer, toLogical(e)); active = true; });
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  Object.assign(pointer, toLogical(e));
  audio.unlock();
  pendingFire = true;
  active = true;
  e.preventDefault();
});
stageEl.addEventListener('contextmenu', (e) => e.preventDefault());
// Overlay clicks (title / attract) start a game.
for (const id of ['#title', '#attract']) $(id).addEventListener('pointerdown', (e) => { if (e.button === 0) { audio.unlock(); Object.assign(pointer, toLogical(e)); actions.push('start'); } });

const KEYMAP = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'confirm', Backspace: 'back' };
window.addEventListener('keydown', (e) => {
  active = true;
  audio.unlock();
  if (e.key === 'Escape' || (e.shiftKey && e.key === 'R')) { actions.push('reset'); return; }
  if (e.shiftKey && e.key === 'X') { staffClear(); return; }
  if (e.key === 'F' && e.shiftKey) { toggleFullscreen(); return; }
  const scr = kiosk.state.screen;
  if (scr === 'results') {
    if (KEYMAP[e.key]) actions.push(KEYMAP[e.key]);
    else if (/^[a-z0-9]$/i.test(e.key)) actions.push(`type:${e.key}`);
    else if (e.key === ' ') actions.push(kiosk.state.saved ? 'confirm' : 'up');
    e.preventDefault();
    return;
  }
  if (e.key === 'm' || e.key === 'M') { setMute(audio.toggleMute()); return; }
  if (e.key === 'f') { toggleFullscreen(); return; }
  if ((e.key === ' ' || e.key === 'Enter') && (scr === 'title' || scr === 'attract')) { actions.push('start'); e.preventDefault(); }
  if (e.key === ' ' && scr === 'game') { pendingFire = true; e.preventDefault(); } // spacebar fires too
});

let lastPad = /** @type {boolean[]} */ ([]);
function pollGamepad(dt) {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const p = pads && Array.from(pads).find(Boolean);
  if (!p) return;
  const [ax, ay] = [p.axes[0] || 0, p.axes[1] || 0];
  const mag = Math.hypot(ax, ay);
  if (mag > 0.15) {
    const sp = 1100 * mag * mag * dt;
    pointer.x = Math.max(0, Math.min(W, pointer.x + (ax / mag) * sp));
    pointer.y = Math.max(0, Math.min(H, pointer.y + (ay / mag) * sp));
    active = true;
  }
  const pressed = p.buttons.map((b) => b.pressed);
  const edge = (i) => pressed[i] && !lastPad[i];
  const scr = kiosk.state.screen;
  if (edge(0)) { active = true; if (scr === 'game') pendingFire = true; else if (scr === 'results') actions.push('confirm'); else actions.push('start'); }
  if (edge(9)) actions.push(scr === 'results' ? 'next' : 'start');
  if (pressed[8] && edge(9)) actions.push('reset');
  if (scr === 'results') { if (edge(12)) actions.push('up'); if (edge(13)) actions.push('down'); if (edge(14)) actions.push('left'); if (edge(15)) actions.push('right'); }
  lastPad = pressed;
}

// Hidden staff corner for touch-only booths: hold the top-right corner for 3 seconds to reset.
let staffHold = /** @type {ReturnType<typeof setTimeout> | null} */ (null);
ui.staff.addEventListener('pointerdown', () => { staffHold = setTimeout(() => actions.push('reset'), 3000); });
ui.staff.addEventListener('pointerup', () => { if (staffHold) clearTimeout(staffHold); });
let clearArmed = 0;
function staffClear() {
  if (Date.now() - clearArmed < 3000) { leaderboard.clearToday(); broadcast(); renderBoards(); toast("Today's board cleared"); clearArmed = 0; } else { clearArmed = Date.now(); toast("Press Shift+X again to clear today's board"); }
}
function toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else document.documentElement.requestFullscreen?.().catch(() => {}); }
function setMute(m) { ui.mute.textContent = m ? 'SOUND OFF' : 'SOUND ON'; ui.mute.setAttribute('aria-pressed', String(m)); }
ui.mute.addEventListener('click', (e) => { e.stopPropagation(); setMute(audio.toggleMute()); });
ui.mute.addEventListener('pointerdown', (e) => e.stopPropagation());
setMute(audio.muted);
let toastTimer = 0;
function toast(msg) { const t = ui.toast; t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { t.hidden = true; }, 2500); }
const broadcast = () => channel?.postMessage({ type: 'board' });

// ---------- DOM overlays ----------
const fmt = (n) => Math.round(n).toLocaleString('en-US');
function boardRows(list, n) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    const e = list[i];
    rows.push(`<li class="${i === 0 && e ? 'top' : ''}"><span class="pos">${i + 1}</span><span class="ini">${e ? e.initials : '---'}</span><span class="sc">${e ? fmt(e.score) : ''}</span></li>`);
  }
  return rows.join('');
}
function renderBoards() {
  const today = leaderboard.today(KIOSK.boardSize);
  ui.titleBoard.innerHTML = boardRows(today, 5);
  ui.attractBoard.innerHTML = boardRows(today, 8);
  const best = today[0];
  ui.attractBest.textContent = best ? `TODAY'S BEST: ${best.initials} ${fmt(best.score)}` : 'NO SCORES YET TODAY: BE THE FIRST';
}

function showScreen(name) {
  for (const id of ['title', 'attract', 'results']) $(`#${id}`).hidden = id !== name;
  stageEl.dataset.screen = name;
  if (name === 'title' || name === 'attract') renderBoards();
}

function renderInitials() {
  const it = kiosk.state.initials;
  const slots = document.querySelectorAll('#initials .slot');
  slots.forEach((el, i) => { el.querySelector('.ch').textContent = it.chars[i]; el.classList.toggle('cur', i === it.cursor); });
}

function drawRadar(cv, skills) {
  const c = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
  const s = cv.height;
  const cx = cv.width / 2;
  const cy = s / 2;
  const R = s * 0.28;
  const axes = [['FLICK', skills.flick], ['REACTION', skills.reaction], ['TRACKING', skills.tracking], ['DISCIPLINE', skills.discipline]];
  const pt = (i, k) => { const a = -Math.PI / 2 + (i / axes.length) * Math.PI * 2; return [cx + Math.cos(a) * R * k, cy + Math.sin(a) * R * k]; };
  c.clearRect(0, 0, cv.width, s);
  c.strokeStyle = 'rgba(255,255,255,0.18)';
  c.lineWidth = 1;
  for (let k = 1; k <= 4; k++) {
    c.beginPath();
    axes.forEach((_, i) => c.lineTo(...pt(i, k / 4)));
    c.closePath(); c.stroke();
  }
  c.beginPath();
  axes.forEach(([, v], i) => c.lineTo(...pt(i, Math.max(0.04, v / 100))));
  c.closePath();
  c.fillStyle = 'rgba(127,227,255,0.35)'; c.fill();
  c.strokeStyle = '#7fe3ff'; c.lineWidth = 3; c.stroke();
  c.textAlign = 'center'; c.textBaseline = 'middle';
  axes.forEach(([n, v], i) => {
    const [x, y] = pt(i, 1.45);
    c.fillStyle = 'rgba(230,246,255,0.75)'; c.font = '700 14px system-ui, sans-serif'; c.fillText(n, x, y - 10);
    c.fillStyle = '#ffffff'; c.font = '900 22px system-ui, sans-serif'; c.fillText(String(v), x, y + 10);
  });
}

function drawQr(cv, text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const c = cv.getContext('2d');
  const cell = Math.floor(cv.width / (n + 4));
  const off = Math.floor((cv.width - cell * n) / 2);
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = '#04102a';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) c.fillRect(off + col * cell, off + r * cell, cell, cell);
}

function showResults() {
  const s = /** @type {import('./sim.js').Summary} */ (kiosk.state.summary);
  countUp = { t: 0, to: s.score };
  ui.rScore.textContent = '0';
  ui.rRank.textContent = s.rank;
  ui.rStats.innerHTML = [
    ['Accuracy', `${s.accuracy}%`], ['Avg reaction', s.reactionMs ? `${s.reactionMs} ms` : '-'], ['Tracking', `${s.trackingPct}%`],
    ['Discipline', `${s.disciplinePct}%`], ['Best streak', String(s.bestCombo)], ['Bullseyes', String(s.bullseyes)],
  ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  ui.rStages.innerHTML = STAGES.map((st, i) => `<span>${st.name} <b>${fmt(s.stageScores[i])}</b></span>`).join('');
  drawRadar(/** @type {HTMLCanvasElement} */ (ui.radar), s.skills);
  const tip = coachTip(s);
  ui.rTip.textContent = tip.tip;
  ui.rTipSkill.textContent = `COACH TIP · ${tip.skill.toUpperCase()}`;
  ui.rPlace.textContent = `That's #${kiosk.state.previewPlace} today. Enter your initials:`;
  ui.entry.hidden = false;
  ui.saved.hidden = true;
  renderInitials();
}

function showSaved() {
  const st = kiosk.state;
  const sv = /** @type {import('./leaderboard.js').AddResult} */ (st.saved);
  const s = /** @type {import('./sim.js').Summary} */ (st.summary);
  ui.entry.hidden = true;
  ui.saved.hidden = false;
  ui.sPlace.textContent = `#${sv.todayPlace} TODAY`;
  ui.sAll.textContent = `#${sv.allTimePlace} all-time · ${sv.todayCount} ${sv.todayCount === 1 ? 'player' : 'players'} today`;
  const url = cardUrl(params.get('share') || location.href, encodeCard(s, sv.entry.initials, sv.entry.day));
  ui.qr.dataset.url = url;
  drawQr(/** @type {HTMLCanvasElement} */ (ui.qr), url);
  broadcast();
}

// Results-screen buttons (mouse-only friendly).
document.querySelectorAll('#initials .slot').forEach((el, i) => {
  el.querySelector('.up').addEventListener('click', () => actions.push(`slot:${i}`, 'up'));
  el.querySelector('.dn').addEventListener('click', () => actions.push(`slot:${i}`, 'down'));
  el.querySelector('.ch').addEventListener('click', () => actions.push(`slot:${i}`));
});
ui.ok.addEventListener('click', () => actions.push('confirm'));
ui.next.addEventListener('click', () => actions.push('next'));
ui.skip.addEventListener('click', () => actions.push('next'));
ui.results.addEventListener('pointerdown', () => { active = true; audio.unlock(); });

// ---------- main loop ----------
let time = 0;
let shownScore = 0;
let lastScreen = '';
let lastSaved = /** @type {any} */ (null);
let lastInitials = '';
/** Results score count-up animation. */
let countUp = { t: 1, to: 0 };
const fpsWin = [];

/**
 * @param {number} dt
 * @param {boolean} [draw] skip drawing (fast-forward in capture mode)
 */
function frame(dt, draw = true) {
  time += dt;
  pollGamepad(dt);
  const st0 = kiosk.state;
  // Hitstop: freeze the simulation for a few frames on big hits (rendering and effects keep running).
  const frozen = fx.hitstop > 0 && st0.screen === 'game';
  if (fx.hitstop > 0) fx.hitstop -= dt;
  const fire = frozen ? false : pendingFire;
  if (!frozen) pendingFire = false;
  let input = { x: pointer.x, y: pointer.y, fire, active, actions };
  if (BOT && st0.screen === 'game' && st0.game && !frozen) {
    botAct = botAct || createBot(/** @type {import('./bot.js').ProfileName} */ (BOT), 77);
    const b = botAct(st0.game, dt);
    Object.assign(pointer, { x: b.x, y: b.y });
    input = { ...input, x: b.x, y: b.y, fire: b.fire, active: true };
  }
  const { events } = frozen && !actions.includes('reset') ? { events: [] } : kiosk.update(dt, input);
  actions = [];
  active = false;

  const st = kiosk.state;
  /** @type {import('./sim.js').Game | null} */
  const g = st.screen === 'attract' ? st.attractGame : st.game;
  if (st.screen !== lastScreen || (st.screen === 'attract' && st !== st0) || (st.screen === 'game' && st !== st0)) {
    if (st.screen !== 'game' && st.screen !== 'attract') resetFx(fx);
    if (st !== st0) { resetFx(fx); botAct = null; shownScore = 0; }
    showScreen(st.screen);
    if (st.screen === 'results') { showResults(); audio.music(false); }
    lastScreen = st.screen;
  }
  if (st.screen === 'results') {
    const ini = st.initials.chars.join('') + st.initials.cursor;
    if (ini !== lastInitials) { renderInitials(); lastInitials = ini; }
    if (st.saved && st.saved !== lastSaved) showSaved();
    if (countUp.t < 1) {
      countUp.t = Math.min(1, countUp.t + dt / 1.4);
      const e = 1 - (1 - countUp.t) ** 3;
      ui.rScore.textContent = fmt(countUp.to * e);
      if (countUp.t >= 1) audio.play({ type: 'gold' });
    }
    ui.autoReset.textContent = `Next player in ${Math.max(0, Math.ceil(KIOSK.resultsIdle - st.idle))}s`;
  }
  lastSaved = st.saved;

  if (st.screen === 'game') {
    for (const e of events) audio.play(e, g ? g.combo : 0);
    audio.music(true, g && g.phase === 'play' ? g.stageIdx : 0);
  } else if (st.screen !== 'results') audio.music(false);

  hooks.lastEvents = st.screen === 'game' ? events : [];
  hooks.lastCombo = g ? g.combo : 0;
  applyEvents(fx, events, { stages: STAGES });
  updateFx(fx, dt, g);
  if (g) shownScore += (g.score - shownScore) * Math.min(1, dt * 12);
  if (draw) render(ctx, { screen: st.screen, game: g, fx, time, pointer: st.screen === 'attract' && g ? g.pointer : pointer, shownScore, crosshair: st.screen === 'game' || st.screen === 'attract' });
  if (DEBUG) {
    fpsWin.push(dt); if (fpsWin.length > 60) fpsWin.shift();
    ui.debug.textContent = `${Math.round(fpsWin.length / fpsWin.reduce((a, b) => a + b, 0))} fps · particles ${fx.particles.length} · sessions ${kiosk.sessions}`;
  }
}

if (DEBUG) ui.debug.hidden = false;
showScreen('title');
lastScreen = 'title';
window.addEventListener('storage', (e) => { if (e.key === 'stratoflick.v1.board') renderBoards(); });

/** Test / capture hooks (read-only views plus frame stepping in capture mode). */
const hooks = {
  /** @type {import('./sim.js').GameEvent[]} */ lastEvents: [],
  lastCombo: 0,
  kiosk, leaderboard, fx, pointer, dayKey, LETTERS,
  get screen() { return kiosk.state.screen; },
  /** Queue a kiosk action ('start', 'reset', 'confirm', 'type:A', 'next', ...). */
  act: (a) => { actions.push(a); },
  /** Click at logical coordinates on the next frame. */
  click: (x, y) => { Object.assign(pointer, { x, y }); pendingFire = true; active = true; },
  /** Move the crosshair to logical coordinates (counts as player activity). */
  move: (x, y) => { Object.assign(pointer, { x, y }); active = true; },
  frame,
};
Object.defineProperty(window, '__sf', { value: hooks });

if (!CAPTURE) {
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frame(dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
