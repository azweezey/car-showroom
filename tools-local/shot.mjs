import { chromium } from '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs';
import fs from 'node:fs';
// usage: node shot.mjs base out.png "m=...&v=q" [...more queries -> tiled]
const [base, out, ...queries] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
page.on('console', m => { if (m.type()==='error') console.log('ERR', m.text()); });
page.on('pageerror', e => console.log('PAGEERR', e.message));
for (const q of queries) {
  await page.goto(base + '/tools-local/shot.html?' + q);
  await page.waitForFunction(() => window.__done, null, { timeout: 60000 });
  const info = await page.evaluate(() => window.__info);
  console.log(q, JSON.stringify(info));
  const name = queries.length > 1 ? out.replace('.png', '-' + queries.indexOf(q) + '.png') : out;
  await page.screenshot({ path: name });
}
await browser.close();
