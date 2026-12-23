// Remove branding meshes from the classic sports car source: sticker/decal meshes, license plates,
// the ground plane, and the hanging air freshener. Output: models-src/classic/classic-stripped.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup } from '@gltf-transform/functions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read('models-src/classic/scene.gltf');
const drop = new Set(['930_stickers', 'plate', 'material_0', '930_wunderbaum']);
let removed = 0;
for (const n of doc.getRoot().listNodes()) {
  const m = n.getMesh(); if (!m) continue;
  if (m.listPrimitives().some(p => drop.has(p.getMaterial()?.getName()))) { n.setMesh(null); removed++; if (!n.listChildren().length) n.dispose(); }
}
await doc.transform(prune(), dedup());
await io.write('models-src/classic/classic-stripped.glb', doc);
console.log('removed nodes', removed);
