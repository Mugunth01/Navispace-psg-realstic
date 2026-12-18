import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', 'dist-demo', '--port', '4175', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((r) => server.stdout.on('data', (b) => String(b).includes('http') && r()));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-proxy-server'] });
const p = await b.newPage({ viewport: { width: 1366, height: 768 } });
p.on('console', (m) => console.log('console:', m.type(), m.text().slice(0, 200)));
p.on('pageerror', (e) => console.log('pageerror:', e.message));
await p.goto('http://localhost:4175/?perf&tier=high' + (process.argv[2] || ''), { waitUntil: 'load' }); await p.waitForTimeout(7000);
const snap = async (tag) => {
  const v = await p.evaluate(() => { const out = []; window.__navispaceScene.traverse((o) => { if (o.isInstancedMesh && o.geometry.attributes.position.count > 600) { let v = true, q = o; while (q) { if (!q.visible) v = false; q = q.parent; } out.push(o.count + (v ? 'v' : 'H') + ':' + o.geometry.boundingBox?.max.z.toFixed(1)); } }); return { perf: window.__navispacePerf, inst: out.join(' ') }; });
  await p.screenshot({ path: '/home/claude/scratch/dbg_' + tag + '.png' });
  return tag + ' ' + JSON.stringify(v);
};
const r = [await snap('a')];
await p.waitForTimeout(5000); r.push(await snap('b'));
await p.waitForTimeout(6000); r.push(await snap('c'));
console.log(r.join('\n'));
await b.close(); server.kill();
