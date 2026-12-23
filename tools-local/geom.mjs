import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder});
const doc = await io.read(process.argv[2]);
const [cx, cy, cz, rad] = process.argv.slice(3).map(Number);
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
  const n = idx ? idx.getCount() : pos.getCount();
  const pts = [];
  for (let i = 0; i < n; i += 3) {
    const tri = [0,1,2].map(k => { const v = idx ? idx.getScalar(i+k) : i+k; const a=[0,0,0]; pos.getElement(v,a); return a; });
    const c = [0,1,2].map(k => (tri[0][k]+tri[1][k]+tri[2][k])/3);
    if (Math.hypot(c[0]-cx, c[1]-cy, c[2]-cz) < rad) pts.push({c: c.map(x=>+x.toFixed(4)), ys: tri.map(t=>+t[1].toFixed(4))});
  }
  console.log('triangles near:', pts.length);
  pts.sort((a,b)=>b.c[1]-a.c[1]);
  for (const p of pts.slice(0, 80)) console.log(JSON.stringify(p));
}
