import { chromium } from '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.goto('http://localhost:5198/car-showroom/tools-local/bounds.html?m=' + process.argv[2]);
await page.waitForFunction(() => window.__done, null, { timeout: 60000 });
for (const r of await page.evaluate(() => window.__out)) console.log(JSON.stringify(r));
await browser.close();
