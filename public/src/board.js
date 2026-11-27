// Second-monitor leaderboard. Same origin + same localStorage as the game, so it works fully offline.
import { createLeaderboard, dayKey, STORE_KEY } from './leaderboard.js';

const board = createLeaderboard(localStorage);
const num = new Intl.NumberFormat('en-US');
const $ = (s) => /** @type {HTMLElement} */ (document.querySelector(s));
let lastTop = '';
const todayEl = $('#today');
const allEl = $('#all');

/**
 * @param {import('./leaderboard.js').Entry | undefined} e
 * @param {number} i
 * @param {boolean} withMeta
 */
function row(e, i, withMeta) {
  const li = document.createElement('li');
  if (i === 0) li.className = 'p1';
  const pos = document.createElement('span'); pos.className = 'pos'; pos.textContent = String(i + 1);
  const ini = document.createElement('span'); ini.className = 'ini'; ini.textContent = e ? e.initials : '---';
  if (e && withMeta) { const m = document.createElement('span'); m.className = 'meta'; m.textContent = `${e.rank} · ${e.accuracy}% acc`; ini.appendChild(m); }
  const sc = document.createElement('span'); sc.textContent = e ? num.format(e.score) : '';
  li.append(pos, ini, sc);
  return li;
}

export function draw() {
  const today = board.today(10);
  const all = board.allTime(5);
  todayEl.replaceChildren(...Array.from({ length: 10 }, (_, i) => row(today[i], i, true)));
  allEl.replaceChildren(...Array.from({ length: 5 }, (_, i) => row(all[i], i, false)));
  const newest = today.length ? today.reduce((a, b) => (b.ts > a.ts ? b : a)) : null;
  const key = newest ? `${newest.ts}` : '';
  if (key && key !== lastTop && lastTop) {
    const idx = today.indexOf(newest);
    todayEl.children[idx]?.classList.add('new');
  }
  lastTop = key;
  $('#day').textContent = dayKey(new Date());
  $('#updated').textContent = `Updated ${new Date().toLocaleTimeString()} · stored on this PC, no internet needed`;
}

window.addEventListener('storage', (e) => { if (e.key === STORE_KEY) draw(); });
if ('BroadcastChannel' in window) new BroadcastChannel('stratoflick').onmessage = draw;
setInterval(draw, 5000); // also rolls the board over at midnight
draw();
