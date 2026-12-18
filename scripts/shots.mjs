#!/usr/bin/env node
// Screenshots + numbers for the visitor app at desktop (1366x768) and mobile (390x844), using the system
// Chrome with software WebGL (SwiftShader). Serves a built folder with `vite preview`.
//
//   npm run build:demo && npm run shots                     -> shots/<label>/*.png + shots/<label>/perf.json
//   node scripts/shots.mjs --dir dist-demo --label realistic --query ""
//   node scripts/shots.mjs --label standard --query "look=standard"
//
// Desktop numbers here come from a software renderer on a server CPU: use them to compare builds, never
// as phone frame rates. Real-phone numbers must be measured on a phone (docs/02 section 5).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] ?? '' : d; };
const DIR = arg('dir', 'dist-demo');
const LABEL = arg('label', 'realistic');
const EXTRA = arg('query', '');
const PORT = +arg('port', '4173');
const ONLY = arg('only', '');
const OUT = join('shots', LABEL);
const CHROME = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find(existsSync);
mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', DIR, '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('vite preview did not start')), 20000);
  server.stdout.on('data', (b) => { if (String(b).includes('http')) { clearTimeout(t); res(); } });
  server.on('exit', (c) => rej(new Error('vite preview exited ' + c)));
});
const base = `http://localhost:${PORT}/`;
const q = (s) => { const parts = ['perf', EXTRA, s].filter(Boolean); return parts.length ? '?' + parts.join('&') : ''; };

const browser = await chromium.launch({
  executablePath: CHROME, headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server', '--disable-dev-shm-usage'],
});
const sizes = { desktop: { width: 1366, height: 768, isMobile: false }, mobile: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const scenes = [
  { name: 'home', url: q('') },
  { name: 'outside', url: q('outside') },
  { name: 'top', url: q('view=top') },
  { name: 'route', url: q('from=main-entrance&to=neurology-waiting-area') },
  { name: 'walk', url: q('from=main-entrance&to=neurology-waiting-area'), start: true },
];
const results = {};
for (const [sizeName, vp] of Object.entries(sizes)) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: !!vp.hasTouch, deviceScaleFactor: vp.deviceScaleFactor || 1 });
  for (const sc of scenes) {
    if (ONLY && !ONLY.split(',').includes(sc.name)) continue;
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const t0 = Date.now();
    await page.goto(base + sc.url, { waitUntil: 'load' });
    await page.waitForSelector('canvas', { timeout: 30000 });
    const firstCanvas = Date.now() - t0;
    if (sc.start) {
      const btn = page.locator(vp.isMobile ? '.mStartBtn' : '.route.startNav').first();
      await btn.waitFor({ timeout: 15000 }).catch(() => {});
      await btn.click({ timeout: 30000, noWaitAfter: true }).catch((e) => errors.push('start button: ' + e.message));
      await page.waitForTimeout(9000);
    } else await page.waitForTimeout(12000);
    const perf = await page.evaluate(() => window.__navispacePerf || null);
    await page.screenshot({ path: join(OUT, `${sizeName}-${sc.name}.png`) });
    results[`${sizeName}-${sc.name}`] = { firstCanvasMs: firstCanvas, ...perf, errors: errors.slice(0, 5) };
    console.log(`${sizeName}-${sc.name}`.padEnd(18), JSON.stringify(results[`${sizeName}-${sc.name}`]));
    await page.close();
  }
  await ctx.close();
}
writeFileSync(join(OUT, 'perf.json'), JSON.stringify(results, null, 2));
await browser.close();
server.kill();
