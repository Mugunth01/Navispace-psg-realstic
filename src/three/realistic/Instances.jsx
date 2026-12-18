// One InstancedMesh per asset part for the WHOLE scene, refilled from the cells round the camera.
//
// docs/02 section 3.3: the campus is split into ~80 m cells (32 units). Making one instanced mesh per type
// per cell would multiply draw calls by the number of cells, so instead each asset keeps a single buffer
// that holds only the copies in the ring round where the camera is looking (default 150 m). The buffer is
// rebuilt only when the camera's focus crosses into another cell. Because the buffer only holds nearby
// copies, its bounding sphere is tight and frustum culling is back on.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useAsset } from './models.js';

const CELL = 32;
const noRay = () => null;
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), col = new THREE.Color();

// items: [x, y, z, rotZ, scale, colourHex?] in map units.
export default function AssetInstances({ name, items, ring = 60, tint = false, renderOrder = 0, onMaterial }) {
  const parts = useAsset(name);
  const controls = useThree((s) => s.controls);
  const refs = useRef([]);
  const st = useRef({ key: null, items: null });
  const cells = useMemo(() => {
    const m = new Map();
    items.forEach((it, i) => {
      const k = Math.floor(it[0] / CELL) + ',' + Math.floor(it[1] / CELL);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(i);
    });
    return m;
  }, [items]);
  const [, bump] = useState(0);
  useEffect(() => { st.current.key = null; bump((n) => n + 1); }, [items, parts]);
  useEffect(() => { if (parts && onMaterial) for (const p of parts) onMaterial(p.material); }, [parts, onMaterial]);

  useFrame(({ camera }) => {
    if (!parts || !items.length) return;
    const f = controls?.target || camera.position;
    const fx = f.x, fy = f.y;
    const all = !isFinite(ring);
    const key = all ? 'all' : Math.floor(fx / CELL) + ',' + Math.floor(fy / CELL);
    if (key === st.current.key && st.current.items === items) return;
    st.current.key = key; st.current.items = items;
    const pick = [];
    if (all) for (let i = 0; i < items.length; i++) pick.push(i);
    else {
      const cx = Math.floor(fx / CELL), cy = Math.floor(fy / CELL), r = Math.ceil(ring / CELL);
      const r2 = (ring + CELL) * (ring + CELL);
      for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) {
        const list = cells.get(x + ',' + y);
        if (!list) continue;
        for (const i of list) { const it = items[i]; if ((it[0] - fx) ** 2 + (it[1] - fy) ** 2 <= r2) pick.push(i); }
      }
    }
    for (const mesh of refs.current) {
      if (!mesh) continue;
      pick.forEach((i, n) => {
        const it = items[i];
        mesh.setMatrixAt(n, m4.compose(pv.set(it[0], it[1], it[2] || 0), q.setFromAxisAngle(Z, it[3] || 0), sv.setScalar(it[4] || 1)));
        if (tint) mesh.setColorAt(n, col.set(it[5] || '#ffffff'));
      });
      mesh.count = pick.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  });

  if (!parts || !items.length) return null;
  return (
    <group raycast={noRay}>
      {parts.map((p, i) => (
        <instancedMesh key={name + i + ':' + items.length} ref={(el) => { refs.current[i] = el; }} args={[p.geometry, p.material, items.length]}
          raycast={noRay} renderOrder={renderOrder} frustumCulled />
      ))}
    </group>
  );
}
