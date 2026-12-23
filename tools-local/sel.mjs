import { chromium } from '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist'] });
for (const i of [0,1,2]) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.goto('http://localhost:5198/car-showroom/');
  await page.waitForFunction(() => window.__SHOWROOM__, null, { timeout: 60000 });
  await page.evaluate((i) => window.__SHOWROOM__.select(i), i);
  await page.waitForTimeout(6000); console.log(i, JSON.stringify((await page.evaluate(() => window.__SHOWROOM__.getState())).cars[i]));
  await page.screenshot({ path: `/tmp/sel-${i}.png` });
  await page.close();
}
await browser.close();
