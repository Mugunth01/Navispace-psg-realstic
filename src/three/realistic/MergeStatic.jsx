// Static batching: every plain mesh inside <MergeStatic> is merged, per material, into one mesh, and the
// originals are hidden. Hidden meshes still receive clicks and hovers (react-three-fiber and three.js
// ray-cast them regardless of `visible`), so picking keeps working through the originals.
//
// Why: the scene used to issue ~1,000 draw calls (one per corridor strip, balcony post, stair step ...).
// A phone needs about 150. Merging turns hundreds of identical small meshes into a handful.
//
// The subtree is watched (cheap signature four times a second): when children mount, unmount, move, change
// colour or visibility, the merge is rebuilt. Instanced meshes, sprites, lines, skinned meshes, meshes
// with several materials and anything marked userData.noMerge are left alone.
import React, { useRef, useState, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const noRay = () => null;
const tmp = new THREE.Matrix4();

function mergeable(o) {
  return o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material) && !o.userData.noMerge && o.geometry?.attributes?.position;
}

// Walk the subtree, skipping branches someone else hid (but looking through the ones we hid).
function collect(root, hiddenByUs, out) {
  for (const c of root.children) {
    if (c.userData.mergedBatch) continue;
    const vis = c.visible || hiddenByUs.has(c);
    if (!vis) continue;
    if (mergeable(c)) out.push(c);
    if (c.children.length) collect(c, hiddenByUs, out);
  }
  return out;
}

function signature(list) {
  let h = list.length;
  for (const o of list) {
    const m = o.material, e = o.matrixWorld.elements;
    h = (h * 31 + o.geometry.id * 7 + m.id * 13 + (m.color ? m.color.getHex() : 0) + (m.opacity * 100 | 0) + (e[12] * 100 | 0) + (e[13] * 100 | 0) + (e[14] * 100 | 0)) | 0;
  }
  return h;
}

// Materials that look the same are batched together even when they are different objects (JSX creates a
// new material per mesh). Anything that changes how a surface looks is part of the key.
function matKey(m) {
  const c = (x) => (x && x.isColor ? x.getHexString() : '');
  return [m.type, c(m.color), c(m.emissive), m.emissiveIntensity, m.roughness, m.metalness, m.map ? m.map.id : '', m.alphaMap ? m.alphaMap.id : '',
    m.transparent ? 1 : 0, m.opacity, m.side, m.depthWrite ? 1 : 0, m.depthTest ? 1 : 0, m.vertexColors ? 1 : 0, m.flatShading ? 1 : 0, m.polygonOffset ? `${m.polygonOffsetFactor}/${m.polygonOffsetUnits}` : '',
    m.toneMapped ? 1 : 0, m.fog ? 1 : 0, m.visible ? 1 : 0, m.wireframe ? 1 : 0, m.alphaTest, m.blending, m.onBeforeCompile && m.onBeforeCompile.toString().length].join('|');
}

function buildBatches(root, list) {
  root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  for (const o of list) {
    const m = o.material;
    const key = (m.isShaderMaterial || m.userData.noBatchByLook ? 'id' + m.id : matKey(m)) + ':' + (o.renderOrder || 0);
    if (!groups.has(key)) groups.set(key, { material: m, renderOrder: o.renderOrder || 0, items: [] });
    groups.get(key).items.push(o);
  }
  const batches = [];
  for (const g of groups.values()) {
    if (g.items.length < 2) continue;                       // nothing to gain
    const needUv = !!(g.material.map || g.material.alphaMap || g.material.normalMap || g.material.roughnessMap);
    const needColor = !!g.material.vertexColors;
    const geos = [];
    for (const o of g.items) {
      let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const name of Object.keys(geo.attributes)) {
        if (name === 'position' || name === 'normal' || (name === 'uv' && needUv) || (name === 'color' && needColor)) continue;
        geo.deleteAttribute(name);
      }
      if (!geo.attributes.normal) geo.computeVertexNormals();
      if (needUv && !geo.attributes.uv) { geo.dispose(); geos.length = 0; break; }
      if (needColor && !geo.attributes.color) { geo.dispose(); geos.length = 0; break; }
      geo.morphAttributes = {};
      geo.applyMatrix4(tmp.multiplyMatrices(inv, o.matrixWorld));
      geos.push(geo);
    }
    if (geos.length < 2) continue;
    const merged = mergeGeometries(geos, false);
    for (const x of geos) x.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    batches.push({ geometry: merged, material: g.material, renderOrder: g.renderOrder, items: g.items });
  }
  return batches;
}

export default function MergeStatic({ children, enabled = true }) {
  const ref = useRef();
  const state = useRef({ sig: null, hidden: new Set(), last: 0 });
  const [batches, setBatches] = useState([]);

  const restore = () => { for (const o of state.current.hidden) o.visible = true; state.current.hidden.clear(); };

  useFrame(() => {
    const s = state.current, root = ref.current;
    const now = performance.now();
    if (!enabled || !root || now - s.last < 250) return;   // a few checks a second, whatever the frame rate
    s.last = now;
    root.updateWorldMatrix(true, true);
    const list = collect(root, s.hidden, []);
    const sig = signature(list);
    if (sig === s.sig) return;
    s.sig = sig;
    restore();
    const next = buildBatches(root, list);
    for (const b of next) for (const o of b.items) { o.visible = false; s.hidden.add(o); }
    setBatches((old) => { for (const b of old) b.geometry.dispose(); return next; });
  });

  useEffect(() => {
    if (!enabled) { restore(); state.current.sig = null; setBatches((old) => { for (const b of old) b.geometry.dispose(); return []; }); }
  }, [enabled]);
  useEffect(() => () => { restore(); }, []);

  return (
    <group ref={ref}>
      {children}
      {batches.map((b, i) => (
        <mesh key={b.geometry.uuid} geometry={b.geometry} material={b.material} renderOrder={b.renderOrder} raycast={noRay} userData={{ mergedBatch: true }} />
      ))}
    </group>
  );
}
