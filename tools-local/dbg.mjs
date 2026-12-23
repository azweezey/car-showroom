import { chromium } from '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
page.on('console', m => console.log(m.type(), m.text()));
page.on('pageerror', e => console.log('PAGEERR', e.message));
await page.goto('http://localhost:5198/car-showroom/');
await page.waitForFunction(() => window.__SHOWROOM__, null, { timeout: 60000 });
await page.evaluate(() => window.__SHOWROOM__.select(2));
for (let k = 0; k < 6; k++) { await page.waitForTimeout(1000); const s = await page.evaluate(() => window.__SHOWROOM__.getState()); console.log(k, s.selected, s.drawCalls, s.triangles, s.fps); await page.screenshot({ path: `/tmp/dbg-${k}.png` }); }
await browser.close();
