// Paint studio for the luxury sedan. The colour logic follows the paint kit's paint-three.mjs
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
export interface PartsManifest { model: string; parts: PartDef[]; batches: Batch[]; }

export type GroupId = 'exterior' | 'seats' | 'rims' | 'calipers';
export type Target = { kind: 'group'; group: GroupId } | { kind: 'part'; id: string };

export const GROUPS: { id: GroupId; label: string; match: (p: PartDef) => boolean }[] = [
  { id: 'exterior', label: 'all exterior paint', match: (p) => p.paintable && p.category === 'ext' },
  { id: 'seats', label: 'all seats', match: (p) => p.paintable && p.part_id.startsWith('int_seat_') },
  { id: 'rims', label: 'all rims', match: (p) => p.paintable && /_rim_(lip|spokes)$/.test(p.part_id) },
  { id: 'calipers', label: 'brake calipers', match: (p) => p.paintable && p.part_id.startsWith('wheel_brake_caliper_') },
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
  private loc = new Map<string, PartLoc>();
  private batches: BatchState[] = [];
  private changes = new Map<string, string>();
  cutaway = false;

  constructor(readonly root: THREE.Object3D, manifest: PartsManifest) {
    this.parts = manifest.parts;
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
        this.loc.set(r.part_id, { mesh, start: r.start, count: r.count, base });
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
    const g = GROUPS.find((x) => x.id === t.group)!;
    return this.parts.filter((p) => g.match(p) && this.loc.has(p.part_id)).map((p) => p.part_id);
  }

  targetLabel(t: Target): string {
    if (t.kind === 'part') return this.defs.get(t.id)?.label ?? t.id;
    return GROUPS.find((x) => x.id === t.group)!.label;
  }

  private writePart(id: string, c: THREE.Color) {
    const l = this.loc.get(id)!;
    const bs = this.batches.find((b) => b.mesh === l.mesh)!;
    const index = l.mesh.geometry.index!;
    for (let i = l.start; i < l.start + l.count; i++) bs.color.setXYZ(index.getX(i), c.r, c.g, c.b);
    bs.color.needsUpdate = true;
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
      this.writePart(id, l.base);
      this.changes.delete(id);
    }
  }

  getConfig() { return Object.fromEntries(this.changes); }
  colorOf(id: string) { return this.changes.get(id) ?? null; }

  // Interior cutaway: hide the shell, roof, glass, lights and headliner so the cabin can be seen.
  setCutaway(on: boolean) {
    this.cutaway = on;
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
