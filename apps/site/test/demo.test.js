import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Demo, FLOW, MAX_TEXT, STEP, TIMES } from '../src/demo.js';

const run = (d, seconds) => {
  for (let i = 0; i < seconds * 20; i++) d.tick(0.05);
};

test('it waits for approval for as long as it takes', () => {
  const d = new Demo();
  assert.ok(d.start('Buy some milk'));
  run(d, 3600);
  assert.equal(d.state, 'waiting');
  assert.equal(d.written, '');
});

test('approve runs, checks and finishes', () => {
  const seen = [],
    d = new Demo((s) => seen.push(s));
  d.start('Buy some milk');
  run(d, 10);
  assert.ok(d.approve());
  run(d, 10);
  assert.deepEqual(seen, ['observing', 'planning', 'waiting', 'executing', 'verifying', 'completed']);
  assert.equal(d.written, 'Buy some milk');
});

test('reject writes nothing', () => {
  const d = new Demo();
  d.start('Buy some milk');
  run(d, 10);
  assert.ok(d.reject());
  run(d, 10);
  assert.equal(d.state, 'cancelled');
  assert.equal(d.written, '');
});

test('approval counts only while it is being asked', () => {
  const d = new Demo();
  assert.equal(d.approve(), false);
  d.start('Buy some milk');
  assert.equal(d.approve(), false);
  assert.equal(d.state, 'observing');
});

test('text is cleaned and cut, and nothing starts without it', () => {
  const d = new Demo();
  for (const nothing of ['', '   ', null, undefined]) assert.equal(d.start(nothing), false);
  d.start(`  a\n\tb   ${'c'.repeat(99)}`);
  assert.ok(d.text.startsWith('a b c'));
  assert.ok(d.text.length <= MAX_TEXT);
});

test('every state is reachable, timed or waiting for a person', () => {
  for (const s of Object.keys(FLOW)) {
    assert.ok(s in STEP, s);
    for (const to of FLOW[s]) assert.ok(to in FLOW, to);
  }
  assert.ok(!('waiting' in TIMES));
});
