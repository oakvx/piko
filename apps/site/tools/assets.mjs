/* Turns Poly Haven originals (CC0) into the small files the site ships.
   node tools/assets.mjs            download what is missing, then process
   The originals stay in tools/.cache and are never committed. */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplifyPrimitive, weldPrimitive, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const here = path.dirname(new URL(import.meta.url).pathname),
  cache = path.join(here, '.cache'),
  out = path.join(here, '../public/models');
const API = 'https://api.polyhaven.com',
  UA = { 'User-Agent': 'piko-site-assets/1.0' };

/* tex: longest texture side; tris: triangle budget; keep/drop: node names; split: cut one mesh into named parts */
export const MODELS = {
  metal_office_desk: { tex: 1024, tris: 7000, quality: 82 },
  desk_lamp_arm_01: { tex: 1024, tris: 9000, quality: 82, split: lampPart },
  classic_laptop: { tex: 1024, tris: 12000, quality: 84 },
  office_notepads: { tex: 512, keep: /a4_|note_/ },
  potted_plant_04: { tex: 512, tris: 9000 },
  Megaphone_01: { tex: 1024, tris: 9000 },
  mousetrap: { tex: 512, tris: 5000 },
  WetFloorSign_01: { tex: 512 },
  filmstrip_projector_8mm: { tex: 1024, tris: 14000 },
  book_encyclopedia_set_01: { tex: 1024, tris: 9000 },
  Television_01: { tex: 1024 },
  gamepad: { tex: 512, tris: 7000 },
  wooden_spoon: { tex: 512, tris: 3500 },
  rubber_duck_toy: { tex: 512, tris: 5000 },
};

/** The lamp ships as one rigid mesh; its loose pieces are clean enough to become four joints. */
function lampPart(min, max, light) {
  if (light || (min[1] > 0.58 && max[2] < -0.05) || min[1] > 0.7) return 'head';
  if (max[1] < 0.1) return 'clamp';
  if (max[1] > 0.43 || min[1] > 0.398) return 'upper';
  return 'lower';
}

async function json(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
async function save(url, file) {
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}
async function fetchModel(id) {
  const dir = path.join(cache, id),
    file = path.join(dir, `${id}.gltf`);
  if (fs.existsSync(file)) return file;
  const g = (await json(`${API}/files/${id}`)).gltf['1k'].gltf;
  await Promise.all([save(g.url, file), ...Object.entries(g.include).map(([k, v]) => save(v.url, path.join(dir, k)))]);
  return file;
}

/** Split a primitive into connected pieces, then regroup the pieces by joint name. */
function splitByPiece(doc, node, name) {
  const mesh = node.getMesh(),
    groups = {};
  for (const prim of mesh.listPrimitives()) {
    weldPrimitive(prim, {});
    const pos = prim.getAttribute('POSITION'),
      idx = prim.getIndices().getArray(),
      n = pos.getCount(),
      parent = Int32Array.from({ length: n }, (_, i) => i);
    const find = (i) => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]];
        return i;
      },
      seen = new Map(),
      p = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      pos.getElement(i, p);
      const k = p.map((v) => Math.round(v * 2e4)).join();
      if (seen.has(k)) parent[find(i)] = find(seen.get(k));
      else seen.set(k, i);
    }
    for (let i = 0; i < idx.length; i += 3) {
      parent[find(idx[i])] = find(idx[i + 1]);
      parent[find(idx[i + 1])] = find(idx[i + 2]);
    }
    const box = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      pos.getElement(i, p);
      const b = box.get(r) ?? [
        [9, 9, 9],
        [-9, -9, -9],
      ];
      for (let a = 0; a < 3; a++) {
        b[0][a] = Math.min(b[0][a], p[a]);
        b[1][a] = Math.max(b[1][a], p[a]);
      }
      box.set(r, b);
    }
    const light = prim.getMaterial().getName().endsWith('_light'),
      byPart = {};
    for (let i = 0; i < idx.length; i += 3) {
      const b = box.get(find(idx[i]));
      (byPart[name(b[0], b[1], light)] ??= []).push(idx[i], idx[i + 1], idx[i + 2]);
    }
    for (const [part, tri] of Object.entries(byPart)) {
      const map = new Map(),
        order = [];
      const ix = tri.map((i) => {
        if (!map.has(i)) {
          map.set(i, order.length);
          order.push(i);
        }
        return map.get(i);
      });
      const q = doc
        .createPrimitive()
        .setMaterial(prim.getMaterial())
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(ix)).setBuffer(doc.getRoot().listBuffers()[0]));
      for (const s of prim.listSemantics()) {
        const a = prim.getAttribute(s),
          e = [],
          arr = new (a.getArray().constructor)(order.length * a.getElementSize());
        order.forEach((o, i) => {
          a.getElement(o, e);
          for (let k = 0; k < a.getElementSize(); k++) arr[i * a.getElementSize() + k] = e[k];
        });
        q.setAttribute(s, doc.createAccessor().setType(a.getType()).setArray(arr).setBuffer(a.getBuffer()));
      }
      (groups[part] ??= []).push(q);
    }
  }
  const scene = doc.getRoot().listScenes()[0];
  for (const [part, prims] of Object.entries(groups)) {
    const m = doc.createMesh(part);
    prims.forEach((q) => m.addPrimitive(q));
    scene.addChild(doc.createNode(part).setMesh(m));
  }
  node.dispose();
  mesh.dispose();
}

async function processModel(io, id, o) {
  const doc = await io.read(await fetchModel(id));
  doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  const root = doc.getRoot();
  if (o.keep) for (const n of root.listNodes()) if (n.getMesh() && !o.keep.test(n.getName())) n.dispose();
  if (o.split) for (const n of root.listNodes().filter((n) => n.getMesh())) splitByPiece(doc, n, o.split);
  await doc.transform(dedup(), weld(), prune());
  const prims = root.listMeshes().flatMap((m) => m.listPrimitives()),
    count = (p) => p.getIndices().getCount() / 3,
    total = prims.reduce((s, p) => s + count(p), 0);
  if (o.tris && o.tris < total)
    for (const p of prims) if (count(p) > 60) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: o.tris / total, error: 0.004 });
  await doc.transform(
    prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [o.tex, o.tex], quality: o.quality ?? 78 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  const file = path.join(out, `${id}.glb`);
  await io.write(file, doc);
  console.log(
    id.padEnd(28),
    String(total).padStart(6),
    '->',
    String(prims.reduce((s, p) => s + count(p), 0)).padStart(6),
    'tris',
    (fs.statSync(file).size / 1024).toFixed(0).padStart(5),
    'KB',
    o.split
      ? root
          .listNodes()
          .map((n) => n.getName())
          .join()
      : '',
  );
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
  fs.mkdirSync(out, { recursive: true });
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  const only = process.argv.slice(2);
  await Promise.all(
    Object.entries(MODELS)
      .filter(([id]) => !only.length || only.includes(id))
      .map(([id, o]) => processModel(io, id, o)),
  );
}
