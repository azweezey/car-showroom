import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read('models-src/classic/classic-stripped.glb');
const dropNodes = process.argv[2].split(',');
for (const n of doc.getRoot().listNodes()) if (dropNodes.includes(n.getName())) { console.log('drop', n.getName()); n.setMesh(null); if (!n.listChildren().length) n.dispose(); }
await doc.transform(prune());
await io.write(process.argv[3], doc);
