import { chromium } from '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs';
const [url, out, w, h] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w || 1280, height: +h || 800 } });
page.on('console', m => { if (['error','warning'].includes(m.type())) console.log(m.type().toUpperCase(), m.text()); });
page.on('pageerror', e => console.log('PAGEERR', e.message));
page.on('response', r => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url()); });
await page.goto(url, { waitUntil: 'load' });
try { await page.waitForFunction(() => window.__SHOWROOM__, null, { timeout: 60000 }); } catch { console.log('not ready', await page.evaluate(() => document.getElementById('status')?.textContent)); }
await page.waitForTimeout(1500);
console.log(JSON.stringify(await page.evaluate(() => window.__SHOWROOM__?.getState())));
await page.screenshot({ path: out });
await browser.close();
