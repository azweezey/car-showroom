// Headless checks for the showroom: loads, no console errors, interactions, private-clip path,
// Quest polyfills (old APIs removed), and the WebXR session request. Usage: node scripts/verify.mjs <url> [--shots]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] || 'http://localhost:4330/car-showroom/';
const shots = process.argv.includes('--shots');
const proofDir = path.resolve('proof');
fs.mkdirSync(proofDir, { recursive: true });
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); ok ? passed++ : failed++; };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

function watch(page, errors) {
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // a missing private clip is a 404 by design; the app falls back to the synthesized sound
    if (/404/.test(m.text()) && /private-audio/.test(m.location()?.url || '')) return;
    errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('private-audio')) errors.push(`HTTP ${r.status()} ${r.url()}`); });
}
const state = (page) => page.evaluate(() => window.__SHOWROOM__.getState());
const CLIPS = ['start', 'idle', 'rev', 'shutoff', 'door', 'trunk'];

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  const page = await ctx.newPage();
  watch(page, errors);
  await page.goto(url, { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  let s = await state(page);
  check('page boots and three cars load', s.cars.length === 3 && s.cars.every((c) => c.tris > 0), s.cars.map((c) => `${c.label} ${c.tris} tris`).join(', '));
  check('in-app labels are unbranded', s.cars.every((c) => !/porsche|bentley|ferrari/i.test(c.label)));
  const outside = await page.evaluate(() => { const c = document.getElementById('credits-text'); const t = c.textContent; return document.body.textContent.replace(t, '') + ' ' + [...document.querySelectorAll('canvas')].length; });
  check('no brand names on the page outside the Credits attribution', !/porsche|bentley|ferrari|mulliner|batur/i.test(outside));
  const credits = await page.evaluate(() => document.getElementById('credits-text').textContent);
  check('Credits carry the luxury sedan CC BY attribution', /sherif shawky/.test(credits) && /CC-BY-4.0/.test(credits) && /Bentley Flying Spur Photorealistic 3D Car Model/.test(credits));
  check('Credits carry the classic sports car attribution', /Lionsharp Studios/.test(credits) && /CC BY 4.0/.test(credits));
  check('draw calls under 150 with all three cars', s.drawCalls < 150, `drawCalls=${s.drawCalls}, triangles=${s.triangles}`);
  if (shots) await page.screenshot({ path: path.join(proofDir, 'desktop.png') });

  for (const clip of CLIPS) { await page.click(`#sounds button[data-clip="${clip}"]`); await page.waitForTimeout(150); }
  s = await state(page);
  check('all six sound buttons play on the selected car', CLIPS.every((c) => s.cars[1].played.includes(c)), s.cars[1].played.join(','));
  check('audio context running after a tap', (await page.evaluate(() => window.__SHOWROOM__.audioState())) === 'running');
  await page.click('#sounds button[data-clip="start"]'); await page.waitForTimeout(200);
  s = await state(page);
  check('Start leaves the engine running with a visible state cue', s.cars[1].running && /running/i.test(await page.textContent('#engine-state')));
  await page.click('#sounds button[data-clip="shutoff"]'); await page.waitForTimeout(200);
  check('Shut off stops the engine', !(await state(page)).cars[1].running);

  await page.click('#car-tabs button[data-i="0"]'); await page.waitForTimeout(300);
  check('car tabs switch the selected car', (await state(page)).selected === 0);
  await page.click('#car-tabs button[data-i="2"]'); await page.waitForTimeout(300);
  check('third car selectable', (await state(page)).selected === 2);
  await page.click('#car-tabs button[data-i="1"]');

  await page.click('#details-btn'); await page.waitForTimeout(300);
  check('details toggle turns on', (await state(page)).detailsOn);
  if (shots) await page.screenshot({ path: path.join(proofDir, 'details.png') });
  await page.click('#details-btn');

  await page.click('#ask-btn');
  await page.fill('#ask-text', 'Is this car still available?');
  await page.click('#ask-form button[type="submit"]');
  await page.waitForTimeout(200);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('showroom-asks') || '[]').length);
  check('Ask about this car saves the question on the device', saved === 1 && (await page.isVisible('#ask-done')));
  await page.click('#ask-close');

  await page.click('#credits-btn');
  check('Credits screen opens', await page.isVisible('#credits'));
  if (shots) await page.screenshot({ path: path.join(proofDir, 'credits.png') });
  await page.click('#credits-close');

  await page.mouse.move(640, 420); await page.mouse.down(); await page.mouse.move(840, 420, { steps: 10 }); await page.mouse.up();
  await page.waitForTimeout(300);
  check('no console or page errors on desktop', errors.length === 0, errors.join(' | '));
  await ctx.close();

  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const merrors = [];
  const mp = await mctx.newPage();
  watch(mp, merrors);
  await mp.goto(url, { waitUntil: 'load' });
  await mp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  await mp.waitForTimeout(1500);
  const fits = await mp.evaluate(() => [...document.querySelectorAll('#sounds button, .tabs button, .actions button, .top button')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }));
  check('phone layout: all buttons fit the screen width', fits);
  if (shots) await mp.screenshot({ path: path.join(proofDir, 'phone.png') });
  check('no console errors on phone viewport', merrors.length === 0, merrors.join(' | '));
  await mctx.close();

  // "use my own recordings": pick files from the device, kept in IndexedDB, never uploaded
  const octx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const oerrors = [];
  const uploads = [];
  octx.on('request', (r) => { if (!['GET', 'HEAD'].includes(r.method())) uploads.push(r.method() + ' ' + r.url()); });
  const op = await octx.newPage(); watch(op, oerrors);
  const boot = async () => { await op.goto(url, { waitUntil: 'load' }); await op.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 }); await op.waitForTimeout(800); };
  await boot();
  const wav = (name, seconds) => {
    const rate = 22050, n = Math.floor(rate * seconds), b = Buffer.alloc(44 + n * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
    b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
    b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 20) * 8000), 44 + i * 2);
    return { name, mimeType: 'audio/wav', buffer: b };
  };
  s = await state(op);
  check('own recordings: default is the built-in synthesized sounds', s.cars.every((c) => c.privateClips.length === 0));
  check('own recordings: control is on the page', await op.isVisible('#own-btn'));
  await op.click('#car-tabs button[data-i="0"]');
  await op.click('#own-btn');
  check('own recordings: panel opens for the selected car', await op.isVisible('#own') && /classic sports car/.test(await op.textContent('#own-car')));
  await op.setInputFiles('#own-multi', [wav('testcar-start.wav', 0.4), wav('testcar-idle.wav', 0.5), wav('testcar-rev.wav', 0.3)]);
  await op.waitForTimeout(800);
  for (const clip of ['shutoff', 'door', 'trunk']) {
    await op.setInputFiles('#own-rows input[data-clip="' + clip + '"]', wav('my-' + clip + '.wav', 0.3));
    await op.waitForTimeout(400);
  }
  s = await state(op);
  check('own recordings: all six clips load for the selected car', CLIPS.every((c) => s.cars[0].privateClips.includes(c)) && s.cars[1].privateClips.length === 0 && s.cars[2].privateClips.length === 0, s.cars.map((c) => c.id + ':[' + c.privateClips.join(',') + ']').join(' '));
  if (shots) await op.screenshot({ path: path.join(proofDir, 'own-recordings.png') });
  await op.click('#own-close');
  for (const clip of CLIPS) { await op.evaluate((c) => window.__SHOWROOM__.play(c), clip); await op.waitForTimeout(150); }
  s = await state(op);
  check('own recordings: the six sound buttons play the picked recordings', CLIPS.every((c) => s.events.includes('sound:classic:' + c + ':private')), s.events.filter((e) => e.startsWith('sound:')).join(','));
  await boot();
  s = await state(op);
  check('own recordings: still there after a reload (saved on this device)', CLIPS.every((c) => s.cars[0].privateClips.includes(c)), s.cars[0].privateClips.join(','));
  await op.click('#car-tabs button[data-i="0"]');
  await op.click('#own-btn');
  await op.click('#own-rows button[data-remove="door"]'); await op.waitForTimeout(300);
  s = await state(op);
  check('own recordings: remove puts one clip back to the built-in sound', !s.cars[0].privateClips.includes('door') && s.cars[0].privateClips.length === 5);
  await op.click('#own-clear'); await op.waitForTimeout(300);
  await boot();
  s = await state(op);
  check('own recordings: clear removes them, also after a reload', s.cars.every((c) => c.privateClips.length === 0));
  check('own recordings: nothing was uploaded (no non-GET requests)', uploads.length === 0, uploads.join(' | '));
  check('own recordings: no console or page errors', oerrors.length === 0, oerrors.join(' | '));
  await octx.close();

  // Ask form wording
  const actx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const ap = await actx.newPage();
  await ap.goto(url, { waitUntil: 'load' });
  await ap.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  const askText = await ap.evaluate(() => document.getElementById('ask-form').textContent);
  check('Ask form says the question is saved only on this device', /saved only on this device/i.test(askText) && !/sales team/i.test(askText) && !/\bsend\b/i.test(askText), askText.replace(/\s+/g, ' ').trim());
  await actx.close();


  // Paint studio + interior cutaway (luxury sedan)
  const tctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const terrors = [];
  const tp = await tctx.newPage(); watch(tp, terrors);
  const reqs = [];
  tp.on('request', (r) => reqs.push(r.url()));
  await tp.goto(url, { waitUntil: 'load' });
  await tp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  await tp.waitForTimeout(1200);
  const P = async () => (await state(tp)).paint;
  check('paint: studio loaded for the luxury sedan', Boolean(await P()));
  check('paint: parts manifest shipped', reqs.some((u) => u.endsWith('/models/luxury-sedan-parts.json')));
  const manifest = await tp.evaluate(async () => (await fetch(new URL('models/luxury-sedan-parts.json', location.href))).text());
  check('paint: shipped parts manifest has no brand names', !/bentley|flying|spur|porsche|ferrari/i.test(manifest));
  const glbText = await tp.evaluate(async () => { const b = new Uint8Array(await (await fetch(new URL('models/luxury-sedan.glb', location.href))).arrayBuffer()); const len = new DataView(b.buffer).getUint32(12, true); return new TextDecoder().decode(b.slice(20, 20 + len)); });
  check('paint: shipped luxury sedan GLB has no brand names or badge parts', !/bentley|flying|spur/i.test(glbText) && !/badge|license_plate|marking/i.test(glbText));
  await tp.click('#paint-btn'); await tp.waitForTimeout(200);
  check('paint: panel opens for the luxury sedan', await tp.isVisible('#paint'));
  await tp.click('#paint-swatches button[data-hex="#183d31"]'); await tp.waitForTimeout(200);
  let ps = await P();
  const ext = Object.keys(ps.colors).filter((k) => k.startsWith('ext_'));
  check('paint: "all exterior paint" + swatch recolours every exterior paint zone', ext.length >= 25 && ext.every((k) => ps.colors[k] === '#183d31'), `${ext.length} zones`);
  await tp.click('#paint-groups button[data-group="rims"]');
  await tp.click('#paint-swatches button[data-hex="#c8ced4"]');
  await tp.click('#paint-groups button[data-group="calipers"]');
  await tp.click('#paint-swatches button[data-hex="#11161c"]');
  ps = await P();
  check('paint: rims and calipers groups recolour', Object.keys(ps.colors).filter((k) => /_rim_/.test(k)).length === 8 && Object.keys(ps.colors).filter((k) => k.startsWith('wheel_brake_caliper_')).length === 4);
  await tp.selectOption('#paint-category', 'int');
  await tp.selectOption('#paint-part', 'int_dashboard_upper');
  await tp.$eval('#paint-custom', (el) => { el.value = '#a3693f'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  ps = await P();
  check('paint: individual part from the list + custom colour', ps.target === 'int_dashboard_upper' && ps.colors.int_dashboard_upper === '#a3693f');
  await tp.click('#paint-reset-part'); ps = await P();
  check('paint: reset part restores only that part', !ps.colors.int_dashboard_upper && Object.keys(ps.colors).length > 0);
  // tap a paintable surface on the car to select it
  await tp.mouse.click(470, 470); await tp.waitForTimeout(200);
  ps = await P();
  check('paint: tapping a paintable part on the car selects it', ps.target === 'ext_bumper_front', ps.target);
  await tp.click('#cutaway-btn'); await tp.waitForTimeout(300);
  check('paint: interior cutaway turns on', (await P()).cutaway === true);
  await tp.click('#paint-groups button[data-group="seats"]');
  await tp.click('#paint-swatches button[data-hex="#842b3b"]');
  ps = await P();
  check('paint: "all seats" recolours the seats', Object.keys(ps.colors).filter((k) => k.startsWith('int_seat_')).length === 10);
  if (shots) {
    await tp.waitForTimeout(500);
    await tp.screenshot({ path: path.join(proofDir, 'paint-interior.png') });
  }
  // fresh load, front three-quarter view, exterior paint only
  await tp.goto(url, { waitUntil: 'load' });
  await tp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  await tp.waitForTimeout(1200);
  await tp.click('#paint-btn');
  await tp.click('#paint-groups button[data-group="exterior"]');
  await tp.click('#paint-swatches button[data-hex="#183d31"]');
  if (shots) { await tp.waitForTimeout(800); await tp.screenshot({ path: path.join(proofDir, 'paint-exterior.png') }); }
  await tp.click('#car-tabs button[data-i="2"]'); await tp.waitForTimeout(300);
  ps = await P();
  check('paint: switching cars turns the cutaway off and closes the paint panel', ps.cutaway === false && ps.open === false && (await tp.isDisabled('#paint-btn')) && (await tp.isHidden('#paint')));
  await tp.click('#car-tabs button[data-i="1"]'); await tp.waitForTimeout(300);
  await tp.click('#paint-btn');
  check('paint: colours stay while switching cars and back', Object.keys((await P()).colors).length > 0);
  await tp.click('#paint-reset-all'); ps = await P();
  check('paint: reset all restores every original colour', Object.keys(ps.colors).length === 0);
  check('paint: no console or page errors', terrors.length === 0, terrors.join(' | '));
  await tctx.close();

  const phctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const pherrors = [];
  const php = await phctx.newPage(); watch(php, pherrors);
  await php.goto(url, { waitUntil: 'load' });
  await php.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  await php.waitForTimeout(1200);
  await php.tap('#paint-btn'); await php.waitForTimeout(300);
  const pb = await php.evaluate(() => { const el = document.getElementById('paint'); const r = el.getBoundingClientRect(); return { fits: r.left >= 0 && r.right <= innerWidth + 1, allVisible: el.scrollHeight <= el.clientHeight + 1, open: !el.hidden }; });
  check('paint: phone panel opens, fits the width, all controls visible without scrolling', pb.open && pb.fits && pb.allVisible, JSON.stringify(pb));
  if (shots) await php.screenshot({ path: path.join(proofDir, 'paint-phone.png') });
  check('paint: no console errors on phone viewport', pherrors.length === 0, pherrors.join(' | '));
  await phctx.close();

  // Paint studio + interior cutaway (classic sports car)
  const cctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const cerrors = [];
  const cp = await cctx.newPage(); watch(cp, cerrors);
  const creqs = [];
  cp.on('request', (r) => creqs.push(r.url()));
  await cp.goto(url, { waitUntil: 'load' });
  await cp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  await cp.waitForTimeout(1200);
  const CP = async () => (await state(cp)).paint;
  check('classic paint: parts manifest shipped', creqs.some((u) => u.endsWith('/models/classic-sports-parts.json')));
  const cmanifest = await cp.evaluate(async () => (await fetch(new URL('models/classic-sports-parts.json', location.href))).text());
  check('classic paint: shipped parts manifest has no brand names', !/porsche|911|turbo|carrera|bentley|ferrari|930/i.test(cmanifest));
  const cglb = await cp.evaluate(async () => { const b = new Uint8Array(await (await fetch(new URL('models/classic-sports.glb', location.href))).arrayBuffer()); const len = new DataView(b.buffer).getUint32(12, true); return new TextDecoder().decode(b.slice(20, 20 + len)); });
  const cglbWords = cglb.replace(/"byteOffset":\d+/g, '').replace(/"byteLength":\d+/g, '');
  check('classic paint: shipped classic GLB metadata has no brand names', !/porsche|911|turbo|carrera|bentley|ferrari|930/i.test(cglbWords) && /batch_/.test(cglb));
  await cp.click('#car-tabs button[data-i="0"]'); await cp.waitForTimeout(400);
  check('classic paint: paint button enabled for the classic sports car', !(await cp.isDisabled('#paint-btn')));
  await cp.click('#paint-btn'); await cp.waitForTimeout(200);
  check('classic paint: panel opens with the classic title', (await cp.isVisible('#paint')) && (await cp.textContent('#paint .paint-head b')).trim() === 'paint · classic sports car');
  const cgroups = await cp.$$eval('#paint-groups button', (bs) => bs.map((b) => b.dataset.group));
  check('classic paint: groups are exterior, seats, rims, trim (no separate calipers on this model)', JSON.stringify(cgroups) === JSON.stringify(['exterior', 'seats', 'rims', 'trim']), cgroups.join(','));
  await cp.click('#paint-groups button[data-group="exterior"]');
  await cp.click('#paint-swatches button[data-hex="#842b3b"]'); await cp.waitForTimeout(200);
  let cs = await CP();
  const cext = Object.keys(cs.colors).filter((k) => k.startsWith('ext_'));
  check('classic paint: "all exterior paint" + swatch recolours every exterior paint zone', cext.length >= 10 && cext.every((k) => cs.colors[k] === '#842b3b'), `${cext.length} zones`);
  await cp.click('#paint-groups button[data-group="rims"]');
  await cp.click('#paint-swatches button[data-hex="#c8ced4"]');
  await cp.click('#paint-groups button[data-group="trim"]');
  await cp.click('#paint-swatches button[data-hex="#e8e2d5"]');
  cs = await CP();
  check('classic paint: rims and trim groups recolour', Object.keys(cs.colors).filter((k) => k.endsWith('_rim')).length === 4 && Object.keys(cs.colors).filter((k) => /^trim_(bumper|side)/.test(k)).length === 4);
  await cp.selectOption('#paint-category', 'ext');
  await cp.selectOption('#paint-part', 'ext_hood');
  await cp.$eval('#paint-custom', (el) => { el.value = '#183d31'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  cs = await CP();
  check('classic paint: individual part from the list + custom colour', cs.target === 'ext_hood' && cs.colors.ext_hood === '#183d31');
  await cp.click('#paint-reset-part'); cs = await CP();
  check('classic paint: reset part restores only that part', !cs.colors.ext_hood && cs.colors.ext_body === '#842b3b' && Object.keys(cs.colors).length > 0);
  // tap a paintable surface on the car to select it
  await cp.mouse.click(470, 470); await cp.waitForTimeout(200);
  cs = await CP();
  check('classic paint: tapping a paintable part on the car selects it', cs.target.startsWith('ext_') || cs.target.startsWith('trim_') || cs.target.startsWith('wheel_'), cs.target);
  if (shots) { await cp.waitForTimeout(500); await cp.screenshot({ path: path.join(proofDir, 'classic-paint-exterior.png') }); }
  await cp.click('#cutaway-btn'); await cp.waitForTimeout(300);
  check('classic paint: interior cutaway turns on', (await CP()).cutaway === true);
  await cp.click('#paint-groups button[data-group="seats"]');
  await cp.click('#paint-swatches button[data-hex="#a3693f"]');
  cs = await CP();
  check('classic paint: "all seats" recolours the seat backs', Object.keys(cs.colors).filter((k) => k.startsWith('int_seat_')).length === 2);
  if (shots) { await cp.waitForTimeout(500); await cp.screenshot({ path: path.join(proofDir, 'classic-paint-interior.png') }); }
  // switch to the luxury sedan: classic cutaway off, panel closed, luxury keeps its own colours
  await cp.click('#car-tabs button[data-i="1"]'); await cp.waitForTimeout(300);
  cs = await CP();
  const classicStudio = cs.studios.find((x) => x && x.car === 'classic');
  check('classic paint: switching cars turns the classic cutaway off and closes the panel', classicStudio.cutaway === false && cs.open === false && (await cp.isHidden('#paint')));
  await cp.click('#paint-btn'); await cp.waitForTimeout(200);
  const lgroups = await cp.$$eval('#paint-groups button', (bs) => bs.map((b) => b.dataset.group));
  check('classic paint: luxury sedan panel shows its own title and calipers group', (await cp.textContent('#paint .paint-head b')).trim() === 'paint · luxury sedan' && lgroups.includes('calipers'));
  await cp.click('#car-tabs button[data-i="0"]'); await cp.waitForTimeout(300);
  await cp.click('#paint-btn');
  cs = await CP();
  check('classic paint: colours stay while switching cars and back', Object.keys(cs.colors).length > 0 && cs.car === 'classic');
  await cp.click('#paint-reset-all'); cs = await CP();
  check('classic paint: reset all restores every original colour', Object.keys(cs.colors).length === 0);
  await cp.click('#car-tabs button[data-i="2"]'); await cp.waitForTimeout(300);
  check('classic paint: paint stays off for the plain sedan', await cp.isDisabled('#paint-btn'));
  const cst = await state(cp);
  check('classic paint: draw calls stay under 150', cst.drawCalls < 150, `drawCalls=${cst.drawCalls}, triangles=${cst.triangles}`);
  check('classic paint: no console or page errors', cerrors.length === 0, cerrors.join(' | '));
  await cctx.close();


  // ---------- guided 3-step flow, build link, lead capture, dealer stats ----------
  const gctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const gerrors = [];
  const gp = await gctx.newPage(); watch(gp, gerrors);
  const gboot = async (u) => { await gp.goto(u, { waitUntil: 'load' }); await gp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 }); await gp.waitForTimeout(1000); };
  await gboot(url);
  let gs = await state(gp);
  check('guided: 3-step bar is visible and starts on step 1', (await gp.isVisible('#guide')) && gs.guided.step === 1 && (await gp.$$('#guide [data-step]')).length === 3);
  check('guided: metrics exposed, session counted', gs.metrics && gs.metrics.sessions >= 1 && gs.metrics.step1 >= 1, JSON.stringify(gs.metrics));
  await gp.click('#guide [data-step="1"]'); await gp.waitForTimeout(300);
  gs = await state(gp);
  check('guided: step 1 opens the paint studio', gs.guided.step === 1 && gs.paint.open === true && (await gp.isVisible('#paint')));
  await gp.click('#paint-swatches button[data-hex="#842b3b"]');
  await gp.click('#paint-groups button[data-group="seats"]');
  await gp.click('#paint-swatches button[data-hex="#e8e2d5"]');
  await gp.waitForTimeout(200);
  const built = (await state(gp)).paint.colors;
  await gp.click('#guide-next'); await gp.waitForTimeout(600);
  gs = await state(gp);
  check('guided: Next -> step 2 turns the interior cutaway on', gs.guided.step === 2 && gs.paint.cutaway === true && gs.paint.open === false);
  const hl = await gp.$$eval('#sounds button.hl', (bs) => bs.map((b) => b.dataset.clip));
  check('guided: step 2 highlights Start, Rev and Door', JSON.stringify(hl) === JSON.stringify(['start', 'rev', 'door']), hl.join(','));
  await gp.click('#guide-next'); await gp.waitForTimeout(600);
  gs = await state(gp);
  const qr = await gp.evaluate(() => { const c = document.getElementById('save-qr'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 80) dark++; return { w: c.width, dark, text: c.dataset.text }; });
  check('guided: Next -> step 3 opens Save your build with a drawn QR code', gs.guided.step === 3 && (await gp.isVisible('#save')) && qr.w > 50 && qr.dark > 200, JSON.stringify(qr));
  const buildUrl = gs.guided.buildUrl;
  const bu = new URL(buildUrl);
  check('guided: build link carries the car and the custom colours', bu.searchParams.get('car') === 'luxury' && /ext_[a-z_]+:842b3b/.test(bu.searchParams.get('p') || '') && qr.text === buildUrl, buildUrl);
  const summary = await gp.textContent('#save-summary');
  check('guided: summary shows the car and custom finish', /luxury sedan/.test(summary) && /custom finish/.test(summary) && /#842b3b/.test(summary), summary.replace(/\s+/g, ' ').trim());
  check('guided: lead form is in the Save modal', (await gp.isVisible('#lead-form')) && /Send my build \/ Ask about this car/.test(await gp.textContent('#lead-form')));
  if (shots) await gp.screenshot({ path: path.join(proofDir, 'save-build-qr.png') });

  // lead with no dealer settings: saved locally, honest status
  await gp.fill('#lead-name', 'Test Guest');
  await gp.fill('#lead-contact', 'guest@example.com');
  await gp.fill('#lead-note', 'call me');
  await gp.click('#lead-form button[type="submit"]'); await gp.waitForTimeout(400);
  const leadStatus = (await gp.textContent('#lead-status')).trim();
  const storedLeads = await gp.evaluate(() => JSON.parse(localStorage.getItem('showroom-leads') || '[]'));
  gs = await state(gp);
  check('lead: saved on this device', storedLeads.length === 1 && storedLeads[0].contact === 'guest@example.com' && storedLeads[0].car === 'luxury' && storedLeads[0].buildUrl === buildUrl);
  check('lead: honest status when no webhook or dealer email is set', leadStatus === 'Saved on this device (add ?webhook= or ?dealer_email= to send live)', leadStatus);
  check('lead: leadsSubmitted incremented', gs.metrics.leadsSubmitted === 1, String(gs.metrics.leadsSubmitted));

  // stats drawer
  await gp.click('#save-close');
  await gp.click('#stats-btn'); await gp.waitForTimeout(200);
  const statsText = (await gp.textContent('#stats-body')).replace(/\s+/g, ' ');
  gs = await state(gp);
  check('stats: drawer opens with non-zero sessions, steps and leads', (await gp.isVisible('#stats')) && gs.metrics.sessions >= 1 && gs.metrics.step2 >= 1 && gs.metrics.step3 >= 1 && gs.metrics.buildsSaved >= 1 && gs.metrics.leadsSubmitted >= 1 && /leads submitted\s*1/.test(statsText), statsText.slice(0, 200));
  check('stats: counts colour picks', (gs.metrics.swatchPicks['#842b3b'] || 0) >= 1 && (gs.metrics.carPicks.luxury || 0) >= 1);
  check('stats: export buttons present', (await gp.isVisible('#export-metrics')) && (await gp.isVisible('#export-leads')) && (await gp.isVisible('#reset-stats')));
  const csv = await gp.evaluate(async () => { const dl = new Promise((res) => { const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { HTMLAnchorElement.prototype.click = orig; fetch(this.href).then((r) => r.text()).then(res); }; }); document.getElementById('export-leads').click(); return dl; });
  check('stats: Export leads (CSV) contains the lead', /guest@example.com/.test(csv) && /^timestamp,name,contact/.test(csv), csv.slice(0, 120));
  await gp.click('#stats-close');

  // collapse + jump
  await gp.click('#guide-toggle');
  check('guided: bar collapses to a guide button', await gp.isHidden('#guide-next'));
  await gp.click('#guide-toggle');
  await gp.click('#guide [data-step="1"]'); await gp.waitForTimeout(300);
  check('guided: jumping straight back to step 1 reopens the paint studio', (await state(gp)).guided.step === 1 && (await gp.isVisible('#paint')));

  // build URL round trip
  await gboot(buildUrl);
  gs = await state(gp);
  const same = JSON.stringify(Object.entries(gs.paint.studios[1].colors).sort()) === JSON.stringify(Object.entries(built).sort());
  check('build link: reloading it selects the same car and restores the exact custom colours', gs.cars[gs.selected].id === 'luxury' && Object.keys(built).length > 0 && same, `${Object.keys(built).length} parts, restored ${gs.restoredBuild && gs.restoredBuild.applied}`);
  await gboot(url + '?car=classic&stats=1');
  gs = await state(gp);
  check('build link: ?car=classic selects the classic sports car', gs.cars[gs.selected].id === 'classic');
  check('stats: ?stats=1 opens the dealer stats', await gp.isVisible('#stats'));
  await gp.click('#stats-close');
  await gp.click('#guide [data-step="2"]'); await gp.waitForTimeout(400);
  check('guided: step 2 on the classic sports car turns its cutaway on', (await state(gp)).paint.studios[0].cutaway === true);
  check('guided: draw calls stay under 150', (await state(gp)).drawCalls < 150, `drawCalls=${(await state(gp)).drawCalls}`);
  if (shots) { await gboot(url); await gp.click('#guide [data-step="1"]'); await gp.waitForTimeout(800); await gp.screenshot({ path: path.join(proofDir, 'guided-flow.png') }); }
  check('guided: no console or page errors', gerrors.length === 0, gerrors.join(' | '));
  await gctx.close();

  // lead delivery: webhook (mocked) and dealer email
  const lctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const lerrors = [];
  const lp = await lctx.newPage();
  // the mocked webhook deliberately answers 500 once, to prove a failed send is never reported as sent
  lp.on('console', (m) => { if (m.type() === 'error' && !/hooks\.example\.test/.test(m.location()?.url || '')) lerrors.push(m.text()); });
  lp.on('pageerror', (e) => lerrors.push('pageerror: ' + e.message));
  lp.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('hooks.example.test')) lerrors.push(`HTTP ${r.status()} ${r.url()}`); });
  const posts = [];
  let hookStatus = 200;
  await lctx.route('https://hooks.example.test/**', async (route) => { posts.push({ method: route.request().method(), body: route.request().postData(), type: route.request().headers()['content-type'] }); await route.fulfill({ status: hookStatus, headers: { 'access-control-allow-origin': '*' }, body: '{}' }); });
  const lboot = async (u) => { await lp.goto(u, { waitUntil: 'load' }); await lp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 }); await lp.waitForTimeout(800); };
  const sendLead = async (contact) => { if (await lp.isHidden('#save')) await lp.click('#guide [data-step="3"]'); await lp.fill('#lead-contact', contact); await lp.click('#lead-form button[type="submit"]'); await lp.waitForTimeout(700); return (await lp.textContent('#lead-status')).trim(); };
  await lboot(url + '?webhook=' + encodeURIComponent('https://hooks.example.test/lead'));
  let st1 = await sendLead('555-0100');
  const posted = posts[0] && posts[0].body ? JSON.parse(posts[0].body) : {};
  check('lead: ?webhook= POSTs JSON with name, contact, note, car, colours, build link, time and metrics', posts.length === 1 && posts[0].method === 'POST' && /json/.test(posts[0].type || '') && ['name', 'contact', 'note', 'car', 'colors', 'buildUrl', 'timestamp', 'metrics'].every((k) => k in posted) && posted.contact === '555-0100', JSON.stringify(posted).slice(0, 200));
  check('lead: "Sent to dealer" after an HTTP 2xx webhook response', st1 === 'Sent to dealer', st1);
  check('lead: scanned build link keeps the webhook setting', /webhook=/.test((await state(lp)).guided.buildUrl));
  hookStatus = 500;
  const st2 = await sendLead('555-0101');
  check('lead: a failed webhook never claims it was sent', !/Sent to dealer/.test(st2) && /Saved on this device/.test(st2), st2);
  await lboot(url + '?dealer_email=sales%40example.test');
  const st3 = await sendLead('555-0102');
  const mail = await lp.getAttribute('#lead-mailto', 'href');
  check('lead: ?dealer_email= says "Ready to email dealer" and offers a prefilled mailto', st3 === 'Ready to email dealer' && (await lp.isVisible('#lead-mailto')) && /^mailto:sales@example\.test\?/.test(mail || '') && /Build/.test(decodeURIComponent(mail || '')), `${st3} ${mail}`);
  const allLeads = await lp.evaluate(() => JSON.parse(localStorage.getItem('showroom-leads') || '[]'));
  check('lead: every submission is kept on this device', allLeads.length === 3, String(allLeads.length));
  check('lead: no console or page errors', lerrors.length === 0, lerrors.join(' | '));
  await lctx.close();

  // phone: guide bar fits
  const fctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const fp = await fctx.newPage();
  await fp.goto(url, { waitUntil: 'load' });
  await fp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  await fp.waitForTimeout(1000);
  const pf = await fp.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, off: [...document.querySelectorAll('#guide button, .actions button, #sounds button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5); }).length }));
  check('phone: guided bar fits 390px with no horizontal overflow', pf.sw <= pf.iw && pf.off === 0, JSON.stringify(pf));
  await fp.tap('#guide [data-step="3"]'); await fp.waitForTimeout(500);
  const sm = await fp.evaluate(() => { const r = document.querySelector('#save .sheet').getBoundingClientRect(); return { l: r.left, r: r.right, iw: innerWidth, sw: document.documentElement.scrollWidth }; });
  check('phone: Save your build modal fits the screen', sm.l >= 0 && sm.r <= sm.iw + 0.5 && sm.sw <= sm.iw, JSON.stringify(sm));
  await fctx.close();

  const pctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const perrors = [];
  const pp = await pctx.newPage(); watch(pp, perrors);
  await pp.goto(url + '?private=1', { waitUntil: 'load' });
  await pp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  await pp.waitForTimeout(2500);
  s = await state(pp);
  console.log('INFO  private clips found:', s.cars.map((c) => `${c.id}:[${c.privateClips.join(',')}]`).join(' '));
  await pp.evaluate(() => { window.__SHOWROOM__.select(0); window.__SHOWROOM__.play('idle'); });
  await pp.waitForTimeout(300);
  check('private mode plays (local clips if present, otherwise synth)', (await state(pp)).cars[0].running && perrors.length === 0, perrors.join(' | '));
  await pctx.close();

  const qctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await qctx.addInitScript(() => {
    delete CanvasRenderingContext2D.prototype.roundRect;
    if (window.Path2D) delete Path2D.prototype.roundRect;
    delete Array.prototype.at; delete String.prototype.at; delete Array.prototype.findLast;
    delete Object.hasOwn; delete String.prototype.replaceAll; delete window.structuredClone;
  });
  const qerrors = [];
  const qp = await qctx.newPage(); watch(qp, qerrors);
  await qp.goto(url, { waitUntil: 'load' });
  let booted = true;
  try { await qp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 }); } catch { booted = false; }
  await qp.waitForTimeout(1200);
  check('boots with old-Quest APIs removed (polyfills work)', booted && qerrors.length === 0, qerrors.join(' | '));
  await qctx.close();

  const xctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await xctx.addInitScript(() => {
    window.__XR_REQUESTS__ = [];
    Object.defineProperty(navigator, 'xr', { configurable: true, value: {
      isSessionSupported: async (mode) => mode === 'immersive-vr',
      requestSession: async (mode, init) => { window.__XR_REQUESTS__.push({ mode, init }); throw new Error('mock-xr-captured'); },
    } });
  });
  const xp = await xctx.newPage();
  await xp.goto(url, { waitUntil: 'load' });
  await xp.waitForFunction(() => Boolean(window.__SHOWROOM__), null, { timeout: 90000 });
  await xp.waitForTimeout(500);
  check('Enter VR button enabled when immersive-vr is supported', await xp.isEnabled('#vr-btn'));
  await xp.click('#vr-btn');
  await xp.waitForTimeout(300);
  const req = (await xp.evaluate(() => window.__XR_REQUESTS__))[0];
  check('Enter VR requests immersive-vr with local-floor and hand-tracking', Boolean(req && req.mode === 'immersive-vr' && req.init?.optionalFeatures?.includes('local-floor') && req.init?.optionalFeatures?.includes('hand-tracking')), JSON.stringify(req));
  await xctx.close();
} finally {
  await browser.close();
}
console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
