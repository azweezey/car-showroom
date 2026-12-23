import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { weld } from '@gltf-transform/functions';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder});
const doc = await io.read(process.argv[2]);
await doc.transform(weld({ tolerance: 1e-4 }));
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
  const nv = pos.getCount();
  const parent = new Int32Array(nv).map((_, i) => i);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const n = idx.getCount();
  for (let i = 0; i < n; i += 3) { const a = find(idx.getScalar(i)), b = find(idx.getScalar(i+1)), c = find(idx.getScalar(i+2)); parent[b] = a; parent[c] = a; }
  const groups = new Map();
  for (let i = 0; i < n; i += 3) { const r = find(idx.getScalar(i)); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); }
  const out = [];
  for (const [r, tris] of groups) {
    const mn = [9,9,9], mx = [-9,-9,-9];
    for (const t of tris) for (let k = 0; k < 3; k++) { const a=[0,0,0]; pos.getElement(idx.getScalar(t+k), a); for (let j=0;j<3;j++){ mn[j]=Math.min(mn[j],a[j]); mx[j]=Math.max(mx[j],a[j]); } }
    out.push({tris: tris.length, mn: mn.map(x=>+x.toFixed(3)), mx: mx.map(x=>+x.toFixed(3))});
  }
  out.sort((a,b)=>b.tris-a.tris);
  console.log('islands', out.length);
  for (const o of out) if (o.tris < 400) console.log(JSON.stringify(o));
  console.log('largest', JSON.stringify(out.slice(0,3)));
}
