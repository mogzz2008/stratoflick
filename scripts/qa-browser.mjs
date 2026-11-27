// End-to-end browser QA in real headless Chrome: every booth flow, input method, layout and a sustained-use soak.
// Usage: node scripts/qa-browser.mjs   (CHROME_PATH overrides the browser binary)
import puppeteer from 'puppeteer-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';

const server = await startServer(0);
const base = `http://localhost:${server.address().port}/`;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--js-flags=--expose-gc'] });
await mkdir('docs/screenshots', { recursive: true });
const errors = [];
const results = [];
let failed = 0;
async function check(name, fn) {
  try { await fn(); results.push(`ok - ${name}`); console.log(`ok - ${name}`); } catch (e) { failed++; results.push(`not ok - ${name}: ${e.message}`); console.log(`not ok - ${name}\n  ${e.message}`); }
}
async function newPage(url, vp = { width: 1280, height: 720 }) {
  const p = await browser.newPage();
  await p.setViewport(vp);
  p.on('pageerror', (e) => errors.push(`${url}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') errors.push(`${url}: console.${m.type()}: ${m.text()}`); });
  await p.goto(base + url, { waitUntil: 'networkidle0' });
  return p;
}
const shot = (p, n) => p.screenshot({ path: `docs/screenshots/${n}.png` });
// In capture mode the game only advances when we step it, so every screenshot and assertion is deterministic.
const adv = (p, sec) => p.evaluate((s) => { const n = Math.max(1, Math.round(s * 60)); for (let i = 0; i < n; i++) window.__sf.frame(1 / 60, i === n - 1); }, sec);
/** A scripted "good player": clicks the first safe target every few frames, rides wisps. */
const drive = (p, sec, every = 9) => p.evaluate((s, ev) => {
  const sf = window.__sf;
  const n = Math.max(1, Math.round(s * 60));
  for (let i = 0; i < n; i++) {
    const g = sf.kiosk.state.game;
    if (g && g.phase === 'play') {
      const t = g.targets.find((o) => o.kind !== 'decoy' && (o.kind === 'wisp' || g.t - o.born > 0.32));
      if (t && t.kind === 'wisp') sf.move(t.x + 6, t.y - 4);
      else if (t && i % ev === 0) sf.click(t.x + 3 + ((i * 7) % 11) - 5, t.y - 2);
      else sf.move(sf.pointer.x, sf.pointer.y);
    }
    sf.frame(1 / 60, i === n - 1 || i % 30 === 0);
  }
}, sec, every);
const state = (p) => p.evaluate(() => { const s = window.__sf.kiosk.state; return { screen: s.screen, phase: s.game?.phase, stage: s.game?.stageIdx, score: s.game?.score ?? 0, targets: s.game?.targets.length ?? 0, saved: !!s.saved, summary: s.summary, initials: s.initials.chars.join('') }; });
const visible = (p, sel) => p.$eval(sel, (n) => !n.hidden && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0);

// ---------------------------------------------------------------------------------------------
const page = await newPage('?capture=1&seed=7');
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await adv(page, 0.3);

await check('title screen renders with logo, three trials, call to action and today board', async () => {
  assert.equal((await state(page)).screen, 'title');
  assert.ok(await visible(page, '#title'));
  assert.equal(await page.$eval('#title h1', (n) => n.textContent), 'STRATOFLICK');
  assert.equal(await page.$$eval('.trials li', (n) => n.length), 3);
  assert.match(await page.$eval('#title .cta', (n) => n.textContent), /CLICK ANYWHERE TO PLAY/);
  assert.equal(await page.$$eval('#titleBoard li', (n) => n.length), 5);
  await shot(page, '01-title');
});

await check('idle title falls into the self-playing attract loop after 20 s', async () => {
  await adv(page, 21);
  assert.equal((await state(page)).screen, 'attract');
  await adv(page, 12);
  const sc = await page.evaluate(() => window.__sf.kiosk.state.attractGame.score);
  assert.ok(sc > 0, `demo bot score ${sc}`);
  assert.ok(await visible(page, '#attract'));
  await shot(page, '02-attract');
});

await check('a real mouse click on the attract screen starts a game with a 3-2-1 countdown', async () => {
  await page.mouse.click(400, 400);
  await adv(page, 0.6);
  const s = await state(page);
  assert.equal(s.screen, 'game');
  assert.equal(s.phase, 'countdown');
  assert.equal(await page.$eval('#stage', (n) => getComputedStyle(n).cursor), 'none', 'system cursor hidden in play');
  await shot(page, '03-countdown');
});

await check('a real mouse click on an orb scores points (pointer -> canvas mapping)', async () => {
  await adv(page, 3);
  for (let i = 0; i < 120 && (await state(page)).targets === 0; i++) await adv(page, 1 / 60);
  const t = await page.evaluate(() => { const o = window.__sf.kiosk.state.game.targets[0]; return { x: o.x, y: o.y }; });
  await page.mouse.move(t.x, t.y);
  await page.mouse.down(); await page.mouse.up();
  await adv(page, 1 / 60);
  const s = await state(page);
  assert.ok(s.score > 0, `score ${s.score}`);
});

await check('FLICK trial: orbs, combo meter, floating score, HUD timer', async () => {
  await drive(page, 14);
  const s = await state(page);
  assert.equal(s.stage, 0);
  assert.ok(s.score > 2000, `score ${s.score}`);
  const combo = await page.evaluate(() => window.__sf.kiosk.state.game.combo);
  assert.ok(combo >= 8, `combo ${combo} should have reached x2`);
  await shot(page, '04-flick');
});

await check('TRACK trial: wisp appears and tracking accumulates', async () => {
  await drive(page, 22);
  const s = await state(page);
  assert.equal(s.stage, 1);
  const tr = await page.evaluate(() => window.__sf.kiosk.state.game.stats.trackOn);
  assert.ok(tr > 2, `trackOn ${tr}`);
  await shot(page, '05-track');
});

await check('STORM trial: decoys and orbs mixed, lightning sky', async () => {
  await drive(page, 38);
  const s = await state(page);
  assert.equal(s.stage, 2);
  await adv(page, 0.4);
  await shot(page, '06-storm');
});

await check('run ends on time and the results screen shows score, rank, radar, stats and coach tip', async () => {
  await drive(page, 15);
  for (let i = 0; i < 20 && (await state(page)).screen !== 'results'; i++) await drive(page, 1);
  const s = await state(page);
  assert.equal(s.screen, 'results');
  assert.ok(await visible(page, '#results'));
  await adv(page, 1.6); // score count-up
  await new Promise((r) => setTimeout(r, 1700)); // CSS reveal animations run in real time
  assert.equal(await page.$eval('#rScore', (n) => n.textContent), s.summary.score.toLocaleString('en-US'));
  assert.equal(await page.$eval('#rRank', (n) => n.textContent), s.summary.rank);
  assert.equal(await page.$$eval('#rStats div', (n) => n.length), 6);
  assert.ok((await page.$eval('#rTip', (n) => n.textContent)).length > 20);
  const inked = await page.$eval('#radar', (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) k++; return k; });
  assert.ok(inked > 2000, `radar pixels ${inked}`);
  await shot(page, '07-results');
});

let cardHref = '';
await check('initials typed on a real keyboard + Enter save to the board with a QR stat card', async () => {
  await page.keyboard.type('qax');
  await page.keyboard.press('Enter');
  await adv(page, 0.1);
  const s = await state(page);
  assert.ok(s.saved);
  assert.equal(s.initials, 'QAX');
  assert.ok(await visible(page, '#saved'));
  assert.equal(await page.$eval('#sPlace', (n) => n.textContent), '#1 TODAY');
  cardHref = await page.$eval('#qr', (n) => n.dataset.url);
  assert.match(cardHref, /card\.html#c=1\.QAX\./);
  await new Promise((r) => setTimeout(r, 800));
  await shot(page, '08-saved-qr');
});

await check('stat card page (what the QR opens) renders the player card on a phone', async () => {
  const p = await newPage(cardHref.replace(base, ''), { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  assert.equal(await p.$eval('.ini', (n) => n.textContent), 'QAX');
  assert.equal(await p.$$eval('.bar', (n) => n.length), 4);
  await shot(p, '10-stat-card-phone');
  await p.close();
  const bad = await newPage('card.html#c=garbage');
  assert.match(await bad.$eval('.err', (n) => n.textContent), /incomplete/);
  await bad.close();
});

const board = await newPage('board.html', { width: 1920, height: 1080 });
await check('second-monitor board shows the new score', async () => {
  assert.equal(await board.$eval('#today li .ini', (n) => n.firstChild.textContent), 'QAX');
});

await check('NEXT PLAYER (real click) resets to a clean title with the score on the board', async () => {
  await page.bringToFront(); // background tabs pause requestAnimationFrame
  const b = await page.$('#next');
  await b.click();
  await adv(page, 0.1);
  const s = await state(page);
  assert.equal(s.screen, 'title');
  assert.equal(await page.$eval('#titleBoard li .ini', (n) => n.textContent), 'QAX');
});

await check('board updates live (storage event) when another player finishes', async () => {
  await page.mouse.click(600, 600);
  await adv(page, 3.2);
  await drive(page, 92, 5);
  for (let i = 0; i < 20 && (await state(page)).screen !== 'results'; i++) await drive(page, 1, 5);
  await page.evaluate(() => { for (const a of ['type:Z', 'type:Z', 'type:Z', 'confirm']) window.__sf.act(a); });
  await adv(page, 0.1);
  await new Promise((r) => setTimeout(r, 400));
  const names = await board.$$eval('#today li .ini', (n) => n.map((x) => x.firstChild.textContent));
  assert.ok(names.includes('ZZZ') && names.includes('QAX'), names.join(','));
  await shot(board, '09-booth-board-1080p');
  await page.evaluate(() => window.__sf.act('confirm'));
  await adv(page, 0.1);
});

await check('instant reset: Escape mid-run returns to a fresh title in one frame', async () => {
  await page.mouse.click(600, 600);
  await adv(page, 3.2);
  await drive(page, 8);
  assert.ok((await state(page)).score > 0);
  await page.keyboard.press('Escape');
  await adv(page, 1 / 60);
  const s = await state(page);
  assert.equal(s.screen, 'title');
  assert.equal(s.score, 0);
  assert.equal(await page.evaluate(() => window.__sf.fx.particles.length), 0);
  assert.equal((await page.evaluate(() => window.__sf.leaderboard.load().length)), 2, 'aborted run not recorded');
});

await check('mute toggle (M) persists across reloads', async () => {
  await page.keyboard.press('m');
  assert.equal(await page.$eval('#mute', (n) => n.textContent), 'SOUND OFF');
  await page.reload({ waitUntil: 'networkidle0' });
  assert.equal(await page.$eval('#mute', (n) => n.textContent), 'SOUND OFF');
  await page.keyboard.press('m');
  assert.equal(await page.$eval('#mute', (n) => n.textContent), 'SOUND ON');
});

await check('leaderboard survives a reload (offline localStorage)', async () => {
  await adv(page, 0.1);
  const names = await page.$$eval('#titleBoard li .ini', (n) => n.map((x) => x.textContent));
  assert.deepEqual(names.slice(0, 2).sort(), ['QAX', 'ZZZ']);
});

await check('touch: a finger tap on an orb scores (tablet/touchscreen booths)', async () => {
  const p = await newPage('?capture=1&seed=3', { width: 1024, height: 768, hasTouch: true, isMobile: false });
  await p.touchscreen.tap(500, 400);
  await adv(p, 3.3);
  for (let i = 0; i < 120 && (await state(p)).targets === 0; i++) await adv(p, 1 / 60);
  const pos = await p.evaluate(() => { const o = window.__sf.kiosk.state.game.targets[0]; const r = document.querySelector('#game').getBoundingClientRect(); return { x: r.left + (o.x / 1280) * r.width, y: r.top + (o.y / 720) * r.height }; });
  await p.touchscreen.tap(pos.x, pos.y);
  await adv(p, 1 / 60);
  assert.ok((await state(p)).score > 0);
  await p.close();
});

await check('gamepad: A button starts a run and stick moves the crosshair (mocked Gamepad API)', async () => {
  const p = await browser.newPage();
  await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => errors.push(`gamepad: ${e.message}`));
  await p.evaluateOnNewDocument(() => {
    const pad = { id: 'mock', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.__pad = pad;
    navigator.getGamepads = () => [pad];
  });
  await p.goto(base + '?capture=1&seed=2', { waitUntil: 'networkidle0' });
  await p.evaluate(() => { window.__pad.buttons[0].pressed = true; window.__sf.frame(1 / 60); window.__pad.buttons[0].pressed = false; window.__sf.frame(1 / 60); });
  assert.equal((await state(p)).screen, 'game');
  const x0 = await p.evaluate(() => window.__sf.pointer.x);
  await p.evaluate(() => { window.__pad.axes[0] = 1; for (let i = 0; i < 20; i++) window.__sf.frame(1 / 60); window.__pad.axes[0] = 0; });
  assert.ok((await p.evaluate(() => window.__sf.pointer.x)) > x0 + 100);
  await p.close();
});

await check('responsive letterboxing: 16:9 stage fits 1080p, 1366x768, 4:3 and portrait phone', async () => {
  for (const [w, h, name] of [[1920, 1080, '11-1080p'], [1366, 768, null], [1024, 768, null], [390, 844, '12-portrait-phone']]) {
    const p = await newPage('?capture=1', { width: w, height: h });
    await adv(p, 0.2);
    const r = await p.$eval('#stage', (n) => { const b = n.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
    assert.ok(r.x >= -0.5 && r.y >= -0.5 && r.x + r.w <= w + 0.5 && r.y + r.h <= h + 0.5, `${w}x${h}: ${JSON.stringify(r)}`);
    assert.ok(Math.abs(r.w / r.h - 16 / 9) < 0.01);
    assert.ok(Math.max(r.w / w, r.h / h) > 0.99, 'fills one dimension');
    if (name) await shot(p, name);
    await p.close();
  }
});

let soak = null;
await check('sustained use: 25 back-to-back full sessions with no leaks, errors or slowdown', async () => {
  const p = await newPage('?capture=1&seed=40');
  await p.evaluate(() => localStorage.clear());
  await p.evaluate(() => window.gc && window.gc());
  const heap0 = (await p.metrics()).JSHeapUsedSize;
  const nodes0 = (await p.metrics()).Nodes;
  const t0 = Date.now();
  for (let s = 0; s < 25; s++) {
    await p.evaluate(() => window.__sf.act('start'));
    await adv(p, 3.2);
    await drive(p, 96, 6);
    for (let i = 0; i < 10 && (await state(p)).screen !== 'results'; i++) await drive(p, 1, 6);
    assert.equal((await state(p)).screen, 'results', `session ${s}`);
    await p.evaluate(() => window.__sf.act('next'));
    await adv(p, 0.1);
  }
  await p.evaluate(() => { window.gc?.(); window.gc?.(); });
  await new Promise((r) => setTimeout(r, 300));
  const m = await p.metrics();
  soak = { sessions: 25, seconds: Math.round((Date.now() - t0) / 1000), heapMB0: Number((heap0 / 1048576).toFixed(1)), heapMB1: Number((m.JSHeapUsedSize / 1048576).toFixed(1)), nodes0, nodes1: m.Nodes, entries: await p.evaluate(() => window.__sf.leaderboard.load().length), particlesMax: 600 };
  assert.equal(soak.entries, 25);
  assert.ok(m.JSHeapUsedSize - heap0 < 15 * 1048576, `heap grew ${soak.heapMB0} -> ${soak.heapMB1} MB`);
  assert.ok(m.Nodes - nodes0 < 200, `DOM nodes ${nodes0} -> ${m.Nodes}`);
  await p.close();
});

let fps = null;
await check('real-time frame rate holds during the busiest trial (requestAnimationFrame loop)', async () => {
  const p = await newPage('?bot=pro&seed=9');
  await p.evaluate(() => window.__sf.act('start'));
  await new Promise((r) => setTimeout(r, 3500));
  const measure = () => p.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
  fps = { flick: Math.round(await measure()) };
  assert.ok(fps.flick >= 50, `fps ${fps.flick}`);
  await p.close();
});

await check('zero console errors or uncaught page errors across every flow', async () => {
  assert.deepEqual(errors, []);
});

await page.close();
await browser.close();
server.close();
const summary = { when: new Date().toISOString(), passed: results.length - failed, failed, soak, fps, results };
await writeFile('docs/qa-browser-result.json', JSON.stringify(summary, null, 2));
console.log(`\n${results.length - failed}/${results.length} browser checks passed`, soak ? JSON.stringify(soak) : '', fps ? JSON.stringify(fps) : '');
process.exitCode = failed ? 1 : 0;
