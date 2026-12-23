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
    const edges = new Map();
    const cnt = idx.getCount();
    for (let i = 0; i < cnt; i += 3) for (let k = 0; k < 3; k++) { const a = idx.getScalar(i+k), b = idx.getScalar(i+(k+1)%3); const key = Math.min(a,b)+'_'+Math.max(a,b); edges.set(key, (edges.get(key)||0)+1); }
    // adjacency of boundary edges -> loops
    const adj = new Map();
    for (const [key, c] of edges) if (c === 1) { const [a,b] = key.split('_').map(Number); if(!adj.has(a)) adj.set(a,[]); if(!adj.has(b)) adj.set(b,[]); adj.get(a).push(b); adj.get(b).push(a); }
    const seen = new Set();
    for (const start of adj.keys()) {
      if (seen.has(start)) continue;
      const comp = []; const st = [start];
      while (st.length) { const v = st.pop(); if (seen.has(v)) continue; seen.add(v); comp.push(v); for (const w of adj.get(v)) if (!seen.has(w)) st.push(w); }
      const ps = comp.map(P);
      const mn=[0,1,2].map(j=>Math.min(...ps.map(p=>p[j]))), mx=[0,1,2].map(j=>Math.max(...ps.map(p=>p[j])));
      const c=[0,1,2].map(j=>(mn[j]+mx[j])/2);
      if (process.env.ALL || (Math.abs(c[0]) < 0.2 if (Math.abs(c[0]) < 0.2 && c[2] > 1.6 && c[1] > 0.7)if (Math.abs(c[0]) < 0.2 && c[2] > 1.6 && c[1] > 0.7) c[2] > 1.6 if (Math.abs(c[0]) < 0.2 && c[2] > 1.6 && c[1] > 0.7)if (Math.abs(c[0]) < 0.2 && c[2] > 1.6 && c[1] > 0.7) c[1] > 0.7)) console.log(n.getName(), mesh.getName(), prim.getMaterial()?.getName(), 'loop verts', comp.length, 'c', c.map(x=>+x.toFixed(3)).join(','), 'size', [0,1,2].map(j=>+(mx[j]-mn[j]).toFixed(3)).join(','));
    }
  }
}
