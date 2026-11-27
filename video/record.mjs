// Records the demo footage frame-by-frame from the real game in capture mode (deterministic, smooth 30 fps),
// and logs every game event on the video timeline so the real procedural SFX can be rendered offline.
// Usage: node video/record.mjs   -> video/frames/*.jpg, video/timeline.json
import puppeteer from 'puppeteer-core';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { startServer } from '../scripts/serve.mjs';

const FPS = 30;
const server = await startServer(0);
const base = `http://localhost:${server.address().port}/`;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'], protocolTimeout: 600000 });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on('pageerror', (e) => { console.error('pageerror', e.message); process.exitCode = 1; });
await rm('video/frames', { recursive: true, force: true });
await mkdir('video/frames', { recursive: true });

await page.goto(`${base}?capture=1&bot=pro&seed=12`, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });

// Fill today's board with genuine bot-played runs (mixed skill), so the booth board has competition on screen.
await page.evaluate(() => {
  const sf = window.__sf;
  const names = ['JET', 'AIM', 'NOV', 'ZAP', 'KAI', 'LUX'];
  for (const n of names) {
    sf.act('start');
    for (let i = 0; i < 60 * 120 && sf.screen !== 'results'; i++) sf.frame(1 / 60, false);
    for (const ch of n) sf.act(`type:${ch}`);
    sf.act('confirm'); sf.frame(1 / 60, false);
    sf.act('confirm'); sf.frame(1 / 60, false);
  }
});

let n = 0;
const timeline = { fps: FPS, marks: {}, events: [] };
const now = () => n / FPS;
const mark = (k) => { timeline.marks[k] = Number(now().toFixed(3)); console.log(k, timeline.marks[k]); };
async function grab(sec, perFrame) {
  const frames = Math.round(sec * FPS);
  for (let f = 0; f < frames; f++) {
    if (perFrame) await perFrame(f);
    const out = await page.evaluate(() => {
      const sf = window.__sf;
      const ev = [];
      for (let k = 0; k < 2; k++) {
        sf.frame(1 / 60, k === 1);
        for (const e of sf.lastEvents) ev.push({ ...e, combo: sf.lastCombo });
      }
      return { ev, screen: sf.screen };
    });
    for (const e of out.ev) timeline.events.push({ t: Number(now().toFixed(3)), ...e });
    await page.screenshot({ path: `video/frames/${String(n).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 });
    n++;
    if (out.screen === 'results' && !timeline.marks.results) mark('results');
  }
}

mark('title');
await new Promise((r) => setTimeout(r, 900)); // let the CSS intro play
await grab(4.5);
// Fast-forward the idle wait (not recorded), then show the attract loop.
await page.evaluate(() => { for (let i = 0; i < 60 * 20; i++) window.__sf.frame(1 / 60, false); });
await page.evaluate(() => { for (let i = 0; i < 60 * 4; i++) window.__sf.frame(1 / 60, false); }); // demo bot gets going
mark('attract');
await grab(6);
mark('start');
await page.evaluate(() => window.__sf.act('start'));
let guard = 0;
while (!timeline.marks.results && guard++ < 140) await grab(1);
await grab(2.2); // count-up
mark('initials');
const letters = ['S', 'K', 'Y'];
await grab(1.8, async (f) => { if (f % 12 === 6 && letters.length) { const ch = letters.shift(); await page.evaluate((c) => window.__sf.act(`type:${c}`), ch); } });
await page.evaluate(() => window.__sf.act('confirm'));
mark('saved');
await grab(3.5);
timeline.total = Number(now().toFixed(3));
const s = await page.evaluate(() => window.__sf.kiosk.state.saved);
timeline.saved = s;
timeline.cardUrl = await page.$eval('#qr', (q) => q.dataset.url);
await writeFile('video/timeline.json', JSON.stringify(timeline, null, 1));

// Stills: live booth board and the phone stat card.
const board = await browser.newPage();
await board.setViewport({ width: 1280, height: 720 });
await board.goto(`${base}board.html`, { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 600));
await board.screenshot({ path: 'video/board.png' });
const phone = await browser.newPage();
await phone.setViewport({ width: 390, height: 760, deviceScaleFactor: 1.5, isMobile: true });
await phone.goto(timeline.cardUrl.replace(/^https?:\/\/[^/]+\//, base), { waitUntil: 'networkidle0' });
await phone.screenshot({ path: 'video/card-phone.png' });
console.log('frames', n, 'seconds', timeline.total, 'events', timeline.events.length, 'saved', JSON.stringify(s));
await browser.close();
server.close();
