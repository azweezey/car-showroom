// Aggressive simplification with meshoptimizer's sloppy simplifier (handles unwelded CAD meshes).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [,, src, out, ratioArg, errArg, only] = process.argv;
const ratio = +ratioArg, err = +errArg;
const doc = await io.read(src);
let before = 0, after = 0;
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const idxAcc = prim.getIndices(); if (!idxAcc) continue;
  const n = idxAcc.getCount();
  before += n / 3;
  const name = mesh.getName();
  const target = Math.max(24, Math.floor((n * ratio) / 3) * 3);
  if (n <= target || (only && !new RegExp(only).test(name))) { after += n / 3; continue; }
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = idxAcc.getScalar(i);
  const pos = prim.getAttribute('POSITION');
  const P = new Float32Array(pos.getCount() * 3);
  for (let i = 0; i < pos.getCount(); i++) { const a = [0,0,0]; pos.getElement(i, a); P.set(a, i*3); }
  const [dst] = MeshoptSimplifier.simplifySloppy(idx, P, 3, null, target, err);
  const arr = dst.length < 65535 && pos.getCount() < 65535 ? new Uint16Array(dst) : new Uint32Array(dst);
  idxAcc.setArray(arr);
  after += dst.length / 3;
}
await io.write(out, doc);
console.log('tris', before, '->', after);
