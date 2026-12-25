import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { body, head } from '../src/page.js';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

for (const lang of ['en', 'it']) {
  const html = body(lang),
    ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

  test(`${lang}: ids are unique and everything that points at one finds it`, () => {
    assert.equal(new Set(ids).size, ids.length);
    for (const [, , id] of html.matchAll(/\s(for|aria-labelledby)="([^"]+)"/g)) assert.ok(ids.includes(id), id);
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id), id);
    for (const [, id] of main.matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(ids.includes(id), `main.js looks for #${id}`);
  });

  test(`${lang}: headings go down one level at a time`, () => {
    const levels = [...html.matchAll(/<h(\d)/g)].map((m) => +m[1]);
    assert.equal(levels.filter((l) => l === 1).length, 1);
    levels.reduce((a, b) => {
      assert.ok(b - a <= 1, levels.join(' '));
      return b;
    });
  });

  test(`${lang}: every case that stops Piko can be picked and has an answer`, () => {
    const names = (attr) => [...html.matchAll(new RegExp(`data-${attr}="(\\w+)"`, 'g'))].map((m) => m[1]);
    assert.deepEqual(names('trouble').sort(), names('answer').sort());
    assert.equal(names('trouble').length, 6);
    assert.doesNotMatch(html.split('<script')[0], /\{\w+\}/, 'a placeholder was left in the page');
    for (const k of names('trouble')) assert.match(main, new RegExp(`\\b${k}: \\{`), k);
  });

  test(`${lang}: whatever needs the 3D scene waits for it`, () => {
    const waiting = JSON.parse(/for \(const id of (\[.*?\])\) \$\(id\)\.hidden = !on/.exec(main)[1].replaceAll("'", '"'));
    for (const id of ['stop', 'lines-hint', 'foot-button']) assert.ok(waiting.includes(id), id);
    for (const id of waiting) assert.match(html, new RegExp(`id="${id}"[^>]* hidden>`), id);
    const lines = /id="lines">(.*?)<\/ul>/s.exec(html)[1];
    assert.equal([...lines.matchAll(/<button/g)].length, [...lines.matchAll(/<button[^>]* disabled>/g)].length);
  });

  test(`${lang}: labels survive the trip through HTML`, () => {
    const json = /<script type="application\/json" id="labels">(.*?)<\/script>/s.exec(html)[1];
    assert.equal(JSON.parse(json).lang, lang);
  });

  test(`${lang}: pictures and icons in the head exist`, () => {
    for (const [, file] of head(lang).matchAll(/(?:href|content)="(?:\.\.?\/|https:\/\/oakvx\.github\.io\/piko\/)([\w-]+\.\w+)"/g))
      assert.ok(existsSync(new URL(`../public/${file}`, import.meta.url)), file);
  });
}
