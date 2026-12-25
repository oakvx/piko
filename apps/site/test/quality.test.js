import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Governor, LEVELS } from '../src/world/quality.js';

/** A pretend computer: `cost[level]` is how long it needs for a frame, `tick` how often its screen can change. */
function play({ start, cost, tick = 1000 / 60, seconds, hiccup = () => 0 }) {
  const seen = [];
  const g = new Governor(start, 3, (l) => seen.push([Math.round(t), l]));
  let t = 0;
  for (let i = 0; t < seconds * 1000 && g.level >= 0; i++) {
    const ms = Math.ceil(Math.max(cost[g.level], tick) / tick - 1e-6) * tick + hiccup(i);
    t += ms;
    g.frame(ms);
  }
  return { level: g.level, seen };
}

test('a computer that keeps up is left alone, even when loading makes it stumble', () => {
  assert.deepEqual(play({ start: 2, cost: [3, 6, 12, 15], seconds: 20 }).seen, []);
  assert.deepEqual(play({ start: 2, cost: [3, 6, 12, 15], seconds: 20, hiccup: (i) => (i % 12 === 0 ? 180 : 0) }).seen, []);
});

test('late frames lower the level within a couple of seconds', () => {
  const r = play({ start: 2, cost: [12, 30, 100, 160], seconds: 12 });
  assert.equal(r.level, 0);
  assert.ok(r.seen[0][0] < 2500, `first step after ${r.seen[0][0]} ms`);
  assert.ok(r.seen.at(-1)[0] < 5000, `settled after ${r.seen.at(-1)[0]} ms`);
});

test('a very slow computer goes down too: its frames are not mistaken for a tab that was away', () => {
  const r = play({ start: 2, cost: [60, 400, 900, 1500], seconds: 25 });
  assert.equal(r.level, 0);
  assert.equal(r.seen.length, 2);
});

test('a computer that cannot do even the lowest level is given the picture instead', () => {
  const levels = (r) => r.seen.map(([, l]) => l);
  const r = play({ start: 2, cost: [200, 400, 900, 1500], seconds: 40 });
  assert.deepEqual(levels(r), [1, 0, -1]);
  const software = play({ start: 0, cost: [450, 900, 1500, 2000], seconds: 40 });
  assert.deepEqual(levels(software), [-1]);
  assert.ok(software.seen[0][0] < 8000);
  assert.deepEqual(levels(play({ start: 0, cost: [70, 200, 400, 900], seconds: 40 })), [], 'slow, but still worth having');
});

test('coming back to the tab changes nothing', () => {
  assert.deepEqual(play({ start: 2, cost: [3, 6, 12, 15], seconds: 30, hiccup: (i) => (i % 200 === 199 ? 60000 : 0) }).seen, []);
});

test('when the screen is the slow one, as when the battery is saving, the effects come back and stay', () => {
  const r = play({ start: 2, cost: [3, 6, 12, 15], tick: 1000 / 30, seconds: 60 });
  assert.equal(r.level, 2);
  assert.deepEqual(
    r.seen.map(([, l]) => l),
    [1, 0, 2],
  );
  assert.ok(r.seen.at(-1)[0] < 7000);
});

test('clear headroom raises the level, and a level that proved too heavy is not tried again', () => {
  assert.equal(play({ start: 1, cost: [2, 4, 6, 8], tick: 1000 / 144, seconds: 20 }).level, 3);
  const r = play({ start: 2, cost: [2, 4, 40, 60], tick: 1000 / 144, seconds: 60 });
  assert.equal(r.level, 1);
  assert.equal(r.seen.length, 1);
});

test('every level is lighter than the next', () => {
  for (const key of ['dpr', 'msaa', 'dof', 'shadow', 'steps', 'samples', 'dust', 'transmission', 'caustics']) {
    for (let i = 1; i < LEVELS.length; i++) assert.ok(LEVELS[i - 1][key] <= LEVELS[i][key], `${key} at level ${i}`);
  }
});
