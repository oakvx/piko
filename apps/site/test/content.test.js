import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import en from '../src/content/en.js';
import it from '../src/content/it.js';

const python = readdirSync(new URL('../../../src/piko/', import.meta.url))
  .filter((f) => f.endsWith('.py'))
  .map((f) => readFileSync(new URL(`../../../src/piko/${f}`, import.meta.url), 'utf8'))
  .join('\n');

const shape = (v) =>
  Array.isArray(v)
    ? v.map(shape)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)]))
      : typeof v;
const strings = (v, path = '') => (typeof v === 'string' ? [[path, v]] : Object.entries(v).flatMap(([k, x]) => strings(x, `${path}.${k}`)));

test('Italian and English have the same shape', () => assert.deepEqual(shape(it), shape(en)));

test('nothing is empty and placeholders match', () => {
  const other = new Map(strings(en));
  const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const [path, s] of strings(it)) {
    assert.ok(s.trim(), path);
    assert.deepEqual(holes(s), holes(other.get(path)), path);
  }
});

test('every quoted message is really in the program', () => {
  for (const t of [en, it]) {
    for (const [name, trouble] of Object.entries(t.limits.troubles))
      assert.ok(python.includes(trouble.real), `${t.lang} ${name}: ${trouble.real}`);
    for (const line of t.says.lines) assert.ok(python.includes(line.code), `${t.lang}: ${line.code}`);
  }
  assert.ok(en.limits.troubles.light.shown.startsWith(en.limits.troubles.light.real));
});

test('the page never claims a licence the repository does not have', () => {
  for (const [path, s] of [...strings(en), ...strings(it)]) assert.doesNotMatch(s, /open[- ]source/i, path);
});
