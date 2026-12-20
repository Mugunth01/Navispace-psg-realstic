#!/usr/bin/env node
// Offline end-to-end test (docs/02 §3.7): first visit online, full browser restart, then offline with every
// server stopped. Uses a local stand-in for the Supabase REST API (serving src/data/livePlan.json, the live map snapshot) so
// the real "live data" code path runs, and the system Chrome with a persistent profile.
//
//   node scripts/offline-test.mjs          -> shots/offline/*.png + a pass/fail report on stdout
//
// What it proves: the service worker serves the app shell, models and textures without a network, and the
// map data comes from the phone-side IndexedDB copy. It is NOT a phone test: run the same steps on a real
// Android phone and an iPhone (airplane mode) before calling offline done.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const API_PORT = 4181, APP_PORT = 4182, OUT = 'shots/offline';
mkdirSync(OUT, { recursive: true });
const seed = JSON.parse(readFileSync('src/data/livePlan.json', 'utf8'));
const tables = {
  nav_settings: [{ id: 1, ...seed.settings, updated_at: '2026-12-19T03:00:00Z' }], nav_floors: seed.floors, nav_rooms: seed.rooms,
  nav_walkways: seed.walkways, nav_start_points: seed.start_points, nav_outdoor: seed.outdoor, nav_events: [], nav_photo_points: seed.photo_points,
  nav_blocks: seed.blocks, nav_categories: [],
};
let apiHits = 0; const apiTables = [];
const api = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'apikey, content-type');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const t = (req.url.match(/^\/rest\/v1\/([a-z_]+)/) || [])[1];
  apiHits++; apiTables.push(t);
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(tables[t] || []));
});
await new Promise((r) => api.listen(API_PORT, r));

console.log('building against the stand-in API ...');
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', 'dist-offline'], {
  stdio: 'ignore', env: { ...process.env, VITE_SUPABASE_URL: `http://localhost:${API_PORT}`, VITE_SUPABASE_PUBLISHABLE_KEY: 'test-publishable', VITE_DATA_MODE: 'live' },
});
const startApp = () => new Promise((res, rej) => {
  const p = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', 'dist-offline', '--port', String(APP_PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (b) => { if (String(b).includes('http')) res(p); });
  p.on('exit', (c) => rej(new Error('preview exited ' + c)));
});
const profile = mkdtempSync(join(tmpdir(), 'navispace-offline-'));
const launch = () => chromium.launchPersistentContext(profile, {
  executablePath: '/usr/bin/google-chrome', headless: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-proxy-server'],
});
const url = `http://localhost:${APP_PORT}/?perf&tier=high&from=main-entrance&to=neurology-waiting-area`;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

// 1) First visit, online
let app = await startApp();
let ctx = await launch();
let page = ctx.pages()[0] || await ctx.newPage();
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('canvas', { timeout: 30000 });
const swReady = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
check('service worker installed on first visit', swReady);
await page.waitForTimeout(12000);
const snap = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('navispace'); r.onsuccess = () => { try { const q = r.result.transaction('snapshot').objectStore('snapshot').get('layout'); q.onsuccess = () => res(q.result ? { version: q.result.version, rooms: q.result.data.rooms.length } : null); q.onerror = () => res(null); } catch { res(null); } }; r.onerror = () => res(null); }));
check('map data saved on the phone (IndexedDB)', !!snap && snap.rooms > 100, snap ? `version ${snap.version}, ${snap.rooms} rooms` : 'none');
const cached = await page.evaluate(async () => { const keys = await caches.keys(); let n = 0, glb = 0; for (const k of keys) { const c = await caches.open(k); const reqs = await c.keys(); n += reqs.length; glb += reqs.filter((r) => new URL(r.url).pathname.endsWith('.glb')).length; } return { n, glb }; });
check('app shell, models and textures in the cache', cached.n > 20 && cached.glb >= 5, `${cached.n} files, ${cached.glb} models`);
await page.screenshot({ path: join(OUT, '1-online.png') });
await ctx.close();                                     // full browser restart

// 2) Online again, map unchanged: it opens from the saved copy after one small version check (no full download)
apiTables.length = 0;
ctx = await launch();
page = ctx.pages()[0] || await ctx.newPage();
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('canvas', { timeout: 30000 });
await page.waitForTimeout(6000);
const asked = [...new Set(apiTables)].sort().join(', ');
check('reopen online with the same map: only the version check is downloaded', asked === 'nav_events, nav_settings', asked);
check('reopen online with the same map: no offline note', !(await page.locator('.offPill').count()));
await ctx.close();

// 3) Everything off: app server and data API stopped, browser offline
app.kill(); await new Promise((r) => api.close(r));
const hitsBefore = apiHits;
ctx = await launch();
await ctx.setOffline(true);
page = ctx.pages()[0] || await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let opened = true;
try { await page.goto(url, { waitUntil: 'load', timeout: 30000 }); } catch (e) { opened = false; errors.push(e.message); }
check('app opens offline after a full browser restart', opened);
const hasCanvas = opened && await page.waitForSelector('canvas', { timeout: 30000 }).then(() => true).catch(() => false);
check('3D map renders offline', hasCanvas);
await page.waitForTimeout(14000);
const state = await page.evaluate(() => ({ pill: document.querySelector('.offPill')?.textContent || null, perf: window.__navispacePerf || null, dest: document.body.innerText.includes('Neurology Waiting Area') }));
check('map data comes from the saved copy', !!state.pill && /Offline/.test(state.pill), state.pill || 'no offline note');
check('route to a destination works offline', state.dest);
check('3D models load offline (High tier)', !!state.perf && state.perf.triangles > 100000, state.perf ? `${state.perf.triangles} triangles, ${state.perf.calls} draw calls` : '');
await page.screenshot({ path: join(OUT, '2-offline.png') });
await page.reload({ waitUntil: 'load' }).catch((e) => errors.push('reload: ' + e.message));
const again = await page.waitForSelector('canvas', { timeout: 30000 }).then(() => true).catch(() => false);
check('reload while offline still works', again);
check('no calls reached the data API while offline', apiHits === hitsBefore);
check('no page errors offline', errors.length === 0, errors.slice(0, 2).join(' | '));
await page.waitForTimeout(8000);
await page.screenshot({ path: join(OUT, '3-offline-reload.png') });
await ctx.close();
rmSync(profile, { recursive: true, force: true });
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} offline checks passed`);
process.exit(failed ? 1 : 0);
