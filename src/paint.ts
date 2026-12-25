// Paint studio for a customizable car (luxury sedan and classic sports car). The colour logic follows the paint kit's paint-three.mjs
// (same model package, CC BY 4.0 asset by sherif shawky): validate the part is paintable, set a
// six-digit hex colour, reset to the defaults.
//
// Difference: for Quest 2 the shipped model merges sections that share a material look into one
// mesh ("batch"). Each part keeps its own index range inside its batch, and colour lives in a
// per-vertex colour attribute, so every part can still be recoloured on its own.
import * as THREE from 'three';

export interface PartDef { part_id: string; label: string; category: string; paintable: boolean; cutaway_hidden: boolean; }
export interface Range { part_id: string; start: number; count: number; }
export interface Batch { node: string; ranges: Range[]; }
export interface GroupDef { id: string; label: string; category?: string; prefix?: string; suffix?: string; includes?: string; }
export interface PartsManifest { model: string; parts: PartDef[]; batches: Batch[]; groups?: GroupDef[]; }

export type GroupId = string;
export type Target = { kind: 'group'; group: GroupId } | { kind: 'part'; id: string };

// Default groups (luxury sedan). A manifest can list its own groups instead.
export const GROUPS: GroupDef[] = [
  { id: 'exterior', label: 'all exterior paint', category: 'ext' },
  { id: 'seats', label: 'all seats', prefix: 'int_seat_' },
  { id: 'rims', label: 'all rims', includes: '_rim_' },
  { id: 'calipers', label: 'brake calipers', prefix: 'wheel_brake_caliper_' },
];

export const SWATCHES: { name: string; hex: string }[] = [
  { name: 'Racing Green', hex: '#183d31' },
  { name: 'Ivory', hex: '#e8e2d5' },
  { name: 'Burgundy', hex: '#842b3b' },
  { name: 'Deep Blue', hex: '#253d68' },
  { name: 'Saddle', hex: '#a3693f' },
  { name: 'Charcoal', hex: '#242424' },
  { name: 'Silver', hex: '#c8ced4' },
  { name: 'Midnight', hex: '#11161c' },
];

interface PartLoc { mesh: THREE.Mesh; start: number; count: number; base: THREE.Color; }
interface BatchState { mesh: THREE.Mesh; ranges: Range[]; color: THREE.BufferAttribute; defaults: Float32Array; cloned: THREE.Material[]; originals: THREE.Material | THREE.Material[]; }

export class PaintStudio {
  readonly parts: PartDef[];
  private defs = new Map<string, PartDef>();
  private loc = new Map<string, PartLoc[]>();
  readonly groups: GroupDef[];
  private batches: BatchState[] = [];
  private changes = new Map<string, string>();
  cutaway = false;

  constructor(readonly root: THREE.Object3D, manifest: PartsManifest) {
    this.parts = manifest.parts;
    this.classicCut = manifest.parts.some((p) => p.part_id === 'int_roof_liner');
    this.groups = manifest.groups ?? GROUPS;
    for (const p of manifest.parts) this.defs.set(p.part_id, p);
    const byNode = new Map<string, THREE.Mesh>();
    root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) byNode.set(m.name, m); });
    for (const b of manifest.batches) {
      const mesh = byNode.get(b.node);
      if (!mesh) { console.warn('paint batch missing', b.node); continue; }
      const originals = mesh.material;
      const cloned = (Array.isArray(originals) ? originals : [originals]).map((m) => m.clone());
      mesh.material = Array.isArray(originals) ? cloned : cloned[0];
      const geo = mesh.geometry;
      const n = geo.attributes.position.count;
      const colors = new Float32Array(n * 3);
      const index = geo.index;
      for (const r of b.ranges) {
        // the material colour of this range becomes the vertex colour; the material turns white
        const src = cloned[0] as THREE.MeshStandardMaterial;
        const base = src.color.clone();
        if (!this.loc.has(r.part_id)) this.loc.set(r.part_id, []);
        this.loc.get(r.part_id)!.push({ mesh, start: r.start, count: r.count, base });
        if (!index) continue;
        for (let i = r.start; i < r.start + r.count; i++) {
          const v = index.getX(i);
          colors[v * 3] = base.r; colors[v * 3 + 1] = base.g; colors[v * 3 + 2] = base.b;
        }
      }
      const attr = new THREE.BufferAttribute(colors, 3);
      geo.setAttribute('color', attr);
      for (const m of cloned) { (m as THREE.MeshStandardMaterial).vertexColors = true; (m as THREE.MeshStandardMaterial).color.setRGB(1, 1, 1); m.needsUpdate = true; }
      this.batches.push({ mesh, ranges: b.ranges, color: attr, defaults: colors.slice(), cloned, originals });
    }
  }

  part(id: string) { return this.defs.get(id); }

  // which part a ray hit belongs to (uses the hit triangle's position in the index buffer)
  partFromHit(hit: THREE.Intersection): PartDef | null {
    const mesh = hit.object as THREE.Mesh;
    const bs = this.batches.find((b) => b.mesh === mesh);
    if (!bs || hit.faceIndex == null) return null;
    const at = hit.faceIndex * 3;
    const r = bs.ranges.find((r) => at >= r.start && at < r.start + r.count);
    return r ? this.defs.get(r.part_id) ?? null : null;
  }

  isLuxuryMesh(o: THREE.Object3D) { return this.batches.some((b) => b.mesh === o); }

  targetIds(t: Target): string[] {
    if (t.kind === 'part') return this.defs.get(t.id)?.paintable ? [t.id] : [];
    const g = this.groups.find((x) => x.id === t.group);
    if (!g) return [];
    return this.parts.filter((p) => p.paintable && this.loc.has(p.part_id)
      && (g.category ? p.category === g.category : true)
      && (g.prefix ? p.part_id.startsWith(g.prefix) : true)
      && (g.suffix ? p.part_id.endsWith(g.suffix) : true)
      && (g.includes ? p.part_id.includes(g.includes) : true)).map((p) => p.part_id);
  }

  targetLabel(t: Target): string {
    if (t.kind === 'part') return this.defs.get(t.id)?.label ?? t.id;
    return this.groups.find((x) => x.id === t.group)?.label ?? t.group;
  }

  private writePart(id: string, c: THREE.Color) {
    for (const l of this.loc.get(id) ?? []) {
      const bs = this.batches.find((b) => b.mesh === l.mesh)!;
      const index = l.mesh.geometry.index!;
      for (let i = l.start; i < l.start + l.count; i++) bs.color.setXYZ(index.getX(i), c.r, c.g, c.b);
      bs.color.needsUpdate = true;
    }
  }

  private restorePart(id: string) {
    for (const l of this.loc.get(id) ?? []) {
      const bs = this.batches.find((b) => b.mesh === l.mesh)!;
      const index = l.mesh.geometry.index!;
      for (let i = l.start; i < l.start + l.count; i++) {
        const v = index.getX(i);
        bs.color.setXYZ(v, bs.defaults[v * 3], bs.defaults[v * 3 + 1], bs.defaults[v * 3 + 2]);
      }
      bs.color.needsUpdate = true;
    }
  }

  setColor(id: string, hex: string) {
    const d = this.defs.get(id);
    if (!d || !d.paintable || !this.loc.has(id) || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
    this.writePart(id, new THREE.Color(hex));
    this.changes.set(id, hex.toLowerCase());
    return true;
  }

  paint(t: Target, hex: string) { let n = 0; for (const id of this.targetIds(t)) if (this.setColor(id, hex)) n++; return n; }

  reset(t?: Target) {
    const ids = t ? this.targetIds(t) : [...this.changes.keys()];
    for (const id of ids) {
      const l = this.loc.get(id);
      if (!l) continue;
      this.restorePart(id);
      this.changes.delete(id);
    }
  }

  getConfig() { return Object.fromEntries(this.changes); }
  colorOf(id: string) { return this.changes.get(id) ?? null; }

  // Classic sports car: the roof, pillars and window frames share batches with the cabin,
  // so the cutaway swaps in an index that drops those triangles, in car-local space.
  private classicCut = false;
  private cutIndex = new Map<THREE.Mesh, { full: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; cut: THREE.BufferAttribute }>();
  private cutBuilt = false;

  private buildClassicCutIndex() {
    if (this.cutBuilt || !this.classicCut) return;
    this.cutBuilt = true;
    this.root.updateWorldMatrix(true, true);
    const inv = this.root.matrixWorld.clone().invert();
    const clipNames = new Set(['batch_00', 'batch_05', 'batch_06', 'batch_07', 'batch_08']);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (const bs of this.batches) {
      const mesh = bs.mesh;
      if (!clipNames.has(mesh.name)) continue;
      const geo = mesh.geometry;
      const index = geo.index;
      const pos = geo.attributes.position;
      if (!index || !pos) continue;
      mesh.updateWorldMatrix(true, false);
      const toLocal = inv.clone().multiply(mesh.matrixWorld);
      const lower = mesh.name === 'batch_08';
      const kept: number[] = [];
      for (let i = 0; i < index.count; i += 3) {
        const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2);
        a.fromBufferAttribute(pos, ia).applyMatrix4(toLocal);
        b.fromBufferAttribute(pos, ib).applyMatrix4(toLocal);
        c.fromBufferAttribute(pos, ic).applyMatrix4(toLocal);
        const x = (a.x + b.x + c.x) / 3;
        const y = (a.y + b.y + c.y) / 3;
        const z = (a.z + b.z + c.z) / 3;
        const roof = y > 1.20 && z > -1.55 && z < 1.15;
        const pillar = y > 0.96 && z > -1.62 && z < 1.05 && Math.abs(x) > 0.46 && Math.abs(x) < 0.90;
        const frame = y > 1.04 && z > -1.48 && z < 1.08 && Math.abs(x) < 0.84;
        const shard = lower && ((y > 0.78 && Math.abs(x) > 0.42) || (y > 1.02 && z > 0.20 && z < 0.90 && Math.abs(x) < 0.62));
        if (roof || pillar || frame || shard) continue;
        kept.push(ia, ib, ic);
      }
      const arr = kept.length > 65535 || index.array instanceof Uint32Array ? new Uint32Array(kept) : new Uint16Array(kept);
      this.cutIndex.set(mesh, { full: index, cut: new THREE.BufferAttribute(arr, 1) });
    }
  }

  // Interior cutaway: hide the shell, roof, glass, lights and headliner so the cabin can be seen.
  setCutaway(on: boolean) {
    this.cutaway = on;
    if (this.classicCut) {
      this.buildClassicCutIndex();
      for (const b of this.batches) {
        const glassOrLiner = b.mesh.name === 'batch_04' || b.mesh.name === 'batch_09';
        b.mesh.visible = !on || !glassOrLiner;
        const ci = this.cutIndex.get(b.mesh);
        if (ci) b.mesh.geometry.setIndex(on ? ci.cut : (ci.full as THREE.BufferAttribute));
      }
      return;
    }
    for (const b of this.batches) {
      const hidden = this.defs.get(b.ranges[0].part_id)?.cutaway_hidden ?? true;
      b.mesh.visible = !on || !hidden;
    }
  }
}

export async function loadManifest(url: string): Promise<PartsManifest> {
  const r = await fetch(url);
  if (!r.ok) throw new Error('parts manifest ' + r.status);
  return r.json();
}
