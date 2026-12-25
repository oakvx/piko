import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { ASSETS } from '../src/credits.js';
import { BODY } from '../src/world/jelly.js';
import { Lamp } from '../src/world/lamp.js';
import { PROPS, STATIONS } from '../src/world/stations.js';

const models = new URL('../public/models/', import.meta.url);
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

function lamp() {
  const scene = new THREE.Group();
  for (const name of ['lower', 'upper', 'head', 'clamp']) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name: name === 'head' ? 'x_light' : 'x' }));
    m.name = name;
    scene.add(m);
  }
  return new Lamp({ scene });
}

test('the lamp reaches every corner of the desk and always points where it is told', () => {
  const l = lamp();
  for (const s of STATIONS) {
    for (let x = -4; x <= 4; x += 1) {
      for (let z = -2; z <= 3; z += 1) {
        l.base.set(...s.lamp.base);
        l.aim.set(s.lamp.aim[0] + x, 0.1, s.lamp.aim[2] + z);
        l.solve();
        assert.ok([...l.head, ...l.dir, ...l.lower.quaternion, ...l.upper.quaternion, ...l.shade.quaternion].every(Number.isFinite), s.id);
        assert.ok(l.head.y > 1 && l.upper.position.y > 0.3, `${s.id}: the arm goes through the desk`);
        assert.ok(l.dir.angleTo(l.aim.clone().sub(l.head)) < 1e-3, `${s.id}: light and aim disagree`);
        assert.ok(l.reaches(l.aim) > 0.99);
      }
    }
  }
  l.power = 0;
  l.solve();
  assert.equal(l.reaches(l.aim), 0);
});

test('stations follow the page, and everything stands on the desk', () => {
  const page = [...read('../src/page.js').matchAll(/<section id="(\w+)" class="scene (left|right)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(
    STATIONS.map((s) => [s.id, s.side]),
    page,
  );
  for (const [
    name,
    {
      at: [x, , z],
    },
  ] of Object.entries(PROPS))
    assert.ok(Math.abs(x) < 9.6 && z > -5.6 && z < 3.2, name);
  for (const s of STATIONS) assert.ok(Math.abs(s.piko.at[0]) < 9 && Math.abs(s.piko.at[2]) < 3, s.id);
});

test('the jelly the light sees is the jelly we sculpted', () => {
  const [RW, H, YW, DEPTH] = /RW, H, YW, DEPTH = ([\d., ]+)/.exec(read('../../../brand/mascot/sculpt.py'))[1].split(',').map(Number);
  assert.deepEqual({ RW, H, YW, DEPTH }, { RW: BODY.RW, H: BODY.H, YW: BODY.YW, DEPTH: BODY.DEPTH });
});

test('every model is there, credited, and the lot stays light', () => {
  const files = readdirSync(models),
    world = read('../src/world/world.js');
  for (const [id] of ASSETS) {
    assert.ok(files.includes(`${id}.glb`), id);
    assert.ok(world.includes(`'${id}'`), `${id} is not used`);
  }
  assert.equal(files.length, ASSETS.length + 1); // plus Piko
  const total = files.reduce((s, f) => s + statSync(new URL(f, models)).size, 0);
  assert.ok(total < 4e6, `${(total / 1e6).toFixed(1)} MB of models`);
  assert.ok(existsSync(new URL('../public/fonts/OFL.txt', import.meta.url)));
});
