import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import fs from 'node:fs';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder});
const [,, src, slot, img, out] = process.argv;
const doc = await io.read(src);
for (const m of doc.getRoot().listMaterials()) {
  const t = slot === 'normal' ? m.getNormalTexture() : m.getBaseColorTexture();
  if (t) { t.setImage(fs.readFileSync(img)); t.setMimeType('image/png'); }
}
await io.write(out, doc);
