#!/usr/bin/env node
// NaviSpace PSG 3D asset build: Sculta scripts -> optimised, validated GLB groups for the app.
//
//   node tools/sculta/build.mjs                    build every group
//   node tools/sculta/build.mjs props kit          build only these groups
//   node tools/sculta/build.mjs --only prop_bed_hospital   one asset (preview + checks, group file rebuilt)
//
// Input:  tools/sculta/assets/<group>/<asset>.sculta   (tools/sculta/prelude.sculta is put in front)
// Output: public/models/<group>.glb                   one root node per asset, named like the file
//         tools/sculta/previews/<asset>.png           four-view preview, check it by eye
//         tools/sculta/report.md                      triangles, draw calls, sizes against the budgets
//
// Conventions (docs/02 section 2): metres, Z-up in Sculta, origin = centre of the base on the floor,
// front faces -Y. Sculta writes glTF Y-up; the app rotates +90 deg about X back into its Z-up world.
// Sculta (GPL-3.0) is a build-time tool only: nothing of it ships in the app bundle.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, palette, flatten, join as joinPrims, weld, prune, simplify, meshopt, mergeDocuments, unpartition, getBounds } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

const require = createRequire(import.meta.url);
const validator = require('gltf-validator');

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const SCULTA = join(ROOT, 'node_modules', 'sculta-3d', 'bin', 'sculta.mjs');
const OUT = join(ROOT, 'public', 'models');
const PREVIEWS = join(HERE, 'previews');
const TMP = join(HERE, '.build');
const GROUPS = ['kit', 'props', 'vehicles', 'people', 'landmarks'];

// Triangle budgets (docs/02 section 2). An asset picks its class with a "# budget: <class>" line.
const BUDGET = { kit: 200, small: 800, large: 3000, vehicle: 6000, person: 3000, landmark: 60000, landmark_low: 15000 };
const DEFAULT_CLASS = { kit: 'kit', props: 'small', vehicles: 'vehicle', people: 'person', landmarks: 'landmark' };
// Groups whose materials are merged into one palette texture per asset: fewer draw calls per
// instanced prop. Kit and landmarks keep their named library materials so the app can swap in
// its own textured marble, plaster and glass by name.
const PALETTE_GROUPS = new Set(['kit', 'props', 'vehicles', 'people', 'landmarks']);
const SIZE_BUDGET_KIT_PROPS = 6 * 1024 * 1024;   // docs/02 section 5: kit + props at most 6 MB

const args = process.argv.slice(2);
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
const groups = args.filter((a, i) => !a.startsWith("--") && (onlyIdx < 0 || i !== onlyIdx + 1) && GROUPS.includes(a));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});

for (const d of [OUT, PREVIEWS, TMP]) mkdirSync(d, { recursive: true });
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const prelude = readFileSync(join(HERE, 'prelude.sculta'), 'utf8');

function triangles(doc) {
  let t = 0, prims = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    prims++;
    const idx = p.getIndices();
    t += (idx ? idx.getCount() : p.getAttribute('POSITION').getCount()) / 3;
  }
  return { tris: Math.round(t), prims };
}

// Run one asset script through Sculta and tidy the result into a single root node.
async function buildAsset(group, file) {
  const name = basename(file, '.sculta');
  const src = readFileSync(file, 'utf8');
  const cls = (src.match(/^#\s*budget:\s*(\w+)/m) || [])[1] || DEFAULT_CLASS[group];
  const tmpSrc = join(TMP, name + '.sculta'), tmpGlb = join(TMP, name + '.glb');
  writeFileSync(tmpSrc, prelude + '\n# ---- ' + name + ' ----\n' + src);
  let log;
  try {
    log = execFileSync(process.execPath, [SCULTA, 'eval', '--strict', '--scene', '--out', tmpGlb,
      '--render', join(PREVIEWS, name + '.png'), '--size', '384', '--view', 'quad', tmpSrc], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    throw new Error(`${name}: Sculta failed\n${(e.stdout || '') + (e.stderr || '')}`);
  }
  const warnings = log.split('\n').filter((l) => /^WARN/.test(l)).map((l) => l.replace(/^WARN:\s*/, ''));
  const doc = await io.read(tmpGlb);
  const steps = [dedup(), flatten()];
  if (PALETTE_GROUPS.has(group)) steps.push(palette({ min: 2 }));
  steps.push(joinPrims({ keepNamed: false }), weld(), prune());
  await doc.transform(...steps);
  // One named root per asset; every mesh node hangs under it.
  const scene = doc.getRoot().listScenes()[0];
  const root = doc.createNode(name);
  for (const n of scene.listChildren()) { scene.removeChild(n); root.addChild(n); }
  scene.addChild(root);
  const b = getBounds(scene);
  const { tris, prims } = triangles(doc);
  const mats = doc.getRoot().listMaterials().map((m) => m.getName());
  const sizeX = b.max[0] - b.min[0], sizeY = b.max[2] - b.min[2], height = b.max[1] - b.min[1];
  // glTF is Y-up: Sculta's floor (z=0) is y=0 here, Sculta's +Y is glTF -Z.
  const notes = [...warnings];
  if (group !== 'landmarks' && !/^#\s*origin:\s*off/m.test(src)) {
    if (Math.abs(b.min[1]) > 0.02) notes.push(`base is at z=${b.min[1].toFixed(3)}, not on the floor`);
    const cx = (b.min[0] + b.max[0]) / 2, cy = -(b.min[2] + b.max[2]) / 2;
    if (Math.abs(cx) > 0.06 || Math.abs(cy) > 0.06) notes.push(`origin is not at the base centre (centre at ${cx.toFixed(2)}, ${cy.toFixed(2)})`);
  }
  const rec = { name, group, cls, tris, budget: BUDGET[cls], prims, mats, size: [sizeX, sizeY, height], notes };
  const out = [{ doc, rec }];
  if (group === 'landmarks') {
    // A separate _low mesh for far views (docs/02: Landmark Low <= 15,000 triangles).
    const low = await io.readBinary(await io.writeBinary(doc));
    const lroot = low.getRoot().listNodes().find((n) => n.getName() === name);
    lroot.setName(name + '_low');
    const ratio = Math.min(0.5, BUDGET.landmark_low / Math.max(tris, 1));
    await low.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02, lockBorder: false }), prune());
    const t2 = triangles(low);
    out.push({ doc: low, rec: { ...rec, name: name + '_low', cls: 'landmark_low', budget: BUDGET.landmark_low, tris: t2.tris, prims: t2.prims, notes: [] } });
  }
  return out;
}

async function buildGroup(group) {
  const dir = join(HERE, 'assets', group);
  if (!existsSync(dir)) return { group, recs: [] };
  const files = readdirSync(dir).filter((f) => f.endsWith('.sculta')).sort();
  if (!files.length) return { group, recs: [] };
  const target = new Document();
  target.createScene(group);
  const recs = [];
  for (const f of files) {
    for (const { doc, rec } of await buildAsset(group, join(dir, f))) {
      recs.push(rec);
      mergeDocuments(target, doc);
    }
  }
  // mergeDocuments adds a scene per asset: move every asset root into the first scene.
  const [main, ...rest] = target.getRoot().listScenes();
  for (const s of rest) { for (const n of s.listChildren()) { s.removeChild(n); main.addChild(n); } s.dispose(); }
  target.getRoot().setDefaultScene(main);
  await target.transform(dedup(), unpartition(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const bytes = await io.writeBinary(target);
  const path = join(OUT, group + '.glb');
  writeFileSync(path, bytes);
  const v = await validator.validateBytes(new Uint8Array(bytes), { maxIssues: 50, externalResourceFunction: () => Promise.reject(new Error('external')) });
  return { group, recs, bytes: bytes.length, errors: v.issues.numErrors, warnings: v.issues.numWarnings, messages: v.issues.messages.filter((m) => m.severity === 0).slice(0, 5) };
}

const todo = only
  ? GROUPS.filter((g) => existsSync(join(HERE, 'assets', g, only + '.sculta')))
  : groups.length ? groups : GROUPS;
const results = [];
for (const g of todo) { process.stdout.write(`building ${g} ... `); const r = await buildGroup(g); results.push(r); console.log(r.recs.length ? `${r.recs.length} assets, ${(r.bytes / 1024).toFixed(0)} KB, ${r.errors} validator errors` : 'nothing'); }

// Report: every built group, plus sizes of groups built earlier.
const lines = ['# NaviSpace 3D assets — build report', '', `Built ${new Date().toISOString()} with sculta-3d, gltf-transform (meshopt), gltf-validator.`, '',
  '| Asset | Group | Triangles | Budget | Draw calls | Size W×D×H (m) | Status |', '|---|---|---:|---:|---:|---|---|'];
let fail = 0;
for (const r of results) for (const a of r.recs) {
  const over = a.tris > a.budget;
  if (over) fail++;
  const st = over ? `**over budget**` : a.notes.length ? 'ok — ' + a.notes.join('; ') : 'ok';
  lines.push(`| ${a.name} | ${a.group} | ${a.tris.toLocaleString('en')} | ${a.budget.toLocaleString('en')} | ${a.prims} | ${a.size.map((s) => s.toFixed(2)).join(' × ')} | ${st} |`);
}
lines.push('', '| File | Size | Validator errors | Warnings |', '|---|---:|---:|---:|');
let kitProps = 0;
for (const g of GROUPS) {
  const p = join(OUT, g + '.glb');
  if (!existsSync(p)) continue;
  const r = results.find((x) => x.group === g);
  const size = statSync(p).size;
  if (g === 'kit' || g === 'props') kitProps += size;
  lines.push(`| public/models/${g}.glb | ${(size / 1024).toFixed(0)} KB | ${r ? r.errors : '(not rebuilt)'} | ${r ? r.warnings : ''} |`);
  if (r?.errors) { fail++; for (const m of r.messages) lines.push(`|  ↳ ${m.code}: ${m.message} | | | |`); }
}
lines.push('', `Kit + props: ${(kitProps / 1024 / 1024).toFixed(2)} MB of the 6 MB budget — ${kitProps <= SIZE_BUDGET_KIT_PROPS ? 'ok' : '**over**'}.`);
if (kitProps > SIZE_BUDGET_KIT_PROPS) fail++;
writeFileSync(join(HERE, 'report.md'), lines.join('\n') + '\n');
console.log('\n' + lines.slice(4).join('\n'));
if (fail) { console.error(`\n${fail} problem(s): see tools/sculta/report.md`); process.exit(1); }
