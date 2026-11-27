import test from 'node:test';
import assert from 'node:assert/strict';
import { createLeaderboard, dayKey, memoryStorage, sanitizeInitials, STORE_KEY } from '../public/src/leaderboard.js';

const e = (initials, score) => ({ initials, score, rank: 'GALE', accuracy: 80, reactionMs: 600 });

test('initials are sanitized to 3 uppercase alphanumerics', () => {
  assert.equal(sanitizeInitials('ab'), 'AB-');
  assert.equal(sanitizeInitials('<script>'), 'SCR');
  assert.equal(sanitizeInitials('z9!x'), 'Z9X');
  assert.equal(sanitizeInitials(undefined), '---');
});

test('scores persist across instances (page reloads / browser restarts)', () => {
  const st = memoryStorage();
  const a = createLeaderboard(st);
  a.add(e('AAA', 100)); a.add(e('BBB', 300)); a.add(e('CCC', 200));
  const b = createLeaderboard(st);
  assert.deepEqual(b.today().map((x) => x.initials), ['BBB', 'CCC', 'AAA']);
  assert.equal(b.allTime(2).length, 2);
});

test('placement: ties go to whoever got there first', () => {
  let t = 1000;
  const lb = createLeaderboard(memoryStorage(), () => new Date(2027, 0, 5, 12, 0, 0, t++));
  lb.add(e('ONE', 500));
  const r = lb.add(e('TWO', 500));
  assert.equal(r.todayPlace, 2);
  assert.equal(lb.placeFor(501), 1);
  assert.equal(lb.placeFor(500), 1);
  assert.equal(lb.placeFor(499), 3);
});

test('"today" rolls over at local midnight; all-time keeps everything', () => {
  let now = new Date(2027, 0, 5, 23, 59);
  const lb = createLeaderboard(memoryStorage(), () => now);
  lb.add(e('OLD', 900));
  now = new Date(2027, 0, 6, 0, 1);
  lb.add(e('NEW', 100));
  assert.deepEqual(lb.today().map((x) => x.initials), ['NEW']);
  assert.deepEqual(lb.allTime().map((x) => x.initials), ['OLD', 'NEW']);
  assert.equal(dayKey(now), '2027-01-06');
  lb.clearToday();
  assert.deepEqual(lb.allTime().map((x) => x.initials), ['OLD']);
});

test('corrupt or hostile storage never crashes the booth', () => {
  const st = memoryStorage();
  st.setItem(STORE_KEY, '{not json');
  const lb = createLeaderboard(st);
  assert.deepEqual(lb.today(), []);
  st.setItem(STORE_KEY, JSON.stringify([{ score: 'x' }, null, { score: 5, day: '2027-01-01', initials: '<b>' }, { score: Infinity, day: 'x' }]));
  assert.equal(lb.load().length, 1);
  assert.equal(lb.load()[0].initials, 'B--');
});

test('a full disk (quota error) is reported, not thrown', () => {
  const st = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  const r = createLeaderboard(st).add(e('AAA', 1));
  assert.equal(r.saved, false);
  assert.equal(r.todayPlace, 1);
});

test('storage is capped and keeps every entry from today', () => {
  let day = 1;
  const lb = createLeaderboard(memoryStorage(), () => new Date(2027, 0, day, 12));
  for (let i = 0; i < 380; i++) lb.add(e('OLD', i));
  day = 2;
  for (let i = 0; i < 60; i++) lb.add(e('NEW', i));
  const all = lb.load();
  assert.ok(all.length <= 400);
  assert.equal(all.filter((x) => x.initials === 'NEW').length, 60);
  assert.equal(Math.min(...all.filter((x) => x.initials === 'OLD').map((x) => x.score)), 40, 'lowest old scores are pruned first');
});

test('clearAll empties the board', () => {
  const lb = createLeaderboard(memoryStorage());
  lb.add(e('AAA', 1));
  lb.clearAll();
  assert.equal(lb.load().length, 0);
});
