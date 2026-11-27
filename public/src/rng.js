// Small, fast, seedable PRNG (mulberry32) so every run, bot playtest and test is reproducible.

/**
 * @param {number} seed
 * @returns {() => number} uniform float in [0, 1)
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {() => number} rnd
 * @param {number} lo
 * @param {number} hi
 */
export const range = (rnd, lo, hi) => lo + (hi - lo) * rnd();

/** Standard normal sample (Box-Muller). @param {() => number} rnd */
export function gauss(rnd) {
  const u = Math.max(1e-9, rnd());
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
