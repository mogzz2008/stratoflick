import test from 'node:test';
import assert from 'node:assert/strict';
import { KIOSK, RUN_SECONDS } from '../public/src/config.js';
import { createKiosk } from '../public/src/kiosk.js';
import { createLeaderboard, memoryStorage } from '../public/src/leaderboard.js';
import { createBot } from '../public/src/bot.js';

const DT = 1 / 60;
const quiet = { x: 640, y: 400, fire: false, active: false, actions: [] };
function setup() {
  let n = 1;
  const storage = memoryStorage();
  const leaderboard = createLeaderboard(storage, () => new Date(2027, 0, 10, 15, 0, 0));
  const k = createKiosk({ leaderboard, seed: () => n++ });
  return { k, leaderboard, storage };
}
const tick = (k, input = {}, dt = DT) => k.update(dt, { ...quiet, ...input });
const idleFor = (k, sec) => { for (let i = 0; i < sec * 60; i++) tick(k); };
/** Play the current game to the end with a bot (counts as an active player). */
function botPlay(k, profile = 'regular', seed = 3) {
  const bot = createBot(profile, seed);
  for (let i = 0; i < (RUN_SECONDS + 5) * 60 && k.state.screen === 'game'; i++) {
    const g = k.state.game;
    tick(k, { ...bot(g, DT), active: true });
  }
}

test('title waits for a player, then falls into the attract loop when idle', () => {
  const { k } = setup();
  assert.equal(k.state.screen, 'title');
  idleFor(k, KIOSK.attractAfter - 1);
  assert.equal(k.state.screen, 'title');
  idleFor(k, 2);
  assert.equal(k.state.screen, 'attract');
  assert.ok(k.state.attractGame && k.state.attractBot);
});

test('attract mode plays itself, loops forever and never touches the leaderboard', () => {
  const { k, leaderboard } = setup();
  k.startAttract();
  const first = k.state.attractGame;
  idleFor(k, RUN_SECONDS + 3);
  assert.equal(k.state.screen, 'attract');
  assert.notEqual(k.state.attractGame, first, 'a new demo run started after the first ended');
  assert.ok(first.score > 0, 'the demo bot actually scores');
  assert.equal(leaderboard.load().length, 0);
});

test('one click from attract starts a real game; a mouse wiggle returns to title', () => {
  const { k } = setup();
  k.startAttract();
  tick(k, { active: true });
  assert.equal(k.state.screen, 'title');
  k.startAttract();
  tick(k, { fire: true, active: true });
  assert.equal(k.state.screen, 'game');
  assert.equal(k.state.game.phase, 'countdown');
});

test('full loop: start -> play -> results -> initials -> saved -> next player', () => {
  const { k, leaderboard } = setup();
  tick(k, { fire: true, active: true });
  botPlay(k);
  assert.equal(k.state.screen, 'results');
  assert.ok(k.state.summary.score > 0);
  assert.equal(k.state.previewPlace, 1);
  for (const a of ['type:z', 'type:e', 'type:n']) tick(k, { actions: [a] });
  assert.deepEqual(k.state.initials.chars, ['Z', 'E', 'N']);
  tick(k, { actions: ['confirm'] });
  assert.ok(k.state.saved);
  assert.equal(k.state.saved.todayPlace, 1);
  assert.equal(leaderboard.today()[0].initials, 'ZEN');
  tick(k, { actions: ['confirm'] });
  assert.equal(k.state.screen, 'title');
  assert.equal(k.sessions, 1);
});

test('initials can be entered mouse-only with up/down and slot selection', () => {
  const { k } = setup();
  tick(k, { fire: true, active: true });
  botPlay(k, 'casual');
  tick(k, { actions: ['slot:1', 'up', 'up'] });
  tick(k, { actions: ['slot:2', 'down'] });
  assert.deepEqual(k.state.initials.chars, ['A', 'C', '9']);
  tick(k, { actions: ['left', 'left', 'left', 'up'] });
  assert.deepEqual(k.state.initials.chars, ['B', 'C', '9']);
});

test('walk-away safety: results auto-save and reset; abandoned runs reset', () => {
  const { k, leaderboard } = setup();
  tick(k, { fire: true, active: true });
  botPlay(k);
  idleFor(k, KIOSK.resultsIdle + 0.5);
  assert.equal(k.state.screen, 'title');
  assert.equal(leaderboard.load().length, 1, 'score kept even without confirming');
  tick(k, { fire: true, active: true });
  idleFor(k, 3 + KIOSK.abandonAfter + 0.5);
  assert.equal(k.state.screen, 'title', 'idle mid-game resets for the next fan');
});

test('NEXT PLAYER / skip saves the score and resets in one press', () => {
  const { k, leaderboard } = setup();
  tick(k, { fire: true, active: true });
  botPlay(k);
  tick(k, { actions: ['next'] });
  assert.equal(k.state.screen, 'title');
  assert.equal(leaderboard.load().length, 1);
});

test('staff reset mid-run wipes every trace of the previous player', () => {
  const { k, leaderboard } = setup();
  tick(k, { fire: true, active: true });
  const bot = createBot('pro', 1);
  for (let i = 0; i < 40 * 60; i++) tick(k, { ...bot(k.state.game, DT), active: true });
  assert.ok(k.state.game.score > 0 && k.state.game.targets.length > 0);
  tick(k, { actions: ['reset'] });
  assert.equal(k.state.screen, 'title');
  assert.equal(k.state.game, null);
  assert.equal(k.state.summary, null);
  assert.equal(k.state.saved, null);
  assert.deepEqual(k.state.initials, { chars: ['A', 'A', 'A'], cursor: 0 });
  assert.equal(k.state.idle, 0);
  assert.equal(leaderboard.load().length, 0, 'an aborted run is not recorded');
  tick(k, { fire: true, active: true });
  const g = k.state.game;
  assert.equal(g.score, 0); assert.equal(g.combo, 0); assert.equal(g.targets.length, 0); assert.equal(g.phase, 'countdown');
});

test('sustained booth use: 60 back-to-back sessions stay consistent', () => {
  const { k, leaderboard } = setup();
  const profiles = ['novice', 'casual', 'regular', 'pro'];
  for (let s = 0; s < 60; s++) {
    tick(k, { fire: true, active: true });
    assert.equal(k.state.game.score, 0);
    botPlay(k, profiles[s % 4], s + 10);
    assert.equal(k.state.screen, 'results');
    tick(k, { actions: [`type:${String.fromCharCode(65 + (s % 26))}`, 'confirm'] });
    tick(k, { actions: ['confirm'] });
    assert.equal(k.state.screen, 'title');
  }
  assert.equal(k.sessions, 60);
  assert.equal(leaderboard.load().length, 60);
  const top = leaderboard.today(10);
  for (let i = 1; i < top.length; i++) assert.ok(top[i - 1].score >= top[i].score);
});
