import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { studioEnvironment, restyleRoom, addProps } from './upgrade';
import { CARS, CLIPS, SLOTS, type CarDef, type ClipName } from './cars';
import { CarAudio, makeContext } from './audio';
import { Panel, type Btn } from './panels';
import { loadOwn, saveOwn, deleteOwn, clipFromName } from './own-recordings';
import { PaintStudio, loadManifest, SWATCHES, type Target, type GroupId } from './paint';
import { MetricsStore } from './metrics';
import { Guided, type Step } from './guided';
import { decodeColors, makeBuildUrl, drawQr, dealerConfig, submitLead, mailtoHref, loadLeads, leadsCsv, download, type Lead } from './leads';
import './style.css';

const BASE = import.meta.env.BASE_URL;
const params = new URLSearchParams(location.search);
const USE_PRIVATE = params.get('private') === '1';
const boot = (s: string) => { (window as any).__bootStep = s; };

// ---------- renderer / scene ----------
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.xr.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdfe3e8);
const pmrem = new THREE.PMREMGenerator(renderer);
const studioEnv = studioEnvironment();
scene.environment = pmrem.fromScene(studioEnv, 0.04).texture;
scene.environmentIntensity = 1.0;
pmrem.dispose();
scene.add(new THREE.HemisphereLight(0xfff6ea, 0x3a3a3e, 0.55));
const sun = new THREE.DirectionalLight(0xfff4e6, 1.35);
sun.position.set(4, 9, 6);
scene.add(sun);

// rig holds the player in VR (local-floor). Camera is a child so roomscale walking works.
const rig = new THREE.Group();
scene.add(rig);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 120);
rig.add(camera);

const listener = new THREE.AudioListener();
camera.add(listener);

// ---------- helpers ----------
const v = new THREE.Vector3();
function vertexBounds(root: THREE.Object3D): THREE.Box3 {
  // Box3.setFromObject mis-reads interleaved quantized attributes, so walk the vertices.
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
  });
  return box;
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const load = (url: string) => loader.loadAsync(BASE + url);

// ---------- state ----------
interface CarInstance {
  def: CarDef;
  root: THREE.Group;      // slot transform
  model: THREE.Object3D;
  audio: CarAudio;
  dots: THREE.Mesh[];
  runLight: THREE.Mesh;
  label: Panel;
  tris: number;
}
let ownClips: Awaited<ReturnType<typeof loadOwn>> = [];
const ownSet = new Set<string>();   // carId/clip pairs that use a recording picked on this device
const cars: CarInstance[] = [];
let selected = 1;
let detailsOn = false;
const audioCtx = makeContext();
const events: string[] = [];
const log = (e: string) => { events.push(e); if (events.length > 200) events.shift(); };

// ---------- room ----------
boot('loading showroom');
let room!: THREE.Group;
async function bootAll() {
ownClips = await loadOwn();
room = (await load('models/showroom.glb')).scene;
restyleRoom(room);
scene.add(room);
const floorMeshes: THREE.Object3D[] = [];
room.traverse((o) => { if (o.name === 'floor' || o.name === 'plinths') floorMeshes.push(o); });

// ---------- cars ----------
const dotGeo = new THREE.SphereGeometry(0.07, 16, 12);
const dotMat = new THREE.MeshBasicMaterial({ color: 0xffc53d });
const runGeo = new THREE.SphereGeometry(0.06, 16, 12);

for (let i = 0; i < CARS.length; i++) {
  const def = CARS[i];
  boot('loading ' + def.label);
  const gltf = await load(def.file);
  const model = gltf.scene;
  if (def.rotateY) model.rotation.y = def.rotateY;
  const holder = new THREE.Group();
  holder.add(model);
  // scale to real length, centre on x/z, sit on y = 0
  let b = vertexBounds(holder);
  const size = b.getSize(new THREE.Vector3());
  const s = def.length / Math.max(size.x, size.z);
  model.scale.multiplyScalar(s);
  b = vertexBounds(holder);
  const c = b.getCenter(new THREE.Vector3());
  model.position.x -= c.x;
  model.position.z -= c.z;
  model.position.y -= b.min.y;
  const root = new THREE.Group();
  root.position.set(...SLOTS[i]);
  root.add(holder);
  root.userData.carIndex = i;
  model.traverse((o) => { o.userData.carIndex = i; });
  scene.add(root);

  const audio = new CarAudio(listener, def, audioCtx, USE_PRIVATE);
  // exhaust at the back of the car (-Z is the tail), body sounds at the side
  audio.exhaust.position.set(0.35, 0.35, -def.length / 2 - 0.05);
  audio.body.position.set(0.95, 0.9, 0.2);
  root.add(audio.exhaust, audio.body);
  await audio.loadPrivate();
  if (ownClips.some((o) => o.carId === def.id)) {
    for (const o of ownClips.filter((o) => o.carId === def.id)) {
      try { audio.setFile(o.clip, await audioCtx.decodeAudioData(o.data.slice(0))); ownSet.add(def.id + '/' + o.clip); } catch { /* unreadable: keep the built-in sound */ }
    }
  }

  const dots = def.details.map((d) => {
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.set(...d.at);
    dot.userData.detail = d;
    dot.userData.carIndex = i;
    dot.visible = false;
    root.add(dot);
    return dot;
  });
  const runLight = new THREE.Mesh(runGeo, new THREE.MeshBasicMaterial({ color: 0x2fbf71 }));
  runLight.position.set(0, 2.25, 0);
  runLight.visible = false;
  root.add(runLight);
  const label = new Panel(1.6, 0.36, 512);
  label.mesh.position.set(0, 1.95, 0);
  root.add(label.mesh);

  let tris = 0;
  model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const g = m.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  cars.push({ def, root, model, audio, dots, runLight, label, tris });
}

// ---------- visual upgrade: contact shadows + Sculta turntable rims, spec stands, rear lounge ----------
boot('loading showroom props');
const upgrade = await addProps(scene, loader, BASE, SLOTS, CARS.map((d) => d.length));
log(`upgrade:props:${upgrade.calls}calls`);

// ---------- paint studio (one per customizable car: classic sports car + luxury sedan) ----------
const LUX = CARS.findIndex((d) => d.id === 'luxury');
const PAINT_MANIFESTS: Record<string, string> = { classic: 'models/classic-sports-parts.json', luxury: 'models/luxury-sedan-parts.json' };
const studios: (PaintStudio | null)[] = CARS.map(() => null);
let studio: PaintStudio | null = null;
let paintOpen = false;
let target: Target = { kind: 'group', group: 'exterior' };
let vrPaintOpen = false;
for (let i = 0; i < CARS.length; i++) {
  const file = PAINT_MANIFESTS[CARS[i].id];
  if (!file) continue;
  try {
    studios[i] = new PaintStudio(cars[i].model, await loadManifest(BASE + file));
  } catch (e) { console.warn('paint studio unavailable for ' + CARS[i].id, e); }
}
studio = studios[LUX];

// ---------- build link: ?car=<id>&p=part:hex,... restores a saved build ----------
const metrics = new MetricsStore();
metrics.bump('sessions');
let restoredBuild: { car: string; applied: number; requested: number } | null = null;
{
  const wantCar = params.get('car');
  const idx = wantCar ? CARS.findIndex((d) => d.id === wantCar) : -1;
  if (idx >= 0) {
    selected = idx;
    const colors = decodeColors(params.get('p'));
    const st = studios[idx];
    let applied = 0;
    if (st) for (const [id, hex] of Object.entries(colors)) if (st.setColor(id, hex)) applied++;
    restoredBuild = { car: CARS[idx].id, applied, requested: Object.keys(colors).length };
    studio = studios[idx];
    log(`build-link:${CARS[idx].id}:${applied}`);
  }
}
metrics.carPick(CARS[selected].id);

const luxSelected = () => !!studios[selected];
const syncStudio = () => { studio = studios[selected]; };

function drawLabel(i: number) {
  const c = cars[i];
  const p = c.label;
  p.clear(i === selected ? 'rgba(14,16,22,0.9)' : 'rgba(14,16,22,0.65)');
  p.text({ text: c.def.label, x: 0.8, y: 0.13, size: 0.12, align: 'center', bold: true });
  p.text({ text: c.audio.running ? '● engine running' : i === selected ? 'selected' : 'point + select to choose', x: 0.8, y: 0.26, size: 0.075, align: 'center', color: c.audio.running ? '#5fe39a' : '#c9ced8' });
  p.texture.needsUpdate = true;
}

// ---------- sound actions ----------
function playClip(i: number, clip: ClipName) {
  const c = cars[i];
  c.audio.play(clip);
  log(`sound:${c.def.id}:${clip}${c.audio.hasPrivate(clip) ? ':private' : ''}`);
  refresh();
}
function selectCar(i: number) {
  if (i === selected) return;
  // stop the previous car's engine so only one runs
  if (cars[selected].audio.running) cars[selected].audio.play('shutoff');
  selected = i;
  metrics.carPick(cars[i].def.id);
  log('select:' + cars[i].def.id);
  // leaving a car: its cutaway goes off; the paint panel closes (colours stay on that car)
  for (const st of studios) if (st?.cutaway) st.setCutaway(false);
  paintOpen = false;
  vrPaintOpen = false;
  vrAimed = null;
  target = { kind: 'group', group: 'exterior' };
  syncStudio();
  buildGroupButtons();
  if (!renderer.xr.isPresenting) focusPhoneCamera(true);
  // guided flow follows the newly selected car
  if (guideUsed && guided.step === 1 && luxSelected()) { paintOpen = true; vrPaintOpen = renderer.xr.isPresenting; fillPartList(); }
  if (guideUsed && guided.step === 2) { setCutawayTo(true); if (!renderer.xr.isPresenting) cabinView(); }
  if (guideUsed && guided.step === 3 && !renderer.xr.isPresenting && !saveModal.hidden) openSave();
  refresh();
}

// ---------- 2D (phone / desktop) UI ----------
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const carTabs = $('car-tabs');
CARS.forEach((d, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = d.label;
  b.dataset.i = String(i);
  b.addEventListener('click', () => selectCar(i));
  carTabs.appendChild(b);
});
const soundBar = $('sounds');
const SOUND_LABELS: Record<ClipName, string> = { start: 'Start', idle: 'Idle', rev: 'Rev', shutoff: 'Shut off', door: 'Door', trunk: 'Trunk' };
CLIPS.forEach((clip) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = SOUND_LABELS[clip];
  b.dataset.clip = clip;
  b.addEventListener('click', () => playClip(selected, clip));
  soundBar.appendChild(b);
});
$('details-btn').addEventListener('click', () => { detailsOn = !detailsOn; log('details:' + detailsOn); refresh(); });
$('credits-btn').addEventListener('click', () => { $('credits').hidden = false; });
$('credits-close').addEventListener('click', () => { $('credits').hidden = true; });
$('ask-btn').addEventListener('click', () => { $('ask').hidden = false; ($('ask-text') as HTMLTextAreaElement).focus(); });
$('ask-close').addEventListener('click', () => { $('ask').hidden = true; });
$('ask-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = ($('ask-text') as HTMLTextAreaElement).value.trim();
  const name = ($('ask-name') as HTMLInputElement).value.trim();
  if (!q) return;
  // MVP: leads are kept on this device only until the dealer decides where they go.
  const key = 'showroom-asks';
  const list = JSON.parse(localStorage.getItem(key) || '[]');
  list.push({ car: cars[selected].def.label, name, question: q, at: new Date().toISOString() });
  localStorage.setItem(key, JSON.stringify(list));
  log('ask:' + cars[selected].def.id);
  $('ask-done').hidden = false;
  ($('ask-text') as HTMLTextAreaElement).value = '';
});

// ---------- use my own recordings (kept on this device only) ----------
const ownRows = $('own-rows');
const ownStatus = $('own-status');
const isOwn = (carId: string, clip: ClipName) => ownSet.has(carId + '/' + clip);

async function applyOwnFile(carIndex: number, clip: ClipName, file: File): Promise<boolean> {
  const car = cars[carIndex];
  const data = await file.arrayBuffer();
  let buf: AudioBuffer;
  try { buf = await audioCtx.decodeAudioData(data.slice(0)); }
  catch { ownStatus.textContent = "couldn't read " + file.name + " as audio. try wav, mp3, m4a or ogg."; return false; }
  car.audio.setFile(clip, buf);
  ownSet.add(car.def.id + '/' + clip);
  const kept = await saveOwn({ carId: car.def.id, clip, name: file.name, data });
  log('own:' + car.def.id + ':' + clip);
  if (!kept) ownStatus.textContent = clip + " loaded for now, but this browser couldn't save it, so pick it again next time.";
  return true;
}

function drawOwnRows() {
  const car = cars[selected];
  $('own-car').textContent = 'for the ' + car.def.label;
  ownRows.innerHTML = '';
  CLIPS.forEach((clip) => {
    const row = document.createElement('div');
    row.className = 'own-row';
    const label = document.createElement('span');
    label.textContent = SOUND_LABELS[clip];
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/*,.wav,.mp3,.m4a,.ogg,.aac';
    input.dataset.clip = clip;
    input.setAttribute('aria-label', SOUND_LABELS[clip] + ' recording');
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      if (!f) return;
      ownStatus.textContent = '';
      if (await applyOwnFile(selected, clip, f)) ownStatus.textContent = SOUND_LABELS[clip] + ' now uses your recording.';
      drawOwnRows();
    });
    const src = document.createElement('span');
    const own = isOwn(car.def.id, clip);
    src.className = 'src' + (own ? ' own' : '');
    src.textContent = own ? 'your recording' : car.audio.hasPrivate(clip) ? 'local recording' : 'built-in sound';
    row.append(label, input, src);
    if (own) {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.textContent = 'remove';
      rm.dataset.remove = clip;
      rm.addEventListener('click', async () => {
        car.audio.clearFile(clip);
        ownSet.delete(car.def.id + '/' + clip);
        await deleteOwn(car.def.id, [clip]);
        ownStatus.textContent = SOUND_LABELS[clip] + ' is back to the built-in sound.';
        drawOwnRows();
      });
      row.append(rm);
    }
    ownRows.appendChild(row);
  });
}
$('own-btn').addEventListener('click', () => { ownStatus.textContent = ''; drawOwnRows(); $('own').hidden = false; });
$('own-close').addEventListener('click', () => { $('own').hidden = true; });
$('own-multi').addEventListener('change', async () => {
  const input = $('own-multi') as HTMLInputElement;
  const files = [...(input.files || [])];
  input.value = '';
  if (!files.length) return;
  const carIndex = selected;
  const used: string[] = [], skipped: string[] = [];
  for (const f of files) {
    const clip = clipFromName(f.name);
    if (clip && await applyOwnFile(carIndex, clip, f)) used.push(SOUND_LABELS[clip]);
    else if (!clip) skipped.push(f.name);
  }
  ownStatus.textContent = (used.length ? 'loaded: ' + used.join(', ') + '. ' : '') +
    (skipped.length ? "couldn't tell which clip these are for, so use the rows below: " + skipped.join(', ') : '');
  drawOwnRows();
});
$('own-clear').addEventListener('click', async () => {
  const car = cars[selected];
  const mine = CLIPS.filter((c) => isOwn(car.def.id, c));
  mine.forEach((c) => { car.audio.clearFile(c); ownSet.delete(car.def.id + '/' + c); });
  await deleteOwn(car.def.id, mine);
  ownStatus.textContent = 'cleared your recordings for the ' + car.def.label + '.';
  drawOwnRows();
});


// ---------- paint studio UI (phone / desktop) ----------
const paintPanel = $('paint');
const paintBtn = $('paint-btn') as HTMLButtonElement;
const partSel = $('paint-part') as HTMLSelectElement;
const catSel = $('paint-category') as HTMLSelectElement;
const swatchBox = $('paint-swatches');
SWATCHES.forEach((sw) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.style.background = sw.hex;
  b.title = sw.name;
  b.dataset.hex = sw.hex;
  b.setAttribute('aria-label', sw.name);
  b.addEventListener('click', () => applyPaint(sw.hex));
  swatchBox.appendChild(b);
});

// group buttons follow the selected car (the classic sports car has no separate calipers, so its 4th group is trim)
function buildGroupButtons() {
  const box = $('paint-groups');
  box.innerHTML = '';
  if (!studio) return;
  for (const g of studio.groups) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.group = g.id;
    b.textContent = g.label;
    box.appendChild(b);
  }
  const title = 'paint · ' + cars[selected].def.label;
  (document.querySelector('#paint .paint-head b') as HTMLElement).textContent = title;
}
buildGroupButtons();

function applyPaint(hex: string) {
  if (!studio || !luxSelected()) return;
  const n = studio.paint(target, hex);
  if (n > 0) metrics.swatchPick(hex);
  log(`paint:${target.kind === 'part' ? target.id : target.group}:${hex}:${n}`);
  drawPaintUi();
}
function setTarget(t: Target) { target = t; log('paint-target:' + (t.kind === 'part' ? t.id : t.group)); drawPaintUi(); }

function fillPartList() {
  if (!studio) return;
  const cat = catSel.value;
  const list = studio.parts.filter((p) => p.paintable && (cat === 'paintable' || p.category === cat));
  partSel.innerHTML = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = 'pick a part…';
  partSel.appendChild(none);
  for (const p of list) {
    const o = document.createElement('option');
    o.value = p.part_id;
    o.textContent = p.label;
    partSel.appendChild(o);
  }
  partSel.value = target.kind === 'part' && list.some((p) => p.part_id === (target as any).id) ? (target as Target & { id: string }).id : '';
}
catSel.addEventListener('change', fillPartList);
partSel.addEventListener('change', () => { if (partSel.value) setTarget({ kind: 'part', id: partSel.value }); });
$('paint-groups').addEventListener('click', (e) => {
  const g = (e.target as HTMLElement).closest('button')?.dataset.group as GroupId | undefined;
  if (g) setTarget({ kind: 'group', group: g });
});
($('paint-custom') as HTMLInputElement).addEventListener('input', (e) => applyPaint((e.target as HTMLInputElement).value));
$('paint-reset-part').addEventListener('click', () => { studio?.reset(target); log('paint-reset:target'); drawPaintUi(); });
$('paint-reset-all').addEventListener('click', () => { studio?.reset(); log('paint-reset:all'); drawPaintUi(); });
function toggleCutaway() {
  if (!studio || !luxSelected()) return;
  studio.setCutaway(!studio.cutaway);
  log('cutaway:' + studio.cutaway);
  if (!renderer.xr.isPresenting) orbit.pitch = studio.cutaway ? Math.max(orbit.pitch, 0.95) : 0.22;
  if (studio.cutaway && target.kind === 'group' && target.group === 'exterior') target = { kind: 'group', group: 'seats' };
  refresh();
}
$('cutaway-btn').addEventListener('click', toggleCutaway);
paintBtn.addEventListener('click', () => {
  if (!luxSelected()) return;
  paintOpen = !paintOpen;
  if (paintOpen) fillPartList();
  refresh();
});
$('paint-close').addEventListener('click', () => { paintOpen = false; refresh(); });

function drawPaintUi() {
  const ok = luxSelected();
  paintBtn.disabled = !ok;
  paintBtn.classList.toggle('on', ok && paintOpen);
  paintPanel.hidden = !(ok && paintOpen);
  document.body.classList.toggle('painting', ok && paintOpen);
  if (!studio) return;
  $('cutaway-btn').classList.toggle('on', studio.cutaway);
  $('cutaway-btn').textContent = studio.cutaway ? 'interior cutaway on' : 'interior cutaway';
  [...$('paint-groups').children].forEach((b) => b.classList.toggle('on', target.kind === 'group' && (b as HTMLElement).dataset.group === target.group));
  if (target.kind === 'part') partSel.value = [...partSel.options].some((o) => o.value === (target as any).id) ? (target as any).id : '';
  else partSel.value = '';
  const cur = target.kind === 'part' ? studio.colorOf(target.id) : null;
  $('paint-target').textContent = 'target: ' + studio.targetLabel(target) + (cur ? ' · ' + cur : '');
}

const detailCard = $('detail-card');

function refresh() {
  [...carTabs.children].forEach((b, i) => b.classList.toggle('on', i === selected));
  [...soundBar.children].forEach((b) => {
    const clip = (b as HTMLElement).dataset.clip as ClipName;
    b.classList.toggle('on', clip === 'idle' && cars[selected].audio.running);
  });
  $('details-btn').classList.toggle('on', detailsOn);
  $('engine-state').textContent = cars[selected].audio.running ? 'engine running' : 'engine off';
  $('engine-state').classList.toggle('running', cars[selected].audio.running);
  cars.forEach((c, i) => {
    c.dots.forEach((d) => (d.visible = detailsOn));
    c.runLight.visible = c.audio.running;
    drawLabel(i);
    c.label.mesh.visible = renderer.xr.isPresenting;
  });
  vrPanel.mesh.visible = renderer.xr.isPresenting && !vrPaintOpen;
  vrPaint.mesh.visible = renderer.xr.isPresenting && vrPaintOpen && luxSelected();
  drawVrPanel();
  drawVrPaint();
  drawPaintUi();
  drawVrAsk();
  drawVrGuide();
  drawVrSave();
}

// ---------- phone camera: orbit around the selected car ----------
const orbit = { yaw: 0.55, pitch: 0.22, dist: 6.4, userZoom: false, target: new THREE.Vector3() };
function focusPhoneCamera(snap = false) {
  const t = cars[selected].root.position;
  if (snap) orbit.target.set(t.x, 0.75, t.z);
}
focusPhoneCamera(true);
function updatePhoneCamera(dt: number) {
  const t = cars[selected].root.position;
  const cabin = guideUsed && guided.step === 2;
  orbit.target.lerp(new THREE.Vector3(t.x, cabin ? 0.95 : 0.75, t.z), Math.min(1, dt * 4));
  const cp = Math.cos(orbit.pitch);
  camera.position.set(
    orbit.target.x + Math.sin(orbit.yaw) * cp * orbit.dist,
    orbit.target.y + Math.sin(orbit.pitch) * orbit.dist,
    orbit.target.z + Math.cos(orbit.yaw) * cp * orbit.dist,
  );
  // keep the phone camera inside the room (walls at |x| 10, |z| 6.5)
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -9.6, 9.6);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -6.1, 6.1);
  camera.position.y = Math.min(camera.position.y, cabin ? 3.6 : 4.2);
  const wantFov = camera.aspect < 1 ? Math.min(80, 50 + (1 - camera.aspect) * 45) : 50;
  if (Math.abs(camera.fov - wantFov) > 0.01) { camera.fov = wantFov; camera.updateProjectionMatrix(); }
  // portrait phones: pull back so the whole car fits the narrow view
  if (camera.aspect < 0.8 && !orbit.userZoom) {
    const back = cabin ? Math.min(1.2, 0.8 / camera.aspect) : Math.min(2.2, 0.8 / camera.aspect);
    camera.position.sub(orbit.target).multiplyScalar(back).add(orbit.target);
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, -9.6, 9.6);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, -6.1, 6.1);
    // the pull-back can lift the camera into the ceiling; keep it under the roof in the cabin step
    if (cabin) camera.position.y = Math.min(camera.position.y, 3.6);
  }
  camera.lookAt(orbit.target);
  // labels face the camera on phones too, above each car
  cars.forEach((c) => { c.label.mesh.visible = !(guideUsed && guided.step === 2); c.label.mesh.quaternion.copy(camera.quaternion); });
}

// pointer: drag = spin, pinch/wheel = zoom, tap = detail / car
const pointers = new Map<number, { x: number; y: number }>();
let moved = 0, pinchStart = 0, downAt = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (renderer.xr.isPresenting) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  moved = 0; downAt = performance.now();
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinchStart = Math.hypot(a.x - b.x, a.y - b.y); }
});
canvas.addEventListener('pointermove', (e) => {
  if (renderer.xr.isPresenting || !pointers.has(e.pointerId)) return;
  const prev = pointers.get(e.pointerId)!;
  const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    moved += Math.abs(dx) + Math.abs(dy);
    orbit.yaw -= dx * 0.006;
    orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + dy * 0.004, -0.05, 1.2);
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchStart > 0) { orbit.userZoom = true; orbit.dist = THREE.MathUtils.clamp(orbit.dist * (pinchStart / d), 3.2, 14); }
    pinchStart = d;
    moved += 10;
  }
});
const raycaster = new THREE.Raycaster();
function pickAt(clientX: number, clientY: number, cam: THREE.Camera) {
  const r = canvas.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), cam);
  return raycaster;
}
function endPointer(e: PointerEvent) {
  if (renderer.xr.isPresenting) return;
  const wasTap = pointers.size === 1 && moved < 8 && performance.now() - downAt < 500;
  pointers.delete(e.pointerId);
  if (!wasTap) return;
  pickAt(e.clientX, e.clientY, camera);
  const dots = cars.flatMap((c) => c.dots).filter((d) => d.visible);
  const dh = raycaster.intersectObjects(dots, false)[0];
  if (dh) {
    const d = dh.object.userData.detail;
    detailCard.hidden = false;
    detailCard.innerHTML = `<b>${d.label}</b><span>${d.value}</span>`;
    log('detail:' + d.label);
    return;
  }
  detailCard.hidden = true;
  const hits = raycaster.intersectObjects(cars.map((c) => c.model), true).filter((h) => h.object.visible);
  const hit = hits[0];
  if (hit && paintOpen && luxSelected() && hit.object.userData.carIndex === selected) {
    // first paintable surface under the tap (skip glass and other protected bits in front of it)
    const ph = hits.find((h) => h.object.userData.carIndex === selected && studio!.partFromHit(h)?.paintable);
    if (ph) {
      const part = studio!.partFromHit(ph)!;
      catSel.value = 'paintable';
      fillPartList();
      setTarget({ kind: 'part', id: part.part_id });
      return;
    }
  }
  if (hit) selectCar(hit.object.userData.carIndex);
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => { if (!renderer.xr.isPresenting) orbit.userZoom = true; orbit.dist = THREE.MathUtils.clamp(orbit.dist * (1 + Math.sign(e.deltaY) * 0.1), 3.2, 14); }, { passive: true });

// ---------- VR panels ----------
// Sound panel stands to the right of each car, facing the entrance (+Z).
const vrPanel = new Panel(1.5, 1.45);
scene.add(vrPanel.mesh);
const vrAsk = new Panel(1.1, 0.5);
scene.add(vrAsk.mesh);
let askShown = false;

function drawVrPanel() {
  const c = cars[selected];
  const p = vrPanel;
  const pos = c.root.position;
  p.mesh.position.set(pos.x + 2.55, 1.35, pos.z + 1.3);
  p.mesh.rotation.set(0, -0.55, 0);
  p.clear();
  p.text({ text: c.def.label, x: 0.08, y: 0.11, size: 0.1, bold: true });
  p.text({ text: c.audio.running ? '● engine running' : '○ engine off', x: 1.42, y: 0.11, size: 0.065, align: 'right', color: c.audio.running ? '#5fe39a' : '#c9ced8' });
  const btns: Btn[] = [];
  CLIPS.forEach((clip, k) => {
    const col = k % 3, row = Math.floor(k / 3);
    btns.push({ id: 'snd:' + clip, label: SOUND_LABELS[clip], x: 0.08 + col * 0.46, y: 0.22 + row * 0.24, w: 0.42, h: 0.2, active: (clip === 'idle' || clip === 'start') && c.audio.running });
  });
  CARS.forEach((_, i) => btns.push({ id: 'car:' + i, label: ['1', '2', '3'][i], x: 0.08 + i * 0.3, y: 0.74, w: 0.26, h: 0.18, active: i === selected }));
  btns.push({ id: 'details', label: detailsOn ? 'details on' : 'details', x: 1.0, y: 0.74, w: 0.42, h: 0.18, active: detailsOn });
  btns.push({ id: 'ask', label: 'ask about this car', x: 0.08, y: 0.97, w: 0.9, h: 0.2, accent: true });
  btns.push({ id: 'credits', label: 'credits', x: 1.02, y: 0.97, w: 0.4, h: 0.2 });
  if (luxSelected()) btns.push({ id: 'paint', label: 'paint + interior cutaway', x: 0.08, y: 1.21, w: 1.34, h: 0.18, accent: true });
  p.drawButtons(btns);
}
function drawVrAsk() {
  const pos = cars[selected].root.position;
  vrAsk.mesh.position.set(pos.x + 2.2, 2.2, pos.z + 1.0);
  vrAsk.mesh.rotation.set(0, -0.55, 0);
  vrAsk.mesh.visible = askShown && renderer.xr.isPresenting;
  vrAsk.clear();
  vrAsk.text({ text: 'ask about this car', x: 0.06, y: 0.1, size: 0.08, bold: true });
  vrAsk.text({ text: 'questions are typed on the phone page.', x: 0.06, y: 0.24, size: 0.055, color: '#c9ced8' });
  vrAsk.text({ text: 'in the headset, ask the sales team in person.', x: 0.06, y: 0.32, size: 0.055, color: '#c9ced8' });
  vrAsk.drawButtons([{ id: 'close', label: 'close', x: 0.72, y: 0.38, w: 0.32, h: 0.1 }]);
}
const vrCredits = new Panel(2.0, 1.3);
scene.add(vrCredits.mesh);
let creditsShown = false;
function drawVrCredits() {
  vrCredits.mesh.visible = creditsShown && renderer.xr.isPresenting;
  const head = rig.position;
  vrCredits.mesh.position.set(head.x, 1.7, head.z - 2.2);
  vrCredits.clear();
  const lines = ($('credits-text') as HTMLElement).innerText.split('\n').filter((l) => l.trim());
  vrCredits.text({ text: 'credits', x: 0.08, y: 0.1, size: 0.09, bold: true });
  lines.slice(0, 9).forEach((l, i) => vrCredits.text({ text: l.slice(0, 70), x: 0.08, y: 0.24 + i * 0.1, size: 0.05 }));
  vrCredits.drawButtons([{ id: 'close', label: 'close', x: 1.55, y: 0.04, w: 0.38, h: 0.12 }]);
}


// VR paint panel: replaces the sound panel while open (luxury sedan only).
const vrPaint = new Panel(1.5, 1.45);
vrPaint.mesh.visible = false;
scene.add(vrPaint.mesh);
let vrAimed: string | null = null;   // last part picked with the right-hand ray

function drawVrPaint() {
  const p = vrPaint;
  const pos = cars[selected].root.position;
  p.mesh.position.set(pos.x + 2.55, 1.35, pos.z + 1.3);
  p.mesh.rotation.set(0, -0.55, 0);
  if (!studio) return;
  p.clear();
  p.text({ text: 'paint · ' + cars[selected].def.label, x: 0.08, y: 0.1, size: 0.09, bold: true });
  const aimed = target.kind === 'part' ? studio.targetLabel(target) : '';
  p.text({ text: 'target: ' + studio.targetLabel(target), x: 0.08, y: 0.22, size: 0.065, color: '#ffd479' });
  void aimed;
  const btns: Btn[] = [];
  btns.push({ id: 'pcut', label: studio.cutaway ? 'interior cutaway on' : 'interior cutaway', x: 0.8, y: 0.03, w: 0.62, h: 0.14, active: studio.cutaway });
  const groups: [string, string][] = [...studio.groups.map((g) => [g.id, g.id] as [string, string]), ['aimed', 'aimed part']];
  groups.forEach(([g, label], k) => {
    const active = g === 'aimed' ? target.kind === 'part' : target.kind === 'group' && target.group === g;
    btns.push({ id: 'pt:' + g, label, x: 0.08 + k * 0.272, y: 0.31, w: 0.252, h: 0.17, active, disabled: g === 'aimed' && !vrAimed });
  });
  SWATCHES.forEach((sw, k) => {
    const col = k % 4, row = Math.floor(k / 4);
    btns.push({ id: 'pc:' + sw.hex, label: sw.name.toLowerCase(), x: 0.08 + col * 0.34, y: 0.53 + row * 0.2, w: 0.32, h: 0.17 });
  });
  btns.push({ id: 'preset', label: 'reset target', x: 0.08, y: 0.97, w: 0.5, h: 0.18 });
  btns.push({ id: 'presetall', label: 'reset all', x: 0.62, y: 0.97, w: 0.38, h: 0.18 });
  btns.push({ id: 'pback', label: 'back', x: 1.04, y: 0.97, w: 0.38, h: 0.18 });
  p.drawButtons(btns);
  // colour chips behind the swatch labels
  const c = p.ctx, s = p.pxPerM;
  SWATCHES.forEach((sw, k) => {
    const col = k % 4, row = Math.floor(k / 4);
    const x = (0.08 + col * 0.34) * s, y = (0.53 + row * 0.2) * s;
    c.fillStyle = sw.hex;
    c.beginPath(); c.roundRect(x, y, 0.32 * s, 0.17 * s, 16); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 3; c.stroke();
    const light = ['#e8e2d5', '#c8ced4'].includes(sw.hex);
    c.fillStyle = light ? '#111111' : '#ffffff';
    c.font = `600 ${Math.round(0.055 * s)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(sw.name.toLowerCase(), x + 0.16 * s, y + 0.085 * s + 1);
  });
  p.texture.needsUpdate = true;
}

function pressButton(id: string) {
  log('vrpress:' + id);
  if (id.startsWith('snd:')) playClip(selected, id.slice(4) as ClipName);
  else if (id.startsWith('car:')) selectCar(+id.slice(4));
  else if (id === 'details') { detailsOn = !detailsOn; refresh(); }
  else if (id === 'ask') { askShown = !askShown; refresh(); drawVrAsk(); }
  else if (id === 'credits') { creditsShown = !creditsShown; drawVrCredits(); }
  else if (id === 'paint') { if (luxSelected()) { vrPaintOpen = true; refresh(); } }
  else if (id === 'pback') { vrPaintOpen = false; refresh(); }
  else if (id === 'pcut') toggleCutaway();
  else if (id.startsWith('pt:')) {
    const g = id.slice(3);
    if (g === 'aimed') { if (vrAimed) setTarget({ kind: 'part', id: vrAimed }); }
    else setTarget({ kind: 'group', group: g as GroupId });
    refresh();
  }
  else if (id.startsWith('pc:')) { applyPaint(id.slice(3)); refresh(); }
  else if (id === 'preset') { studio?.reset(target); log('paint-reset:target'); refresh(); }
  else if (id === 'presetall') { studio?.reset(); log('paint-reset:all'); refresh(); }
  else if (id.startsWith('gstep:')) guided.go(Number(id.slice(6)) as Step);
  else if (id === 'gsaveclose') { vrSaveOpen = false; drawVrSave(); }
}

// VR guided step row: a slim strip above the sound panel (1 Build / 2 Cabin / 3 Save)
const vrGuide = new Panel(1.5, 0.24, 512);
scene.add(vrGuide.mesh);
function drawVrGuide() {
  const p = vrGuide;
  const pos = cars[selected].root.position;
  p.mesh.position.set(pos.x + 2.55, 2.2, pos.z + 1.3);
  p.mesh.rotation.set(0, -0.55, 0);
  p.mesh.visible = renderer.xr.isPresenting && !vrPaintOpen;
  p.clear();
  const labels = ['1 Build', '2 Cabin', '3 Save'];
  p.drawButtons(labels.map((label, k) => ({ id: 'gstep:' + (k + 1), label, x: 0.04 + k * 0.48, y: 0.035, w: 0.46, h: 0.17, active: guided.step === k + 1 })));
}

// VR save panel: QR of the build link, shown in step 3
const vrSave = new Panel(1.1, 1.35);
vrSave.mesh.visible = false;
scene.add(vrSave.mesh);
let vrSaveOpen = false;
const vrQrCanvas = document.createElement('canvas');
function drawVrSave() {
  const p = vrSave;
  p.mesh.visible = vrSaveOpen && renderer.xr.isPresenting;
  if (!p.mesh.visible) return;
  const pos = cars[selected].root.position;
  p.mesh.position.set(pos.x - 2.2, 1.55, pos.z + 1.2);
  p.mesh.rotation.set(0, 0.55, 0);
  p.clear();
  p.text({ text: 'save your build', x: 0.55, y: 0.09, size: 0.08, align: 'center', bold: true });
  const url = currentBuildUrl();
  if (vrQrCanvas.dataset.text !== url) drawQr(vrQrCanvas, url, 512);
  const side = 0.8 * p.pxPerM;
  p.ctx.drawImage(vrQrCanvas, (p.canvas.width - side) / 2, 0.17 * p.pxPerM, side, side);
  const n = Object.keys(currentColors()).length;
  p.text({ text: cars[selected].def.label + (n ? ` · ${n} painted parts` : ' · stock finish'), x: 0.55, y: 1.04, size: 0.055, align: 'center', color: '#c9ced8' });
  p.text({ text: 'scan with a phone to open + send', x: 0.55, y: 1.12, size: 0.05, align: 'center', color: '#c9ced8' });
  p.drawButtons([{ id: 'gsaveclose', label: 'close', x: 0.35, y: 1.19, w: 0.4, h: 0.12 }]);
}

// hint panel (guided first visit)
const hint = new Panel(1.8, 0.7);
scene.add(hint.mesh);
let hintUntil = 0;
function drawHint() {
  hint.clear();
  hint.text({ text: 'welcome to the showroom', x: 0.9, y: 0.12, size: 0.1, align: 'center', bold: true });
  hint.text({ text: 'left stick: point at the floor, release to teleport', x: 0.9, y: 0.3, size: 0.065, align: 'center' });
  hint.text({ text: 'right stick: left / right to snap turn 30°', x: 0.9, y: 0.42, size: 0.065, align: 'center' });
  hint.text({ text: 'right hand or controller: point + trigger / pinch to press', x: 0.9, y: 0.54, size: 0.065, align: 'center' });
  hint.texture.needsUpdate = true;
}
drawHint();

// ---------- XR input ----------
interface PointerState { ray: THREE.Group; line: THREE.Line; hand: boolean; teleporting: boolean; target: THREE.Vector3 | null; }
const pointersXR: PointerState[] = [];
const marker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5fe39a, transparent: true, opacity: 0.85 }));
marker.visible = false;
scene.add(marker);

for (let i = 0; i < 2; i++) {
  const ray = renderer.xr.getController(i);
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
  line.scale.z = 5;
  ray.add(line);
  rig.add(ray);
  const st: PointerState = { ray, line, hand: false, teleporting: false, target: null };
  pointersXR.push(st);
  ray.addEventListener('connected', (e: any) => {
    ray.userData.handedness = e.data.handedness;
    ray.userData.inputSource = e.data;
    st.hand = !!e.data.hand;
  });
  ray.addEventListener('selectstart', () => onSelectStart(st));
  ray.addEventListener('selectend', () => onSelectEnd(st));
  const hand = renderer.xr.getHand(i);
  rig.add(hand);
}

const tmpM = new THREE.Matrix4();
const rayO = new THREE.Vector3(), rayD = new THREE.Vector3();
function rayFrom(st: PointerState) {
  tmpM.identity().extractRotation(st.ray.matrixWorld);
  rayO.setFromMatrixPosition(st.ray.matrixWorld);
  rayD.set(0, 0, -1).applyMatrix4(tmpM);
  raycaster.set(rayO, rayD);
}
// left hand moves (teleport), right hand interacts. Hands report handedness too.
function isMover(st: PointerState) { return st.ray.userData.handedness === 'left'; }

function panelHit(st: PointerState): { panel: Panel; btn: Btn } | null {
  rayFrom(st);
  const panels = [vrPanel, vrPaint, vrAsk, vrCredits, vrGuide, vrSave].filter((p) => p.mesh.visible);
  const hit = raycaster.intersectObjects(panels.map((p) => p.mesh), false)[0];
  if (!hit || !hit.uv) return null;
  const panel = panels.find((p) => p.mesh === hit.object)!;
  const btn = panel.hit(hit.uv);
  return btn ? { panel, btn } : null;
}

function onSelectStart(st: PointerState) {
  if (isMover(st)) { st.teleporting = true; return; }
  const h = panelHit(st);
  if (h) { pressButton(h.btn.id); return; }
  rayFrom(st);
  const dots = cars.flatMap((c) => c.dots).filter((d) => d.visible);
  const dh = raycaster.intersectObjects(dots, false)[0];
  if (dh) {
    const d = dh.object.userData.detail;
    askShown = false;
    detailPanel(d.label, d.value, dh.point);
    log('detail:' + d.label);
    return;
  }
  const carHits = raycaster.intersectObjects(cars.map((c) => c.model), true).filter((h) => h.object.visible);
  const carHit = carHits[0];
  // paint panel open: aiming at the luxury sedan picks the part under the ray
  if (carHit && vrPaintOpen && luxSelected() && carHit.object.userData.carIndex === selected) {
    const ph = carHits.find((h) => h.object.userData.carIndex === selected && studio!.partFromHit(h)?.paintable);
    if (ph) {
      vrAimed = studio!.partFromHit(ph)!.part_id;
      setTarget({ kind: 'part', id: vrAimed });
      refresh();
    }
    return;
  }
  if (carHit) selectCar(carHit.object.userData.carIndex);
}
function onSelectEnd(st: PointerState) {
  if (st.teleporting && st.target) {
    rig.position.x = st.target.x;
    rig.position.z = st.target.z;
    log('teleport');
  }
  st.teleporting = false;
  st.target = null;
  marker.visible = false;
}

const detailP = new Panel(0.9, 0.32, 512);
detailP.mesh.visible = false;
scene.add(detailP.mesh);
let detailUntil = 0;
function detailPanel(label: string, value: string, at: THREE.Vector3) {
  detailP.clear();
  detailP.text({ text: label, x: 0.45, y: 0.1, size: 0.07, align: 'center', color: '#c9ced8' });
  detailP.text({ text: value, x: 0.45, y: 0.22, size: 0.09, align: 'center', bold: true });
  detailP.texture.needsUpdate = true;
  detailP.mesh.position.copy(at).add(new THREE.Vector3(0, 0.3, 0));
  detailP.mesh.visible = true;
  detailUntil = performance.now() + 5000;
}

// snap turn + thumbstick teleport
const stickPrev = [0, 0];
function updateSticks() {
  const session = renderer.xr.getSession();
  if (!session) return;
  for (const src of session.inputSources) {
    const gp = src.gamepad;
    if (!gp || !src.handedness) continue;
    const ax = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] ?? 0;
    const ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] ?? 0;
    const idx = src.handedness === 'left' ? 0 : 1;
    if (src.handedness === 'right') {
      if (Math.abs(ax) > 0.7 && stickPrev[idx] === 0) { snapTurn(ax > 0 ? -1 : 1); stickPrev[idx] = Math.sign(ax); }
      if (Math.abs(ax) < 0.3) stickPrev[idx] = 0;
    } else {
      const st = pointersXR.find((p) => p.ray.userData.handedness === 'left');
      if (!st) continue;
      if (ay < -0.7) st.teleporting = true;
      else if (st.teleporting && ay > -0.3 && !(src.gamepad?.buttons[0]?.pressed)) onSelectEnd(st);
    }
  }
}
function snapTurn(dir: number) {
  // rotate the rig around the head so the player stays in place
  const head = new THREE.Vector3();
  camera.getWorldPosition(head);
  const a = dir * THREE.MathUtils.degToRad(30);
  rig.position.sub(head);
  rig.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
  rig.position.add(head);
  rig.rotation.y += a;
  log('snap:' + dir);
}

function updatePointers() {
  for (const st of pointersXR) {
    if (!st.ray.visible && !st.hand) { st.line.visible = false; continue; }
    st.line.visible = true;
    if (st.teleporting && isMover(st)) {
      rayFrom(st);
      // arc-free straight ray to the floor
      const hits = raycaster.intersectObjects(floorMeshes, false);
      const h = hits.find((x) => x.point.y < 0.2);
      if (h && Math.abs(h.point.x) < 9.4 && Math.abs(h.point.z) < 6.0) {
        st.target = h.point.clone();
        marker.position.copy(h.point).setY(0.012);
        marker.visible = true;
        (st.line.material as THREE.LineBasicMaterial).color.set(0x5fe39a);
      } else { st.target = null; marker.visible = false; }
    } else if (!isMover(st)) {
      const h = panelHit(st);
      for (const p of [vrPanel, vrPaint, vrAsk, vrCredits, vrGuide, vrSave]) p.setHover(h && h.panel === p ? h.btn.id : null);
      drawVrPanel(); drawVrPaint(); drawVrAsk();
      if (creditsShown) drawVrCredits();
    }
  }
}

// ---------- session ----------
const vrBtn = $('vr-btn') as HTMLButtonElement;
let vrSupported = false;
if (navigator.xr) {
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    vrSupported = ok;
    vrBtn.textContent = ok ? 'Enter VR' : 'VR not available on this device';
    vrBtn.disabled = !ok;
  }).catch(() => { vrBtn.textContent = 'VR not available'; vrBtn.disabled = true; });
} else { vrBtn.textContent = 'VR not available on this device'; vrBtn.disabled = true; }

vrBtn.addEventListener('click', async () => {
  if (!navigator.xr || !vrSupported) return;
  if (audioCtx.state === 'suspended') void audioCtx.resume();
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
    await renderer.xr.setSession(session);
  } catch (e) {
    vrBtn.textContent = 'could not start VR, try again';
    console.warn(e);
  }
});
renderer.xr.addEventListener('sessionstart', () => {
  document.body.classList.add('xr');
  rig.position.set(0, 0, 5.0);
  rig.rotation.set(0, 0, 0);
  hintUntil = performance.now() + 12000;
  metrics.bump('vrSessions');
  log('xr:start');
  refresh();
});
renderer.xr.addEventListener('sessionend', () => {
  document.body.classList.remove('xr');
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  log('xr:end');
  metrics.flush();
  if (guided.step === 2) guided.setHint(luxSelected() ? 'interior cutaway on · try Start, Rev and Door' : 'cabin view · try Start, Rev and Door');
  refresh();
});

// ---------- loop ----------
const clock = new THREE.Clock();
let frames = 0, fpsT = performance.now(), fps = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const xr = renderer.xr.isPresenting;
  metrics.tick(xr);
  if (xr) {
    updateSticks();
    updatePointers();
    hint.mesh.visible = performance.now() < hintUntil;
    if (hint.mesh.visible) {
      const head = new THREE.Vector3();
      camera.getWorldPosition(head);
      hint.mesh.position.set(rig.position.x, 1.9, rig.position.z - 2.4);
    }
    const camPos = new THREE.Vector3();
    camera.getWorldPosition(camPos);
    cars.forEach((c) => c.label.mesh.lookAt(camPos.x, c.label.mesh.getWorldPosition(new THREE.Vector3()).y, camPos.z));
    if (detailP.mesh.visible) detailP.mesh.lookAt(camPos);
  } else {
    hint.mesh.visible = false;
    updatePhoneCamera(dt);
  }
  if (detailP.mesh.visible && performance.now() > detailUntil) detailP.mesh.visible = false;
  // running light pulses gently (state cue)
  const pulse = 1 + Math.sin(performance.now() / 250) * 0.15;
  cars.forEach((c) => { if (c.audio.running !== c.runLight.visible) { c.runLight.visible = c.audio.running; drawLabel(cars.indexOf(c)); } c.runLight.scale.setScalar(pulse); });
  renderer.render(scene, camera);
  frames++;
  if (performance.now() - fpsT > 1000) { fps = frames; frames = 0; fpsT = performance.now(); }
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});


// ---------- guided flow, save-your-build, lead capture, dealer stats ----------
const dealer = dealerConfig();
const stepsSeen = new Set<Step>();

function currentColors(): Record<string, string> {
  return studios[selected]?.getConfig() ?? {};
}
function currentBuildUrl() { return makeBuildUrl(cars[selected].def.id, currentColors()); }

function setCutawayTo(on: boolean) {
  if (!studio || !luxSelected() || studio.cutaway === on) return;
  studio.setCutaway(on);
  log('cutaway:' + studio.cutaway);
}

function cabinView() {
  // clean look down into the cabin from the front three-quarter side
  orbit.pitch = 0.8;
  orbit.yaw = 0.5;
  orbit.dist = 5.6;
  orbit.userZoom = false;
}

const soundButtons = () => [...soundBar.children] as HTMLElement[];
function highlightSounds(on: boolean) {
  for (const b of soundButtons()) b.classList.toggle('hl', on && ['start', 'rev', 'door'].includes(b.dataset.clip || ''));
}

const saveModal = $('save');
const qrCanvas = $('save-qr') as HTMLCanvasElement;
let saveBuildCounted = false;

function summarize(el: HTMLElement) {
  const colors = currentColors();
  const byHex = new Map<string, number>();
  for (const hex of Object.values(colors)) byHex.set(hex, (byHex.get(hex) || 0) + 1);
  el.innerHTML = '';
  const title = document.createElement('b');
  title.textContent = cars[selected].def.label;
  el.appendChild(title);
  const line = document.createElement('div');
  line.textContent = byHex.size ? `custom finish · ${Object.keys(colors).length} painted part${Object.keys(colors).length === 1 ? '' : 's'}` : 'stock finish';
  el.appendChild(line);
  if (byHex.size) {
    const chips = document.createElement('div');
    chips.className = 'save-chips';
    for (const [hex, n] of byHex) {
      const chip = document.createElement('span');
      chip.className = 'save-chip';
      const dot = document.createElement('i');
      dot.style.background = hex;
      chip.append(dot, document.createTextNode(`${hex} · ${n}`));
      chips.appendChild(chip);
    }
    el.appendChild(chips);
  }
}

function openSave() {
  summarize($('save-summary'));
  const url = currentBuildUrl();
  drawQr(qrCanvas, url, 200);
  $('build-url').textContent = url;
  $('lead-status').hidden = true;
  ($('lead-mailto') as HTMLAnchorElement).hidden = true;
  saveModal.hidden = false;
  if (!saveBuildCounted) { saveBuildCounted = true; metrics.bump('buildsSaved'); }
  log('save:open');
  drawVrSave();
}
function closeSave() { saveModal.hidden = true; vrSaveOpen = false; drawVrSave(); }
$('save-close').addEventListener('click', closeSave);

$('copy-build').addEventListener('click', async () => {
  const url = currentBuildUrl();
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch {
    const ta = document.createElement('textarea');
    ta.value = url;
    document.body.appendChild(ta);
    ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  $('copy-build').textContent = ok ? 'Copied!' : 'Copy failed, link shown below';
  $('build-url').style.maxHeight = 'none';
  metrics.bump('buildsSaved');
  log('save:copy');
  setTimeout(() => { $('copy-build').textContent = 'Copy build link'; }, 1800);
});

let lastLead: Lead | null = null;
$('lead-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const contact = ($('lead-contact') as HTMLInputElement).value.trim();
  if (!contact) return;
  const lead: Lead = {
    name: ($('lead-name') as HTMLInputElement).value.trim(),
    contact,
    note: ($('lead-note') as HTMLTextAreaElement).value.trim(),
    car: cars[selected].def.id,
    carLabel: cars[selected].def.label,
    colors: currentColors(),
    buildUrl: currentBuildUrl(),
    timestamp: new Date().toISOString(),
    delivery: '',
    metrics: metrics.snapshot(),
  };
  lastLead = lead;
  metrics.bump('leadsSubmitted');
  const status = $('lead-status');
  status.hidden = false;
  status.classList.remove('ok');
  status.textContent = dealer.webhook ? 'Saving…' : '';
  const r = await submitLead(lead, dealer);
  status.textContent = r.status;
  status.classList.toggle('ok', r.kind === 'sent');
  const mail = $('lead-mailto') as HTMLAnchorElement;
  if (dealer.dealerEmail && r.kind !== 'sent') {
    mail.href = mailtoHref(dealer.dealerEmail, lead);
    mail.hidden = false;
  } else mail.hidden = true;
  log('lead:' + r.kind);
  if (!$('stats').hidden) drawStats();
});

function applyStep(step: Step) {
  if (!stepsSeen.has(step)) { stepsSeen.add(step); metrics.bump(`step${step}` as 'step1' | 'step2' | 'step3'); }
  highlightSounds(step === 2);
  if (step !== 3) closeSave();
  if (step === 1) {
    setCutawayTo(false);
    if (!renderer.xr.isPresenting) orbit.pitch = 0.22;
    if (luxSelected()) { paintOpen = true; vrPaintOpen = renderer.xr.isPresenting; fillPartList(); }
    guided.setHint(luxSelected() ? 'pick colours in the paint studio, then tap Next' : 'pick a car with the tabs, then tap Next');
  } else if (step === 2) {
    paintOpen = false;
    vrPaintOpen = false;
    setCutawayTo(true);
    if (!renderer.xr.isPresenting) cabinView();
    guided.setHint(renderer.xr.isPresenting
      ? 'step up to the car and look inside · try Start, Rev and Door on the panel'
      : luxSelected() ? 'interior cutaway on · try Start, Rev and Door' : 'cabin view · try Start, Rev and Door');
  } else {
    setCutawayTo(false);
    paintOpen = false;
    vrPaintOpen = false;
    if (!renderer.xr.isPresenting) orbit.pitch = 0.22;
    guided.setHint('');
    if (renderer.xr.isPresenting) { vrSaveOpen = true; metrics.bump('buildsSaved'); drawVrSave(); }
    else openSave();
  }
  log('guide:' + step);
  refresh();
}

let guideUsed = false;   // true once the guest taps a step; before that the sandbox behaves as before
const guided = new Guided({ onStep: (step) => { guideUsed = true; applyStep(step); } });

// dealer stats
function fmtMs(ms: number) {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}
function drawStats() {
  const m = metrics.snapshot();
  const body = $('stats-body');
  const rows: [string, string][] = [
    ['sessions started', String(m.sessions)],
    ['VR sessions', String(m.vrSessions)],
    ['avg time per session', fmtMs(m.sessions ? m.totalSessionMs / m.sessions : 0)],
    ['avg time in headset (VR)', fmtMs(m.vrSessions ? m.totalVrMs / m.vrSessions : 0)],
    ['builds saved (QR shown / link copied)', String(m.buildsSaved)],
    ['leads submitted', String(m.leadsSubmitted)],
    ['leads stored on this device', String(loadLeads().length)],
  ];
  const funnel: [string, string][] = [
    ['step 1 · build yours', String(m.step1)],
    ['step 2 · sit inside', String(m.step2)],
    ['step 3 · save your build', String(m.step3)],
  ];
  body.innerHTML = '';
  const add = (k: string, v: string) => {
    const a = document.createElement('span'); a.className = 'k'; a.textContent = k;
    const b = document.createElement('span'); b.className = 'v'; b.textContent = v;
    body.append(a, b);
  };
  const wide = (t: string) => { const d = document.createElement('div'); d.className = 'wide'; d.textContent = t; body.appendChild(d); };
  wide('totals');
  rows.forEach(([k, v]) => add(k, v));
  wide('completion funnel');
  funnel.forEach(([k, v]) => add(k, v));
  wide('car picks');
  for (const c of CARS) add(c.label, String(m.carPicks[c.id] || 0));
  wide('colour picks');
  const sw = Object.entries(m.swatchPicks).sort((a, b) => b[1] - a[1]);
  if (!sw.length) add('none yet', '0');
  for (const [hex, n] of sw) add(hex, String(n));
  wide('lead delivery');
  add('webhook', dealer.webhook ? 'set' : 'not set');
  add('dealer email', dealer.dealerEmail ? 'set' : 'not set');
}
$('stats-btn').addEventListener('click', () => { drawStats(); $('stats').hidden = false; });
$('stats-close').addEventListener('click', () => { $('stats').hidden = true; });
$('export-metrics').addEventListener('click', () => { metrics.flush(); download('showroom-metrics.json', JSON.stringify(metrics.snapshot(), null, 2), 'application/json'); });
$('export-leads').addEventListener('click', () => download('showroom-leads.csv', leadsCsv(), 'text/csv'));
$('reset-stats').addEventListener('click', () => { metrics.reset(); drawStats(); });

// ---------- boot done + test hooks ----------
refresh();
guided.draw();
if (!stepsSeen.has(1)) { stepsSeen.add(1); metrics.bump('step1'); }
if (params.get('stats') === '1') { drawStats(); $('stats').hidden = false; }
document.body.classList.add('ready');
addEventListener('pagehide', () => metrics.flush());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') metrics.flush(); });
$('status').hidden = true;
boot('ready');

(window as any).__SHOWROOM__ = {
  getState: () => ({
    selected,
    detailsOn,
    xr: renderer.xr.isPresenting,
    rig: rig.position.toArray(),
    rigYaw: rig.rotation.y,
    cars: cars.map((c) => ({ id: c.def.id, label: c.def.label, running: c.audio.running, lastClip: c.audio.lastClip, played: [...c.audio.played], tris: c.tris, privateClips: CLIPS.filter((k) => c.audio.hasPrivate(k)), exhaust: c.audio.exhaust.getWorldPosition(new THREE.Vector3()).toArray(), pos: c.root.position.toArray() })),
    paint: studios.some(Boolean) ? { open: paintOpen, vrOpen: vrPaintOpen, car: cars[selected].def.id, cutaway: studio?.cutaway ?? false, target: target.kind === 'part' ? target.id : target.group, colors: studio?.getConfig() ?? {}, aimed: vrAimed, studios: studios.map((st, i) => st ? { car: CARS[i].id, cutaway: st.cutaway, colors: st.getConfig() } : null) } : null,
    info: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs?.length ?? 0 },
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    fps,
    events: [...events],
    guided: { step: guided.step, collapsed: guided.collapsed, saveOpen: !saveModal.hidden, vrSaveOpen, buildUrl: currentBuildUrl(), qrText: qrCanvas.dataset.text ?? null },
    metrics: metrics.snapshot(),
    restoredBuild,
    dealer: { webhook: Boolean(dealer.webhook), dealerEmail: Boolean(dealer.dealerEmail) },
    leads: loadLeads().length,
    lastLead,
  }),
  play: (clip: ClipName) => playClip(selected, clip),
  select: (i: number) => selectCar(i),
  press: (id: string) => pressButton(id),
  audioState: () => audioCtx.state,
};
}
bootAll().catch((e) => { console.error(e); boot('failed: ' + (e?.message || e)); const st = document.getElementById('status'); if (st) st.textContent = 'Could not load the showroom: ' + (e?.message || e); });
