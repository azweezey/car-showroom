// Build the unbranded, paint-ready luxury sedan from the private paint kit.
// usage: node build-lux.mjs <kit.glb> <parts.json> <out.glb> <out-parts.json>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, mergeDocuments, unpartition } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import fs from 'node:fs';

const [src, partsPath, outGlb, outParts] = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const manifest = JSON.parse(fs.readFileSync(partsPath, 'utf8'));

// Brand parts: badges, emblems, the front plate (its texture reads BENTLEY), caliper markings.
const BRAND = [
  'detail_hood_badge', 'trim_hood_badge_wings', 'detail_front_license_plate',
  'detail_steering_badge', 'detail_steering_badge_wings',
  'wheel_front_left_center_badge', 'wheel_front_right_center_badge', 'wheel_rear_left_center_badge', 'wheel_rear_right_center_badge',
  'detail_caliper_front_left_marking', 'detail_caliper_front_right_marking', 'detail_caliper_rear_left_marking', 'detail_caliper_rear_right_marking',
];
const root = doc.getRoot();
let dropped = 0, droppedTris = 0;
const trisOf = (mesh) => mesh.listPrimitives().reduce((s, p) => s + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0);
for (const n of root.listNodes()) {
  if (BRAND.includes(n.getName())) { droppedTris += n.getMesh() ? trisOf(n.getMesh()) : 0; n.getMesh()?.dispose(); n.dispose(); dropped++; }
}

// Winged emblem modelled into the lower grille: two solid wing shapes in front of the mesh,
// plus four small pieces. They sit in front (local z < -0.095) in the middle of the grille.
let wingTris = 0;
for (const n of root.listNodes()) {
  if (n.getName() !== 'trim_grille_lower') continue;
  const prim = n.getMesh().listPrimitives()[0];
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices();
  const keep = [];
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  for (let k = 0; k < idx.getCount(); k += 3) {
    const ia = idx.getScalar(k), ib = idx.getScalar(k + 1), ic = idx.getScalar(k + 2);
    pos.getElement(ia, a); pos.getElement(ib, b); pos.getElement(ic, c);
    const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
    if (cz < -0.095 && Math.abs(cx) < 0.4) { wingTris++; continue; }
    keep.push(ia, ib, ic);
  }
  idx.setArray(new Uint32Array(keep));
}

// Textures: both embedded images are brand art (plate lettering, winged-B badge). Nothing kept uses them.
for (const t of root.listTextures()) t.dispose();

await doc.transform(prune(), dedup());

// Merge sections that look the same and share a cutaway group into one mesh each.
// Paintable sections are merged too; each keeps its own index range, and at runtime each
// vertex gets a colour (three.js vertex colours), so parts stay separately paintable.
const parts = new Map(manifest.parts.map((p) => [p.part_id, p]));
const keptInCutaway = (p) => p.category === 'int' && p.part_id !== 'int_headliner' && !p.part_id.startsWith('int_cabin_lining');
const lookKey = (m) => JSON.stringify([
  m.getBaseColorFactor().map((x) => +x.toFixed(4)), +m.getMetallicFactor().toFixed(3), +m.getRoughnessFactor().toFixed(3),
  m.getAlphaMode(), m.getDoubleSided(), m.getEmissiveFactor().map((x) => +x.toFixed(3)),
  ...['KHR_materials_clearcoat', 'KHR_materials_ior', 'KHR_materials_specular', 'KHR_materials_emissive_strength'].map((e) => {
    const x = m.getExtension(e); if (!x) return null;
    return Object.getOwnPropertyNames(Object.getPrototypeOf(x)).filter((k) => k.startsWith('get')).map((k) => { try { const v = x[k](); return typeof v === 'number' ? +v.toFixed(3) : Array.isArray(v) ? v.map((y) => +(+y).toFixed(3)) : null; } catch { return null; } });
  }),
]);
const groups = new Map();
for (const n of root.listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue;
  const p = parts.get(n.getName());
  if (!p) throw new Error('node not in manifest: ' + n.getName());
  const prim = mesh.listPrimitives()[0];
  if (mesh.listPrimitives().length !== 1) throw new Error('multi prim');
  const k = lookKey(prim.getMaterial()) + '|' + (keptInCutaway(p) ? 'in' : 'out') + '|' + prim.listSemantics().sort().join(',');
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(n);
}
const batches = [];
let bi = 0;
for (const [, nodes] of groups) {
  const ranges = [];
  const prims = [];
  for (const n of nodes) {
    const wm = n.getWorldMatrix();
    const ident = wm.every((x, i) => Math.abs(x - [1,0,0,0, 0,1,0,0, 0,0,1,0, wm[12], wm[13], wm[14], 1][i]) < 1e-5);
    if (!ident) throw new Error('unexpected transform on ' + n.getName());
    const prim = n.getMesh().listPrimitives()[0];
    const pos = prim.getAttribute('POSITION');
    const v = [0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, v); pos.setElement(i, [v[0] + wm[12], v[1] + wm[13], v[2] + wm[14]]); }
    prims.push({ prim, id: n.getName() });
    n.setTranslation([0, 0, 0]);
  }
  const target = nodes[0];
  const base = prims[0].prim;
  if (nodes.length > 1) {
    const sems = base.listSemantics();
    const arrays = {};
    for (const s of sems) {
      const acc = base.getAttribute(s);
      const total = prims.reduce((t, p) => t + p.prim.getAttribute(s).getCount(), 0);
      arrays[s] = { size: acc.getElementSize(), data: new Float32Array(total * acc.getElementSize()) };
    }
    let vOff = 0; const idxAll = [];
    for (const { prim, id } of prims) {
      const count = prim.getAttribute('POSITION').getCount();
      for (const s of sems) { const acc = prim.getAttribute(s); const tmp = []; for (let i = 0; i < count; i++) { acc.getElement(i, tmp); for (let j = 0; j < arrays[s].size; j++) arrays[s].data[(vOff + i) * arrays[s].size + j] = tmp[j]; } }
      const idx = prim.getIndices();
      ranges.push({ part_id: id, start: idxAll.length, count: idx.getCount() });
      for (let i = 0; i < idx.getCount(); i++) idxAll.push(idx.getScalar(i) + vOff);
      vOff += count;
    }
    for (const s of sems) base.getAttribute(s).setArray(arrays[s].data);
    base.getIndices().setArray(vOff > 65535 ? new Uint32Array(idxAll) : new Uint16Array(idxAll));
    for (const n of nodes.slice(1)) { n.getMesh()?.dispose(); n.dispose(); }
  } else {
    ranges.push({ part_id: prims[0].id, start: 0, count: base.getIndices().getCount() });
  }
  const name = 'batch_' + String(bi++).padStart(2, '0');
  target.setName(name);
  target.setExtras({});
  batches.push({ node: name, ranges });
}
await doc.transform(prune(), dedup());

// names: no brand in the shipped file
for (const s of root.listScenes()) { s.setExtras({}); }
for (const n of root.listNodes()) {
  if (/bentley|flying|spur/i.test(n.getName())) n.setName('luxury_sedan');
  const ex = n.getExtras();
  if (ex && Object.keys(ex).length) n.setExtras({ ...ex });
}
root.getAsset().generator = 'quest-lab';

await doc.transform(unpartition());
// meshopt compression like the other cars
const { meshopt } = await import('@gltf-transform/functions');
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
io.setVertexLayout?.('interleaved');
await io.write(outGlb, doc);

// shipped manifest: kept parts only, unbranded
const keptNames = new Set(batches.flatMap((b) => b.ranges.map((r) => r.part_id)));
const label = (id) => id.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const out = {
  model: 'luxury sedan',
  axes: { up: '+Y', front: '-Z' },
  parts: manifest.parts.filter((p) => !BRAND.includes(p.part_id)).map((p) => ({
    part_id: p.part_id, label: label(p.part_id), category: p.category, paintable: !!p.paintable,
    cutaway_hidden: !keptInCutaway(p),
  })),
  batches,
};
const json = JSON.stringify(out);
if (/bentley|flying|spur|porsche/i.test(json)) throw new Error('brand name in manifest');
for (const p of out.parts) if (!keptNames.has(p.part_id)) throw new Error('paintable missing ' + p.part_id);
fs.writeFileSync(outParts, JSON.stringify(out, null, 1));
const meshes = root.listNodes().filter((n) => n.getMesh()).length;
let tris = 0; for (const n of root.listNodes()) if (n.getMesh()) tris += trisOf(n.getMesh());
console.log(JSON.stringify({ droppedBrandNodes: dropped, droppedTris, wingTris, meshes, tris, batches: batches.length, parts: out.parts.length, paintable: out.parts.filter((p) => p.paintable).length, bytes: fs.statSync(outGlb).size }));
