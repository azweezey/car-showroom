import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder});
const doc = await io.read(process.argv[2]);
const xw = +(process.argv[3] || 0.02);
const verts = [];
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const pos = prim.getAttribute('POSITION');
  for (let i = 0; i < pos.getCount(); i++) { const a=[0,0,0]; pos.getElement(i,a); if (Math.abs(a[0]) < xw) verts.push(a); }
}
// bin by z
const bins = new Map();
for (const v of verts) { const b = Math.round(v[2]/0.02); bins.set(b, Math.max(bins.get(b) ?? -9, v[1])); }
console.log([...bins].sort((a,b)=>b[0]-a[0]).map(([b,y]) => (b*0.02).toFixed(2)+':'+y.toFixed(3)).join('  '));
