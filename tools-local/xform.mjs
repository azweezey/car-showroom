import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
for (const s of doc.getRoot().listScenes()) for (const n of s.listChildren()) console.log('root', n.getName(), n.getTranslation(), n.getRotation(), n.getScale(), n.listChildren().length);
for (const n of doc.getRoot().listNodes()) { const m = n.getWorldMatrix(); if (n.getMesh() && (Math.abs(m[0]-1)>1e-3 || Math.abs(m[5]-1)>1e-3 || m[12]||m[13]||m[14])) console.log(n.getName(), m.map(x=>+x.toFixed(3)).join(' ')); }
