import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import fs from 'node:fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read('models-src/luxury/lux-mr.glb');
const drop = new Set(['Sphere03_12 - Default_0', 'Sphere03_Material #2081_0', 'Rectangle0_wire_086086086_0', 'Sphere014_Material #2081_0', 'Sphere014_12 - Default_0']);
let dropped = 0;
for (const n of doc.getRoot().listNodes()) if (drop.has(n.getName())) { n.dispose(); dropped++; }
for (const n of doc.getRoot().listNodes()) { const nm = n.getName(); if (/^(Box607.*|Object018\..*)_19 - Default_0$/.test(nm)) { n.dispose(); dropped++; } }
for (const n of doc.getRoot().listNodes()) { if (/^Box607.*_03 RERR_0$/.test(n.getName())) { n.dispose(); dropped++; } }
// wheel centre caps + steering wheel centre carry the winged-B texture: paint them plain dark
const plain = fs.readFileSync('models-src/luxury/plain-dark.png');
for (const m of doc.getRoot().listMaterials()) if (m.getName() === '12_-_Default') { const t = m.getBaseColorTexture(); t.setImage(plain); t.setMimeType('image/png'); m.setBaseColorFactor([0.12, 0.12, 0.13, 1]); }
await doc.transform(prune());
await io.write('models-src/luxury/lux-stripped.glb', doc);
console.log('dropped', dropped);
