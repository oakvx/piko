import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BODY, COLOR, tile, wordmark } from '../../../brand/tools/mark.mjs';

const bytes = (p) => readFileSync(new URL(`../../../${p}`, import.meta.url));
const read = (p) => bytes(p).toString('utf8');
const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const BRAND = new Map(Object.entries(COLOR).map(([k, v]) => [kebab(k), v]));
const variables = (css) => [...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]]);

test('the guide, the site and the app agree on every colour', () => {
  for (const file of ['brand/tokens.css', 'apps/desktop/src/brand/tokens.css'])
    assert.deepEqual(new Map(variables(read(file))), BRAND, `${file} is old: npm run brand`);
  for (const [name, value] of variables(read('apps/site/src/style.css'))) assert.equal(value, BRAND.get(name), `--${name} in the site`);
  for (const [hex] of read('brand/README.md').matchAll(/#[0-9a-f]{6}/gi)) assert.ok([...BRAND.values()].includes(hex), `${hex} in the guide`);
  assert.match(read('apps/desktop/index.html'), new RegExp(`name="theme-color" content="${COLOR.night}"`));
  assert.equal(JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json')).app.windows[0].backgroundColor, COLOR.night);
});

test('Piko has the same outline everywhere', () => {
  assert.ok(read('apps/desktop/src/PikoGlyph.tsx').includes(BODY));
  for (const [file, svg] of [
    ['brand/logo/wordmark-on-dark.svg', wordmark()],
    ['apps/desktop/src/brand/wordmark.svg', wordmark()],
    ['brand/icon/icon.svg', tile()],
    ['apps/site/public/icon.svg', tile()],
    ['apps/desktop/src-tauri/icons/icon.svg', tile({ size: 1024 })],
  ])
    assert.equal(read(file).trim(), svg, `${file} is old: npm run brand`);
});

test('the app carries the same type and picture as the site', () => {
  for (const [site, app] of [
    ['fonts/recursive.woff2', 'recursive.woff2'],
    ['fonts/recursive-ext.woff2', 'recursive-ext.woff2'],
    ['fonts/OFL.txt', 'OFL.txt'],
    ['still.webp', 'desk.webp'],
  ])
    assert.ok(bytes(`apps/site/public/${site}`).equals(bytes(`apps/desktop/src/brand/${app}`)), `${app} is old: npm run brand`);
});
