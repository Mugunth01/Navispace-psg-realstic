// The Sculta-built model groups (public/models/*.glb, see the navispace-3d skill) as ready-to-instance
// geometry in the app's world: Z-up, map units (1 unit = 2.5 m).
//
// Each asset node becomes a few parts, one per material, with every attribute dequantised to plain floats
// so it can be transformed and merged. Loading uses the LOCAL Meshopt decoder shipped with three: no CDN,
// works offline once the service worker has the files.
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CINEMATIC } from './look.js';

export const UNIT = 1 / 2.5;                  // metres -> map units
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
// Hosted preview (models as .json): decode embedded images with an <img> (allowed for blob: URLs) rather
// than fetch(), which a host's content policy may refuse for blob: URLs.
export function previewSafe(gltfLoader) {
  if (EXT === 'json') gltfLoader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'navispace_img_element' }; });
  return gltfLoader;
}
const groups = new Map();                     // group -> Promise<gltf>
// Models are .glb; a hosted preview that can't serve .glb gets embedded glTF JSON instead (VITE_MODEL_EXT=json).
const EXT = import.meta.env.VITE_MODEL_EXT || 'glb';
previewSafe(loader);
const parts = new Map();                      // asset name -> [{ geometry, material }]
// glTF is Y-up; Sculta modelled Z-up: rotate +90 deg about X, then metres -> units.
const FIX = new THREE.Matrix4().makeScale(UNIT, UNIT, UNIT).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));

export function groupOf(name) {
  if (name.startsWith('kit_')) return 'kit';
  if (name.startsWith('prop_')) return 'props';
  if (name.startsWith('veh_')) return 'vehicles';
  if (name.startsWith('ppl_')) return 'people';
  return 'landmarks';
}

// A hosted preview gets each model as glTF JSON with its binary inlined as base64. Some hosts' content
// policy blocks fetching data: URIs, so the JSON is turned back into a GLB in memory and parsed from there.
export async function loadModelFile(gltfLoader, url) {
  if (!url.endsWith('.json')) return gltfLoader.loadAsync(url);
  const json = await (await fetch(url)).json();
  let bin = new Uint8Array(0);
  const b0 = json.buffers?.[0];
  if (b0 && typeof b0.uri === 'string' && b0.uri.startsWith('data:')) {
    const raw = atob(b0.uri.slice(b0.uri.indexOf(',') + 1));
    bin = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
    delete b0.uri;
  }
  const js = new TextEncoder().encode(JSON.stringify(json)), pad = (n) => (4 - (n % 4)) % 4;
  const jp = pad(js.length), bp = pad(bin.length), total = 20 + js.length + jp + (bin.length ? 8 + bin.length + bp : 0);
  const out = new ArrayBuffer(total), dv = new DataView(out), u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, js.length + jp, true); dv.setUint32(16, 0x4e4f534a, true);
  u8.set(js, 20); u8.fill(0x20, 20 + js.length, 20 + js.length + jp);
  if (bin.length) { const o = 20 + js.length + jp; dv.setUint32(o, bin.length + bp, true); dv.setUint32(o + 4, 0x004e4942, true); u8.set(bin, o + 8); }
  return gltfLoader.parseAsync(out, '');
}

export function loadGroup(group) {
  if (!groups.has(group)) {
    const p = loadModelFile(loader, `${import.meta.env.BASE_URL}models/${group}.${EXT}`);
    p.catch((e) => console.warn('NaviSpace: could not load models/' + group + '.' + EXT, e?.message || e));
    groups.set(group, p);
  }
  return groups.get(group);
}

function toFloat(geo) {
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) {
    if (!['position', 'normal', 'uv', 'color'].includes(name)) continue;
    const n = attr.count, k = attr.itemSize, arr = new Float32Array(n * k);
    const get = [attr.getX, attr.getY, attr.getZ, attr.getW];
    for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) arr[i * k + c] = get[c].call(attr, i);
    out.setAttribute(name, new THREE.BufferAttribute(arr, k));
  }
  if (geo.index) out.setIndex(Array.from(geo.index.array));
  return out;
}

export function assetParts(gltf, name) {
  if (parts.has(name)) return parts.get(name);
  const root = gltf.scene.getObjectByName(name);
  if (!root) { parts.set(name, null); return null; }
  root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byMat = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = toFloat(o.geometry);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(FIX, new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
    const m = o.material;
    if (!byMat.has(m)) byMat.set(m, []);
    byMat.get(m).push(g);
  });
  const list = [];
  for (const [material, geos] of byMat) {
    const names = Object.keys(geos[0].attributes);
    for (const g of geos) for (const a of Object.keys(g.attributes)) if (!names.includes(a)) g.deleteAttribute(a);
    const geometry = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    geometry.computeBoundingSphere();
    if (material.map) { material.map.anisotropy = 4; }
    material.side = THREE.FrontSide;
    list.push({ geometry, material });
  }
  parts.set(name, list);
  return list;
}

// React hook: the parts of one asset, or null while its group loads (or if it failed).
export function useAsset(name) {
  const [p, setP] = useState(() => parts.get(name) || null);
  useEffect(() => {
    if (!name) return undefined;
    let live = true;
    if (parts.has(name)) { setP(parts.get(name)); return undefined; }
    loadGroup(groupOf(name)).then((g) => { if (live) setP(assetParts(g, name)); }).catch(() => {});
    return () => { live = false; };
  }, [name]);
  return p;
}

// Height of an asset in map units (for scaling to fit), from its parts' bounds.
export function assetBox(list) {
  const b = new THREE.Box3();
  for (const { geometry } of list || []) { geometry.computeBoundingBox(); b.union(geometry.boundingBox); }
  return b;
}

// Start fetching every group as soon as the realistic High tier is known, while the first frames render.
// The cinematic look draws architecture, gardens, the public counters and the parked vehicles: no people to fetch.
// Every model file asked for so far has loaded (or failed): the loading screen waits for this on the High tier.
export const modelsSettled = () => Promise.allSettled([...groups.values()]);
export function preloadModels() { for (const g of CINEMATIC ? ['props', 'kit', 'vehicles', 'landmarks'] : ['props', 'kit', 'people', 'landmarks', 'vehicles']) loadGroup(g); }
