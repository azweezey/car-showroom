// Visual upgrade pass: studio softbox environment, dark stone floor, gallery walls,
// ceiling light coves, contact shadows, and the Sculta-built showroom props.
// Props are merged by material (lounge) or drawn as InstancedMesh (rims, stands, shadows)
// so the whole pass adds only a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ---------- studio softbox environment (PMREM) ----------
// A small room with warm + cool overhead softbox strips, soft side fill panels and a dark floor bounce.
export function studioEnvironment(): THREE.Scene {
  const env = new THREE.Scene();
  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(24, 12, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.16, 0.16, 0.17), side: THREE.BackSide }),
  );
  env.add(shell);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.05, 0.055) }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -5.99;
  env.add(floor);

  const panel = (w: number, h: number, color: [number, number, number], intensity: number, pos: [number, number, number], look: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(...look);
    env.add(m);
  };
  // overhead softbox strips, alternating warm and cool, laid out like the ceiling coves
  for (let i = -2; i <= 2; i++) {
    const warm = i % 2 === 0;
    panel(2.2, 16, warm ? [1.0, 0.95, 0.86] : [0.88, 0.93, 1.0], warm ? 7 : 5, [i * 4.2, 5.9, 0], [i * 4.2, 0, 0]);
  }
  // long side cove strips
  panel(20, 1.2, [1.0, 0.96, 0.9], 4, [0, 5.2, -11.6], [0, 0, 0]);
  panel(20, 1.2, [1.0, 0.96, 0.9], 4, [0, 5.2, 11.6], [0, 0, 0]);
  // soft side fill panels (large, dim) for gentle vertical reflections on doors and glass
  panel(14, 5, [0.95, 0.95, 1.0], 1.1, [-11.8, 0.5, 0], [0, 0.5, 0]);
  panel(14, 5, [1.0, 0.96, 0.9], 0.9, [11.8, 0.5, 0], [0, 0.5, 0]);
  panel(16, 4, [1.0, 0.98, 0.95], 0.7, [0, 0.8, 11.8], [0, 0.8, 0]);
  // dark back panel gives contrast lines in the reflections
  panel(16, 4, [0.02, 0.02, 0.025], 1, [0, 0.8, -11.8], [0, 0.8, 0]);
  return env;
}

// ---------- procedural textures ----------
function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void, srgb: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// deterministic noise so the floor looks the same on every load
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

// dark honed stone: subtle cloudy mottling + faint 1.2 m tile seams. One tile of the texture = 4.8 m.
function stoneTextures() {
  const draw = (seams: boolean) => (ctx: CanvasRenderingContext2D, size: number) => {
    const rand = rng(7);
    ctx.fillStyle = seams ? '#8a8a8a' : '#b4b4b4';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 260; i++) {
      const x = rand() * size, y = rand() * size, r = 12 + rand() * 70;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const light = rand() > 0.5;
      g.addColorStop(0, light ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    if (seams) {
      ctx.strokeStyle = 'rgba(0,0,0,0.38)';
      ctx.lineWidth = 1.5;
      const step = size / 4; // 1.2 m tiles
      for (let i = 0; i <= 4; i++) {
        const p = Math.round(i * step) + 0.5;
        ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
      }
    }
  };
  return { map: canvasTexture(512, draw(true), true), rough: canvasTexture(512, draw(false), false) };
}

// soft car-footprint contact shadow: dark under the body, fading out past the bumpers
function shadowTexture(): THREE.CanvasTexture {
  const t = canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.scale(1, 0.5); // stretch into a car footprint (plane is longer along one axis)
    const g = ctx.createRadialGradient(0, 0, size * 0.08, 0, 0, size * 0.48);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.6)');
    g.addColorStop(0.8, 'rgba(255,255,255,0.2)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-size / 2, -size, size, size * 2);
    ctx.restore();
  }, false);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// planar UVs from world X/Z (the Bob floor has no UVs)
function planarUv(geo: THREE.BufferGeometry, mesh: THREE.Mesh, metresPerTile: number) {
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
    uv[i * 2] = v.x / metresPerTile;
    uv[i * 2 + 1] = v.z / metresPerTile;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// ---------- room materials ----------
export function restyleRoom(room: THREE.Group) {
  room.updateMatrixWorld(true);
  const stone = stoneTextures();
  room.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = (m.material as THREE.MeshStandardMaterial).clone();
    m.material = mat;
    switch (o.name) {
      case 'floor': {
        planarUv(m.geometry, m, 4.8);
        mat.map = stone.map;
        mat.roughnessMap = stone.rough;
        mat.color.set(0x4a4c50);       // dark honed stone, tinted by the texture
        mat.roughness = 0.42;
        mat.metalness = 0.0;
        mat.envMapIntensity = 0.55;    // honed, not a mirror
        break;
      }
      case 'wall_back': mat.color.set(0x8c8378); mat.roughness = 0.92; break;  // warm stone feature wall
      case 'wall_left': case 'wall_right': case 'wall_front': mat.color.set(0xd9d1c5); mat.roughness = 0.9; break; // warm gallery off-white
      case 'baseboard': mat.color.set(0x1b1a19); mat.roughness = 0.45; break;
      case 'ceiling': mat.color.set(0x8e8a84); mat.roughness = 0.95; break;
      case 'ceiling_panel': mat.color.set(0x6f6b66); mat.roughness = 0.95; break; // recessed centre, darker so the coves read
      case 'lights_main': mat.emissive.setRGB(1.0, 0.95, 0.86); mat.emissiveIntensity = 3.2; mat.color.set(0xffffff); break;
      case 'lights_side': mat.emissive.setRGB(1.0, 0.95, 0.88); mat.emissiveIntensity = 2.6; break;
      case 'accent': mat.emissiveIntensity = 0.9; break;
      case 'plinths': mat.color.set(0x232326); mat.roughness = 0.38; break;
      // replaced by the new Sculta props
      case 'plinth_rims': case 'counter': case 'counter_top': case 'bench': case 'bench_feet': m.visible = false; break;
    }
  });
  mergeWalls(room);
}

// the three plain gallery walls share one material look: draw them as one mesh (saves draw calls)
function mergeWalls(room: THREE.Group) {
  const walls: THREE.Mesh[] = [];
  room.traverse((o) => { if ((o as THREE.Mesh).isMesh && ['wall_left', 'wall_right', 'wall_front'].includes(o.name)) walls.push(o as THREE.Mesh); });
  if (walls.length < 2) return;
  room.updateMatrixWorld(true);
  const geos = walls.map((w) => {
    const g = w.geometry.clone();
    g.applyMatrix4(w.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    return g.index ? g.toNonIndexed() : g;
  });
  const merged = new THREE.Mesh(mergeGeometries(geos, false)!, walls[0].material);
  merged.name = 'walls_gallery';
  room.add(merged);
  for (const w of walls) w.visible = false;
}

// ---------- props ----------
interface Part { geo: THREE.BufferGeometry; mat: THREE.Material; name: string; }

function parts(root: THREE.Object3D): Part[] {
  root.updateMatrixWorld(true);
  const out: Part[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const geo = m.geometry.clone();
    geo.applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
    out.push({ geo, mat: m.material as THREE.Material, name: (m.material as THREE.Material).name || o.name });
  });
  return out;
}

function mergeByMaterial(list: Part[]): THREE.Mesh[] {
  // glTF gives each part its own material instance, so group by the material's look, not identity
  const groups = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  for (const p of list) {
    const m = p.mat as THREE.MeshStandardMaterial;
    const key = [m.name, m.type, m.color?.getHexString(), m.metalness, m.roughness, m.emissive?.getHexString(), m.transparent].join('|');
    const g = groups.get(key) ?? { mat: p.mat, geos: [] };
    g.geos.push(p.geo);
    groups.set(key, g);
  }
  return [...groups.values()].map(({ mat, geos }) => {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)!;
    return new THREE.Mesh(merged, mat);
  });
}

export interface UpgradeResult { calls: number; tris: number; }

export async function addProps(scene: THREE.Scene, loader: GLTFLoader, base: string, slots: [number, number, number][], carLengths: number[]): Promise<UpgradeResult> {
  const [rimGltf, standGltf, loungeGltf] = await Promise.all([
    loader.loadAsync(base + 'models/turntable-rim.glb'),
    loader.loadAsync(base + 'models/spec-stand.glb'),
    loader.loadAsync(base + 'models/lounge-props.glb'),
  ]);
  let calls = 0, tris = 0;
  const count = (g: THREE.BufferGeometry, n = 1) => { tris += n * (g.index ? g.index.count : g.attributes.position.count) / 3; };
  const m4 = new THREE.Matrix4();

  // illuminated turntable rims: sit on the plinth top (0.08), hugging the plinth edge
  for (const p of parts(rimGltf.scene)) {
    const mat = p.mat as THREE.MeshStandardMaterial;
    if (mat.name === 'led') { mat.emissiveIntensity = 2.2; mat.toneMapped = true; }
    const inst = new THREE.InstancedMesh(p.geo, mat, slots.length);
    slots.forEach((s, i) => inst.setMatrixAt(i, m4.makeTranslation(s[0], 0.08, s[2])));
    inst.name = 'turntable-rim-' + mat.name;
    scene.add(inst);
    calls++; count(p.geo, slots.length);
  }

  // contact shadows: 2 mm above the plinth surface, one instanced draw
  const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.9 });
  const shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, slots.length);
  const q = new THREE.Quaternion();
  slots.forEach((s, i) => {
    const len = carLengths[i];
    m4.compose(new THREE.Vector3(s[0], 0.082, s[2]), q, new THREE.Vector3(2.9, 1, len + 0.9));
    shadows.setMatrixAt(i, m4);
  });
  shadows.renderOrder = 1;
  shadows.name = 'contact-shadows';
  scene.add(shadows);
  calls++; count(shadowGeo, slots.length);

  // spec stands: front-right of each plinth on the floor, screen angled toward the viewer (+Z)
  const standParts = parts(standGltf.scene);
  // merge stand parts that share a material (obsidian plinth/post/head)
  const standMerged = mergeByMaterial(standParts);
  const standAt = slots.map((s) => new THREE.Vector3(s[0] + 2.35, 0, s[2] + 3.35));
  for (const mesh of standMerged) {
    const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, slots.length);
    standAt.forEach((p, i) => {
      // face the screen toward the entrance and slightly inward toward its car
      // the plaque screen faces -Z in the exported model, so turn it toward the entrance (+Z)
      const yaw = Math.PI / 2 + (slots[i][0] - p.x) * 0.12;
      m4.compose(p, q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
      inst.setMatrixAt(i, m4);
    });
    inst.name = 'spec-stand';
    scene.add(inst);
    calls++; count(mesh.geometry, slots.length);
  }

  // rear consultation lounge (already modelled in place along the back wall)
  for (const mesh of mergeByMaterial(parts(loungeGltf.scene))) {
    mesh.name = 'lounge';
    scene.add(mesh);
    calls++; count(mesh.geometry);
  }
  return { calls, tris };
}
