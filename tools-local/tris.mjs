import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
const box = process.argv.slice(3).map(Number); // x0 x1 y0 y1 z0 z1
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue;
  const wm = n.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
    const P = (v) => { const a=[0,0,0]; pos.getElement(v,a); return [wm[0]*a[0]+wm[4]*a[1]+wm[8]*a[2]+wm[12], wm[1]*a[0]+wm[5]*a[1]+wm[9]*a[2]+wm[13], wm[2]*a[0]+wm[6]*a[1]+wm[10]*a[2]+wm[14]]; };
    const cnt = idx ? idx.getCount() : pos.getCount();
    let hits = [];
    for (let i = 0; i < cnt; i += 3) {
      const ps = [0,1,2].map(k => P(idx ? idx.getScalar(i+k) : i+k));
      const c = [0,1,2].map(j => (ps[0][j]+ps[1][j]+ps[2][j])/3);
      if (c[0]>=box[0]&&c[0]<=box[1]&&c[1]>=box[2]&&c[1]<=box[3]&&c[2]>=box[4]&&c[2]<=box[5]) hits.push(c.map(x=>+x.toFixed(3)).join(','));
    }
    if (hits.length) console.log(n.getName(), mesh.getName(), prim.getMaterial()?.getName(), hits.length, hits.slice(0,12).join(' | '));
  }
}
