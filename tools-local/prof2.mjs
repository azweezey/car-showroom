import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue;
  const wm = n.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const rows = [];
    for (let v = 0; v < pos.getCount(); v++) { const a=[0,0,0]; pos.getElement(v,a);
      const p = [wm[0]*a[0]+wm[4]*a[1]+wm[8]*a[2]+wm[12], wm[1]*a[0]+wm[5]*a[1]+wm[9]*a[2]+wm[13], wm[2]*a[0]+wm[6]*a[1]+wm[10]*a[2]+wm[14]];
      if (Math.abs(p[0]) < 0.1 && p[2] > 2.0 && p[2] < 2.5) rows.push(p); }
    if (rows.length) { rows.sort((a,b)=>a[2]-b[2]); console.log(n.getName(), prim.getMaterial()?.getName(), rows.map(p=>p.map(x=>x.toFixed(3)).join('/')).join('  ')); }
  }
}
