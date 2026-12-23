import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld } from '@gltf-transform/functions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
const region = process.argv.slice(3).map(Number); // x0 x1 y0 y1 z0 z1
const out = [];
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue;
  const wm = n.getWorldMatrix();
  mesh.listPrimitives().forEach((prim, pi) => {
    const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
    const nv = pos.getCount();
    const P = [];
    for (let v = 0; v < nv; v++) { const a=[0,0,0]; pos.getElement(v,a); P.push([wm[0]*a[0]+wm[4]*a[1]+wm[8]*a[2]+wm[12], wm[1]*a[0]+wm[5]*a[1]+wm[9]*a[2]+wm[13], wm[2]*a[0]+wm[6]*a[1]+wm[10]*a[2]+wm[14]]); }
    // union-find on quantized positions
    const parent = [...Array(nv).keys()];
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    const map = new Map();
    for (let v = 0; v < nv; v++) { const k = P[v].map(x => Math.round(x*2000)).join(','); if (map.has(k)) parent[find(v)] = find(map.get(k)); else map.set(k, v); }
    const cnt = idx ? idx.getCount() : nv;
    for (let i = 0; i < cnt; i += 3) { const a = idx ? idx.getScalar(i) : i, b = idx ? idx.getScalar(i+1) : i+1, c = idx ? idx.getScalar(i+2) : i+2; parent[find(b)] = find(a); parent[find(c)] = find(a); }
    const comps = new Map();
    for (let i = 0; i < cnt; i += 3) { const a = idx ? idx.getScalar(i) : i; const r = find(a); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(i); }
    let ci = 0;
    for (const [r, tris] of comps) {
      const mn=[1e9,1e9,1e9], mx=[-1e9,-1e9,-1e9];
      for (const i of tris) for (let k=0;k<3;k++) { const vv = idx ? idx.getScalar(i+k) : i+k; for (let j=0;j<3;j++){ mn[j]=Math.min(mn[j],P[vv][j]); mx[j]=Math.max(mx[j],P[vv][j]); } }
      const c = mn.map((x,j)=>(x+mx[j])/2);
      if (c[0]>=region[0]&&c[0]<=region[1]&&c[1]>=region[2]&&c[1]<=region[3]&&c[2]>=region[4]&&c[2]<=region[5])
        out.push(`${n.getName()} | ${prim.getMaterial()?.getName()} | comp ${ci} | tris ${tris.length} | c ${c.map(x=>x.toFixed(3))} | size ${mn.map((x,j)=>(mx[j]-x).toFixed(3))}`);
      ci++;
    }
  });
}
console.log(out.join('\n'));
