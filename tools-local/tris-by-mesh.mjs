import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder});
const doc = await io.read(process.argv[2]);
const rows = [];
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const idx = p.getIndices(); rows.push([(idx ? idx.getCount() : p.getAttribute('POSITION').getCount())/3, m.getName(), p.getMaterial()?.getName()]); }
rows.sort((a,b)=>b[0]-a[0]);
console.log('total', rows.reduce((s,r)=>s+r[0],0), 'prims', rows.length);
for (const r of rows.slice(0, +process.argv[3] || 20)) console.log(r.join(' | '));
