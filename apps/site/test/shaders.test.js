import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const dir = new URL('../src/world/', import.meta.url);
const files = Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]));

/* The software renderer used for tests forgives both of these. Real graphics cards do not: a single
   wrong pixel, spread by bloom, once turned the whole scene black. */
test('nothing raises a bare varying to a power: past an antialiased edge it can be negative', () => {
  for (const [name, code] of Object.entries(files)) assert.doesNotMatch(code, /pow\(\s*v[A-Z]\w*\s*,/, name);
});

test('smoothstep never gets its edges the wrong way round, which GLSL leaves undefined', () => {
  for (const [name, code] of Object.entries(files))
    for (const [text, a, b] of code.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g))
      if (/`|gl_/.test(code)) assert.ok(+a < +b, `${name}: ${text}`);
});

test('broken pixels are stopped before anything blurs the picture', () => {
  const w = files['world.js'],
    guard = w.indexOf('new Guard()');
  assert.ok(guard > 0 && guard < w.indexOf('new DepthOfFieldEffect(') && guard < w.indexOf('new BloomEffect('));
});
