#!/usr/bin/env node
// Compress and check the guide character: weld, prune, resample the animation curves, Meshopt-compress,
// validate. Usage: node tools/character/optimize.mjs public/models/panda.glb
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample, weld, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
const require = createRequire(import.meta.url);
const validator = require('gltf-validator');
const file = process.argv[2] || 'public/models/panda.glb';
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const before = statSync(file).size;
const doc = await io.read(file);
await doc.transform(dedup(), weld(), resample(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const bytes = await io.writeBinary(doc);
writeFileSync(file, bytes);
const v = await validator.validateBytes(new Uint8Array(bytes), { maxIssues: 20 });
const anims = doc.getRoot().listAnimations().map((a) => a.getName());
console.log(JSON.stringify({ file, before_kb: Math.round(before / 1024), after_kb: Math.round(bytes.length / 1024), animations: anims, skins: doc.getRoot().listSkins().length, validator_errors: v.issues.numErrors, warnings: v.issues.numWarnings, messages: v.issues.messages.filter((m) => m.severity === 0).map((m) => m.code).slice(0, 5) }));
if (v.issues.numErrors) process.exit(1);
