import test from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import qrcode from '../public/vendor/qrcode.js';
import { cardUrl, decodeCard, encodeCard } from '../public/src/share.js';
import { createGame, step, summarize } from '../public/src/sim.js';
import { createBot, playRun } from '../public/src/bot.js';

const summary = summarize(playRun(createGame({ seed: 4 }), createBot('regular', 4), step).game);

test('stat card token round-trips every field', () => {
  const tok = encodeCard(summary, 'ACE', '2027-01-10');
  const d = decodeCard(tok);
  assert.equal(d.initials, 'ACE');
  assert.equal(d.day, '2027-01-10');
  assert.equal(d.score, summary.score);
  assert.equal(d.accuracy, summary.accuracy);
  assert.equal(d.tracking, summary.skills.tracking);
  assert.equal(d.discipline, summary.skills.discipline);
});

test('tampered or junk tokens are rejected', () => {
  const tok = encodeCard(summary, 'ACE', '2027-01-10');
  assert.equal(decodeCard(''), null);
  assert.equal(decodeCard(tok.replace(/^1/, '2')), null);
  assert.equal(decodeCard(tok + '.5'), null);
  assert.equal(decodeCard(tok.replace('ACE', '<s>')), null);
  const parts = tok.split('.'); parts[4] = '150';
  assert.equal(decodeCard(parts.join('.')), null, 'accuracy > 100 is impossible');
});

test('card URL sits next to the game on any static host', () => {
  const u = cardUrl('https://example.github.io/stratoflick/?seed=1', 'TOKEN');
  assert.equal(u, 'https://example.github.io/stratoflick/card.html#c=TOKEN');
});

test('the QR code really decodes back to the card URL (verified with an independent decoder)', () => {
  const url = cardUrl('https://example.github.io/stratoflick/', encodeCard(summary, 'ACE', '2027-01-10'));
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const cell = 6;
  const size = (n + 8) * cell;
  const px = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue;
      for (let y = 0; y < cell; y++) {
        for (let x = 0; x < cell; x++) {
          const i = (((r + 4) * cell + y) * size + (c + 4) * cell + x) * 4;
          px[i] = px[i + 1] = px[i + 2] = 0;
        }
      }
    }
  }
  const out = jsQR(px, size, size);
  assert.ok(out, 'decoded');
  assert.equal(out.data, url);
});
