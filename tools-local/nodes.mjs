import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
for (const n of doc.getRoot().listNodes()) {
  const m = n.getMesh(); if (!m) continue;
  let tris = 0; for (const p of m.listPrimitives()) { const idx = p.getIndices(); tris += (idx ? idx.getCount() : p.getAttribute('POSITION').getCount())/3; }
  const b = getBounds(n);
  console.log(n.getName().padEnd(16), m.getName().padEnd(12), m.listPrimitives().map(p=>p.getMaterial()?.getName()).join(',').padEnd(22), String(tris).padStart(7), 'min', b.min.map(x=>x.toFixed(2)).join(','), 'max', b.max.map(x=>x.toFixed(2)).join(','));
}
