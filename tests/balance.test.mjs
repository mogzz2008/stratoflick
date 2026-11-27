// 100 seeded bot playtests per skill profile (400 full runs) against the design goals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkGoals, playtest, withConfig } from '../scripts/balance-lib.mjs';
import { RANKS } from '../public/src/config.js';

const current = playtest(100);

for (const g of checkGoals(current)) {
  test(`balance goal: ${g.name}`, () => assert.ok(g.pass, g.detail));
}

test('rank ladder spans the skill range (novice median lands in a low tier, pro median in a high tier)', () => {
  const idx = (s) => RANKS.filter((r) => s >= r.min).length - 1;
  assert.ok(idx(current.novice.median) <= 1, `novice tier ${idx(current.novice.median)}`);
  assert.ok(idx(current.pro.median) >= RANKS.length - 2, `pro tier ${idx(current.pro.median)}`);
  assert.ok(idx(current.regular.median) > idx(current.casual.median));
});

test('tuned config beats the first-draft baseline on the goals that matter', () => {
  const baseline = JSON.parse(readFileSync(new URL('../docs/balance/v0-config.json', import.meta.url), 'utf8'));
  const before = withConfig(baseline, () => playtest(100));
  const failedBefore = checkGoals(before).filter((g) => !g.pass).length;
  const failedAfter = checkGoals(current).filter((g) => !g.pass).length;
  assert.ok(failedBefore >= 3, `baseline should reproduce its known failures (${failedBefore})`);
  assert.equal(failedAfter, 0);
  assert.ok(current.novice.tracking > before.novice.tracking * 2);
  assert.ok(current.pro.cv < before.pro.cv);
});
