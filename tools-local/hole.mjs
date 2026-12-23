import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld } from '@gltf-transform/functions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
await doc.transform(weld({ tolerance: 1e-5 }));
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue;
  const wm = n.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
    const P = (v) => { const a=[0,0,0]; pos.getElement(v,a); return [wm[0]*a[0]+wm[4]*a[1]+wm[8]*a[2]+wm[12], wm[1]*a[0]+wm[5]*a[1]+wm[9]*a[2]+wm[13], wm[2]*a[0]+wm[6]*a[1]+wm[10]*a[2]+wm[14]]; };
    // boundary edges
    const edges = new Map();
    const cnt = idx.getCount();
    for (let i = 0; i < cnt; i += 3) for (let k = 0; k < 3; k++) { const a = idx.getScalar(i+k), b = idx.getScalar(i+(k+1)%3); const key = Math.min(a,b)+'_'+Math.max(a,b); edges.set(key, (edges.get(key)||0)+1); }
    const bnd = [];
    for (const [key, c] of edges) if (c === 1) { const [a,b] = key.split('_').map(Number); const pa = P(a), pb = P(b);
      const inr = (p) => Math.abs(p[0]+0.0) < 0.15 && p[2] > 2.2 && p[2] < 2.5 && p[1] > 0.6 && p[1] < 0.8;
      if (inr(pa) || inr(pb)) bnd.push([a, pa.map(x=>+x.toFixed(3)), b, pb.map(x=>+x.toFixed(3))]); }
    if (bnd.length) { console.log(n.getName(), mesh.getName(), prim.getMaterial()?.getName(), 'boundary edges near hood:', bnd.length); for (const e of bnd) console.log(JSON.stringify(e)); }
  }
}
