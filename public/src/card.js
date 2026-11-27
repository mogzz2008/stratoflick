// Renders a stat card from the URL fragment written by the booth QR code (no server involved).
import { decodeCard } from './share.js';
import { rankFor } from './sim.js';

const el = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt !== undefined) n.textContent = String(txt); return n; };
const card = /** @type {HTMLElement} */ (document.querySelector('#card'));
const token = new URLSearchParams(location.hash.slice(1)).get('c');
const d = decodeCard(token || '');
const h1 = el('h1'); h1.append('STRATO', el('span', '', 'FLICK'));
if (!d) {
  card.append(h1, el('p', 'err', 'This stat card link is incomplete. Scan the QR code on the booth screen again.'));
} else {
  const who = el('div', 'who'); who.append(el('span', 'ini', d.initials), el('span', 'day', d.day));
  card.append(h1, who, el('div', 'score', d.score.toLocaleString('en-US')), el('div', 'rank', rankFor(d.score)));
  for (const [name, v] of [['FLICK', d.flick], ['REACTION', d.reaction], ['TRACKING', d.tracking], ['DISCIPLINE', d.discipline]]) {
    const b = el('div', 'bar'); const lab = el('label'); lab.append(el('span', '', name), el('span', '', v));
    const track = el('div'); const fill = el('i'); fill.style.width = `${v}%`; track.append(fill); b.append(lab, track); card.append(b);
  }
  const facts = el('div', 'facts');
  for (const [k, v] of [['ACCURACY', `${d.accuracy}%`], ['AVG REACTION', `${d.reactionMs} ms`], ['BEST STREAK', d.bestCombo]]) { const f = el('div'); f.append(el('b', '', v), el('span', '', k)); facts.append(f); }
  card.append(facts);
  document.title = `${d.initials} scored ${d.score.toLocaleString('en-US')} in STRATOFLICK`;
}
