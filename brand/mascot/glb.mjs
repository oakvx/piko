/* Second half of sculpt.py: simplify the meshes and pack them into apps/site/public/models/piko.glb */
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(`${root}apps/site/package.json`);
const { Document, NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { meshopt, simplifyPrimitive, weldPrimitive } = require('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = require('meshoptimizer');

const TRIANGLES = { body: 15000, handOpen: 5200, handPoint: 4800 };
const TYPES = { float32: Float32Array, uint32: Uint32Array };
const index = JSON.parse(readFileSync(`${root}brand/mascot/.build/mesh.json`));
const bin = readFileSync(`${root}brand/mascot/.build/mesh.bin`);
const read = (part, key) => {
  const { off, len, dtype } = index[part][key],
    start = bin.byteOffset + off;
  return new TYPES[dtype](bin.buffer.slice(start, start + len * 4));
};

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
const doc = new Document(),
  buffer = doc.createBuffer(),
  scene = doc.createScene('piko');
const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
const skin = doc.createMaterial('skin').setRoughnessFactor(0.45).setMetallicFactor(0);
for (const [part, budget] of Object.entries(TRIANGLES)) {
  const prim = doc
    .createPrimitive()
    .setIndices(accessor('SCALAR', read(part, 'f')))
    .setAttribute('POSITION', accessor('VEC3', read(part, 'v')))
    .setAttribute('NORMAL', accessor('VEC3', read(part, 'n')))
    .setMaterial(skin);
  weldPrimitive(prim, {});
  const before = prim.getIndices().getCount() / 3;
  if (budget < before) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: budget / before, error: 0.002 });
  scene.addChild(doc.createNode(part).setMesh(doc.createMesh(part).addPrimitive(prim)));
  console.log(part, before, '->', prim.getIndices().getCount() / 3, 'triangles');
}
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const file = process.argv[2] ?? `${root}apps/site/public/models/piko.glb`;
await io.write(file, doc);
console.log(file, `${Math.round(statSync(file).size / 1024)} KB`);
