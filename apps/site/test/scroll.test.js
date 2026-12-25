import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearest, stationAt } from '../src/scroll.js';

const blocks = [
  { top: 0, bottom: 600 },
  { top: 1200, bottom: 2000 },
  { top: 2600, bottom: 3000 },
];

test('inside a section the camera stays put', () => {
  for (const [y, i] of [
    [-50, 0],
    [300, 0],
    [1200, 1],
    [1700, 1],
    [2700, 2],
    [9000, 2],
  ])
    assert.equal(stationAt(y, blocks), i);
});

test('between two sections it walks, without jumps', () => {
  assert.equal(stationAt(900, blocks), 0.5);
  let last = 0;
  for (let y = 0; y < 3200; y += 5) {
    const at = stationAt(y, blocks);
    assert.ok(at >= last && at - last < 0.05, `jump at ${y}`);
    last = at;
  }
});

test('odd layouts do not break it', () => {
  assert.equal(stationAt(10, []), 0);
  assert.equal(
    stationAt(700, [
      { top: 0, bottom: 600 },
      { top: 500, bottom: 900 },
    ]),
    1,
  );
  assert.equal(nearest(1500, blocks), 1);
});
