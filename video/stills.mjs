// Renders the explainer slides (video/slides.html) to PNG stills for the demo edit.
import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
for (const id of ['booth', 'jetbrains', 'balance', 'end']) {
  await page.goto(`${pathToFileURL(resolve('video/slides.html')).href}#${id}`, { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await page.screenshot({ path: `video/slide-${id}.png` });
}
await browser.close();
