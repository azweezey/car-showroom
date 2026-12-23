import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f); const r = doc.getRoot();
  let tris = 0;
  const names = [];
  for (const m of r.listMeshes()) for (const p of m.listPrimitives()) { const idx = p.getIndices(); tris += (idx ? idx.getCount() : p.getAttribute('POSITION').getCount())/3; }
  for (const n of r.listNodes()) if (n.getMesh()) names.push(n.getName() + ' [' + n.getMesh().listPrimitives().map(p=>p.getMaterial()?.getName()).join(',') + ']');
  const sc = r.getDefaultScene() || r.listScenes()[0];
  const b = getBounds(sc);
  console.log('==', f, 'tris', tris, 'meshes', r.listMeshes().length, 'mats', r.listMaterials().length, 'tex', r.listTextures().map(t=>t.getMimeType()+':'+t.getSize()).join(' '), 'bounds', JSON.stringify(b));
  console.log('materials:', r.listMaterials().map(m=>m.getName()).join(' | '));
  console.log(names.join('\n'));
}
