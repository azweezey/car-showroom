import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder});
const doc = await io.read(process.argv[2]);
const [x0,x1,y0,y1,z0,z1] = process.argv.slice(3).map(Number);
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices(); const uv = prim.getAttribute('TEXCOORD_0');
  const n = idx.getCount();
  for (let i = 0; i < n; i += 3) {
    const vs = [0,1,2].map(k => idx.getScalar(i+k));
    const ps = vs.map(v => { const a=[0,0,0]; pos.getElement(v,a); return a; });
    const hit = ps.some(p => p[0]>=x0&&p[0]<=x1&&p[1]>=y0&&p[1]<=y1&&p[2]>=z0&&p[2]<=z1);
    if (hit) console.log(i/3, ps.map(p=>p.map(x=>+x.toFixed(4)).join(',')).join(' | '), ' uv ', vs.map(v=>{const a=[0,0]; uv.getElement(v,a); return a.map(x=>+x.toFixed(3)).join(',')}).join(' '));
  }
}
