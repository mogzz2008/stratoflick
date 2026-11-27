// Offline booth leaderboard: lives in localStorage on the booth PC, no Wi-Fi or backend needed.
// The second-monitor view (board.html) reads the same key and updates live via `storage` events.
import { KIOSK } from './config.js';

export const STORE_KEY = 'stratoflick.v1.board';
const MAX_ENTRIES = 400;
const ALPHABET = /[^A-Z0-9]/g;

/** Local calendar date as YYYY-MM-DD (the booth's "today"). @param {Date} d */
export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Uppercase, alphanumeric, exactly 3 characters (padded with '-'). @param {string} s */
export function sanitizeInitials(s) {
  const clean = String(s ?? '').toUpperCase().replace(ALPHABET, '').slice(0, 3);
  return clean.padEnd(3, '-');
}

/**
 * @typedef {{initials:string, score:number, rank:string, accuracy:number, reactionMs:number, day:string, ts:number}} Entry
 * @typedef {{entry:Entry, saved:boolean, todayPlace:number, allTimePlace:number, todayCount:number}} AddResult
 */

/**
 * @param {{getItem(k:string):string|null, setItem(k:string,v:string):void, removeItem?(k:string):void}} storage
 * @param {() => Date} [now]
 */
export function createLeaderboard(storage, now = () => new Date()) {
  /** @returns {Entry[]} */
  function load() {
    try {
      const raw = JSON.parse(storage.getItem(STORE_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter((e) => e && typeof e.score === 'number' && Number.isFinite(e.score) && typeof e.day === 'string')
        .map((e) => ({ ...e, initials: sanitizeInitials(e.initials) }));
    } catch {
      return []; // corrupt storage must never take the booth down
    }
  }
  /** @param {Entry[]} list */
  function save(list) {
    try { storage.setItem(STORE_KEY, JSON.stringify(list)); return true; } catch { return false; }
  }
  const byScore = (a, b) => b.score - a.score || a.ts - b.ts;

  return {
    load,
    /**
     * Record a finished run; returns its 1-based place today and all-time.
     * @param {{initials:string, score:number, rank:string, accuracy:number, reactionMs:number}} e
     * @returns {AddResult}
     */
    add(e) {
      const d = now();
      /** @type {Entry} */
      const entry = { initials: sanitizeInitials(e.initials), score: Math.max(0, Math.round(e.score)), rank: e.rank, accuracy: e.accuracy, reactionMs: e.reactionMs, day: dayKey(d), ts: d.getTime() };
      let list = load();
      list.push(entry);
      if (list.length > MAX_ENTRIES) {
        // Keep every entry from today plus the best of older days.
        const today = list.filter((x) => x.day === entry.day);
        const older = list.filter((x) => x.day !== entry.day).sort(byScore).slice(0, Math.max(0, MAX_ENTRIES - today.length));
        list = today.concat(older);
      }
      const saved = save(list);
      const todayList = list.filter((x) => x.day === entry.day).sort(byScore);
      const all = [...list].sort(byScore);
      return { entry, saved, todayPlace: todayList.indexOf(entry) + 1, allTimePlace: all.indexOf(entry) + 1, todayCount: todayList.length };
    },
    /** @param {number} [n] */
    today(n = KIOSK.boardSize) { const k = dayKey(now()); return load().filter((x) => x.day === k).sort(byScore).slice(0, n); },
    /** @param {number} [n] */
    allTime(n = KIOSK.boardSize) { return load().sort(byScore).slice(0, n); },
    /** Where would this score place today? (1-based) @param {number} score */
    placeFor(score) { const k = dayKey(now()); return load().filter((x) => x.day === k && x.score > score).length + 1; },
    clearToday() { const k = dayKey(now()); save(load().filter((x) => x.day !== k)); },
    clearAll() { save([]); },
  };
}

/** In-memory storage for tests and for browsers where localStorage is blocked. */
export function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
