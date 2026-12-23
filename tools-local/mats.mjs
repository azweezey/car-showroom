import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
for (const m of doc.getRoot().listMaterials()) console.log(m.getName(), m.getBaseColorFactor().map(x=>+x.toFixed(2)), 'metal', m.getMetallicFactor(), 'rough', m.getRoughnessFactor(), 'emis', m.getEmissiveFactor().map(x=>+x.toFixed(2)));
