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
