// Shareable stat card: the run summary is packed into the URL fragment, so the QR code works with no backend.
const FIELDS = ['score', 'accuracy', 'reactionMs', 'trackingPct', 'disciplinePct', 'bestCombo', 'flick', 'tracking', 'reaction', 'discipline'];

/**
 * @typedef {{initials:string, day:string, score:number, accuracy:number, reactionMs:number, trackingPct:number,
 *   disciplinePct:number, bestCombo:number, flick:number, tracking:number, reaction:number, discipline:number}} CardData
 */

/**
 * @param {import('./sim.js').Summary} s
 * @param {string} initials
 * @param {string} day
 * @returns {string} compact token, e.g. "1.ABC.2026-11-27.45210.88.640.47.86.25.71.47.64.86"
 */
export function encodeCard(s, initials, day) {
  const vals = [s.score, s.accuracy, s.reactionMs, s.trackingPct, s.disciplinePct, s.bestCombo, s.skills.flick, s.skills.tracking, s.skills.reaction, s.skills.discipline];
  return ['1', initials.replace(/[^A-Z0-9-]/g, '').slice(0, 3), day, ...vals.map((v) => Math.max(0, Math.round(v)))].join('.');
}

/**
 * @param {string} token
 * @returns {CardData | null}
 */
export function decodeCard(token) {
  const parts = String(token || '').split('.');
  if (parts[0] !== '1' || parts.length !== 3 + FIELDS.length) return null;
  const [, initials, day, ...nums] = parts;
  if (!/^[A-Z0-9-]{3}$/.test(initials) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const out = { initials, day };
  for (let i = 0; i < FIELDS.length; i++) {
    const v = Number(nums[i]);
    if (!Number.isFinite(v) || v < 0 || v > 10_000_000) return null;
    out[FIELDS[i]] = v;
  }
  for (const k of ['accuracy', 'trackingPct', 'disciplinePct', 'flick', 'tracking', 'reaction', 'discipline']) if (out[k] > 100) return null;
  return /** @type {any} */ (out);
}

/**
 * Build the card URL from the page's own location (works on GitHub Pages or any static host).
 * @param {string} base
 * @param {string} token
 */
export function cardUrl(base, token) {
  const u = new URL('card.html', base);
  u.hash = `c=${token}`;
  return u.toString();
}
