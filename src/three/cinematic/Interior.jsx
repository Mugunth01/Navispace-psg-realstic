// Inside the building (cinematic look): a white coffered ceiling with recessed downlights over the
// floor plates, the room walls carried up to it, and the entrance hall's double height (a higher
// coffered ceiling, the gallery's soffit, and the walls round it). Shown only while the camera is
// below the ceiling (walking, street view), so every map view from above is unchanged.
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { footprint, walkRects, stairs as STAIRWAYS } from '../../data/floors.js';
import { floorWallSurface } from '../realistic/surfaces.js';
import { CEIL_H, halls, upperWalls, subtractRect } from './walls.js';
import { perimeter, wallsOf, runAt, ENTRY_H } from './perimeter.js';
import { ROOM_WALL_H } from '../HospitalRooms.jsx';

const noRay = () => null;

// Unlit coffered ceiling, drawn in world space so merged rectangles join seamlessly. uLamp is brighter
// than white on purpose: with post-processing on, the downlights bloom.
function ceilingMaterial(cell) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uCell: { value: cell }, uPanel: { value: new THREE.Color('#e7e3dc') }, uBeam: { value: new THREE.Color('#f6f4ef') },
      uLamp: { value: new THREE.Color(3.4, 3.1, 2.6) },
    }]),
    vertexShader: `varying vec3 vW;
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uCell; uniform vec3 uPanel, uBeam, uLamp; varying vec3 vW;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vW.xy / uCell, f = fract(p) - 0.5, a = abs(f);
        float e = max(a.x, a.y), w = fwidth(e) * 1.2 + 1e-4;
        float beam = smoothstep(0.425 - w, 0.425 + w, e);
        float lip = smoothstep(0.40 - w, 0.40 + w, e) * (1.0 - beam);
        vec3 c = uPanel * (1.0 - 0.16 * smoothstep(0.16, 0.40, e));
        c = mix(c, uPanel * 0.72, lip);
        c = mix(c, uBeam, beam);
        float r = length(f) * uCell, rw = fwidth(r) * 1.2 + 1e-4;
        float lamp = 1.0 - smoothstep(0.046 - rw, 0.046 + rw, r);
        float trim = smoothstep(0.046 - rw, 0.046 + rw, r) * (1.0 - smoothstep(0.06 - rw, 0.06 + rw, r));
        c = mix(c, vec3(0.62), trim * 0.55);
        c += uLamp * 0.09 * exp(-r * r * 55.0);
        c = mix(c, uLamp, lamp);
        float far = clamp(fwidth(p.x) * 3.0 - 0.45, 0.0, 1.0);
        c = mix(c, uPanel * 0.95 + uLamp * 0.012, far);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    fog: true,
  });
}

const buf = () => ({ pos: [], nor: [] });
// A horizontal rectangle facing down (seen from below).
function down(b, r, z) {
  for (const [x, y] of [[r.x0, r.y0], [r.x1, r.y1], [r.x1, r.y0], [r.x0, r.y0], [r.x0, r.y1], [r.x1, r.y1]]) { b.pos.push(x, y, z); b.nor.push(0, 0, -1); }
}
// A vertical wall strip from z0 to z1 along a -> c, facing n.
function strip(b, a, c, z0, z1, n) {
  const P = [[a[0], a[1], z0], [c[0], c[1], z0], [c[0], c[1], z1], [a[0], a[1], z1]];
  const flip = (c[0] - a[0]) * n[1] - (c[1] - a[1]) * n[0] > 0;   // keep the front face towards n
  for (const k of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { b.pos.push(...P[k]); b.nor.push(n[0], n[1], 0); }
}
function toGeo(b) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  g.computeBoundingSphere();
  return g;
}

export function buildInterior(floor, stores) {
  const low = buf(), high = buf(), sides = buf();
  const hs = halls(floor);
  // The building's footprint: its floor plates, or (no plates on this floor) its rooms and corridors.
  let foot = footprint(floor).filter((p) => p.x1 - p.x0 > 0.3 && p.y1 - p.y0 > 0.3).map((p) => ({ x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 }));
  if (!foot.length) {
    const M = 0.12;
    foot = [
      ...stores.filter((d) => d.w && d.d && d.categoryId !== 'garden').map((d) => ({ x0: d.x - d.w / 2 - M, x1: d.x + d.w / 2 + M, y0: d.y - d.d / 2 - M, y1: d.y + d.d / 2 + M })),
      ...walkRects.filter((w) => w.floor === floor && w.kind !== 'outdoor' && w.kind !== 'ramp').map((w) => ({ x0: w.x0 - M, x1: w.x1 + M, y0: w.y0 - M, y1: w.y1 + M })),
    ];
  }
  // Stairwells: the ceiling is open over each staircase and its shaft rises to the floor above, so a
  // guide climbing to the half landing walks up into it instead of through a flat ceiling.
  const over = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  const wells = STAIRWAYS.filter((st) => st.floor === floor && st.w > 0.3 && st.d > 0.3)
    .map((st) => ({ x0: st.x - st.w / 2, x1: st.x + st.w / 2, y0: st.y - st.d / 2, y1: st.y + st.d / 2 }))
    .filter((w) => !hs.some((h) => over(w, h)));
  for (const r of foot) {
    let parts = [r];
    for (const h of [...hs, ...wells]) parts = parts.flatMap((q) => subtractRect(q, h));
    for (const q of parts) down(low, q, CEIL_H);
  }
  const SHAFT = CEIL_H + 0.9;
  for (const w of wells) {
    down(low, w, SHAFT);
    strip(sides, [w.x0, w.y0], [w.x1, w.y0], CEIL_H, SHAFT, [0, 1]);
    strip(sides, [w.x1, w.y1], [w.x0, w.y1], CEIL_H, SHAFT, [0, -1]);
    strip(sides, [w.x0, w.y1], [w.x0, w.y0], CEIL_H, SHAFT, [1, 0]);
    strip(sides, [w.x1, w.y0], [w.x1, w.y1], CEIL_H, SHAFT, [-1, 0]);
  }
  for (const h of hs) {
    const top = h.elev + CEIL_H, D = h.depth, has = (k) => h.sides.includes(k);
    const inner = { x0: has('W') ? h.x0 + D : h.x0, x1: has('E') ? h.x1 - D : h.x1, y0: has('S') ? h.y0 + D : h.y0, y1: has('N') ? h.y1 - D : h.y1 };
    down(high, h, top);                                                                // the hall's own ceiling, over the gallery too
    for (const q of subtractRect(h, inner)) down(low, q, h.elev - 0.006);             // under the gallery
    // the hall's walls above the ordinary ceiling, facing into the hall
    strip(sides, [h.x0, h.y0], [h.x1, h.y0], CEIL_H, top, [0, 1]);
    strip(sides, [h.x1, h.y1], [h.x0, h.y1], CEIL_H, top, [0, -1]);
    strip(sides, [h.x0, h.y1], [h.x0, h.y0], CEIL_H, top, [1, 0]);
    strip(sides, [h.x1, h.y0], [h.x1, h.y1], CEIL_H, top, [-1, 0]);
  }
  const up = upperWalls(stores, floor);
  return { low: toGeo(low), high: toGeo(high), sides: toGeo(sides), upper: toGeo(up) };
}

let mats = null;
function materials() {
  if (mats) return mats;
  mats = {
    ceiling: ceilingMaterial(0.96),
    hall: ceilingMaterial(0.8),
    wall: floorWallSurface(new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.6 }), { floorTint: 0, skirting: false }),
  };
  mats.wall.side = THREE.DoubleSide;
  return mats;
}

export default function Interior({ floor, stores }) {
  const g = useMemo(() => buildInterior(floor, stores), [floor, stores]);
  useEffect(() => () => { for (const x of Object.values(g)) x.dispose(); }, [g]);
  const m = materials();
  const ref = useRef();
  useFrame(({ camera }) => { if (ref.current) ref.current.visible = camera.position.z < CEIL_H - 0.005; });
  return (
    <group ref={ref} visible={false} raycast={noRay}>
      <mesh geometry={g.low} material={m.ceiling} raycast={noRay} />
      <mesh geometry={g.high} material={m.hall} raycast={noRay} />
      <mesh geometry={g.sides} material={m.wall} raycast={noRay} />
      <mesh geometry={g.upper} material={m.wall} castShadow receiveShadow raycast={noRay} />
    </group>
  );
}

// ---- The buildings' outer walls (cinematic look) ----
// Inside (camera under the ceiling): full height to the ceiling (to the hall's ceiling in a double-height
// hall), 16 cm thick, frosted windows along them. From above (map views): the same walls at room-wall
// height, so the outline reads at a glance. Built from the floor plates; where the wall is glass (every
// entrance, and the fronts onto porticos) Entrances.jsx draws the glass bay and its sliding doors.
export { ENTRY_H };
const PT = 0.16;                           // wall thickness, all of it inside the plate edge
function boxAlong(b, A, B, n, z0, z1, t = PT, inset = 0) {
  // a wall slab from A to B (on the plate edge), thickness t inwards, from z0 to z1
  const o0 = -inset, o1 = -inset - t;
  const P = (p, o, z) => [p[0] + n[0] * o, p[1] + n[1] * o, z];
  const quads = [
    [[P(A, o0, z0), P(B, o0, z0), P(B, o0, z1), P(A, o0, z1)], [n[0], n[1], 0]],          // outer face
    [[P(B, o1, z0), P(A, o1, z0), P(A, o1, z1), P(B, o1, z1)], [-n[0], -n[1], 0]],        // inner face
    [[P(A, o1, z1), P(A, o0, z1), P(B, o0, z1), P(B, o1, z1)], [0, 0, 1]],                // top
  ];
  const d = [B[0] - A[0], B[1] - A[1]], L = Math.hypot(d[0], d[1]) || 1, e = [d[0] / L, d[1] / L];
  quads.push([[P(A, o1, z0), P(A, o0, z0), P(A, o0, z1), P(A, o1, z1)], [-e[0], -e[1], 0]]);   // ends
  quads.push([[P(B, o0, z0), P(B, o1, z0), P(B, o1, z1), P(B, o0, z1)], [e[0], e[1], 0]]);
  for (const [q, nn] of quads) {
    // wind each quad so its front faces nn
    const u = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], v = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const ord = c[0] * nn[0] + c[1] * nn[1] + c[2] * nn[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const k of ord) { b.pos.push(...q[k]); b.nor.push(...nn); }
  }
}
function quadOn(b, A, B, n, off, z0, z1) {          // a flat panel facing -n (into the building), `off` inside the edge
  const P = (p, z) => [p[0] - n[0] * off, p[1] - n[1] * off, z];
  const q = [P(B, z0), P(A, z0), P(A, z1), P(B, z1)];
  for (const k of [0, 1, 2, 0, 2, 3]) { b.pos.push(...q[k]); b.nor.push(-n[0], -n[1], 0); }
}

export function buildPerimeter(floor, route) {
  const full = buf(), low = buf(), glass = buf(), trim = buf();
  const hs = halls(floor);
  const topAt = (x, y) => { const h = hs.find((q) => x >= q.x0 - 0.3 && x <= q.x1 + 0.3 && y >= q.y0 - 0.3 && y <= q.y1 + 0.3); return h ? h.elev + CEIL_H : CEIL_H; };
  const runs = perimeter(floor, route);
  for (const r of runs) {
    for (const [s0, s1] of wallsOf(r)) {
      const A = runAt(r, s0), B = runAt(r, s1), m = runAt(r, (s0 + s1) / 2), top = topAt(m[0], m[1]);
      boxAlong(full, A, B, r.n, 0, top);
      boxAlong(low, A, B, r.n, 0, ROOM_WALL_H, 0.12);
      // frosted windows on the inner face, one per 2.4-unit bay, sill at 0.36, head at 0.86
      const L = s1 - s0, nb = Math.floor(L / 2.4);
      for (let k = 0; k < nb; k++) {
        const c = s0 + (L - nb * 2.4) / 2 + (k + 0.5) * 2.4, W = 1.15;
        const a = runAt(r, c - W / 2), b = runAt(r, c + W / 2);
        quadOn(glass, a, b, r.n, PT + 0.004, 0.36, 0.86);
        // white frame round it
        quadOn(trim, runAt(r, c - W / 2 - 0.05), runAt(r, c + W / 2 + 0.05), r.n, PT + 0.003, 0.32, 0.36);
        quadOn(trim, runAt(r, c - W / 2 - 0.05), runAt(r, c + W / 2 + 0.05), r.n, PT + 0.003, 0.86, 0.9);
      }
    }
  }
  return { full: toGeo(full), low: toGeo(low), glass: toGeo(glass), trim: toGeo(trim) };
}

let pmats = null;
function perimeterMaterials() {
  if (pmats) return pmats;
  pmats = {
    wall: materials().wall,
    low: floorWallSurface(new THREE.MeshStandardMaterial({ color: '#d9b48b', roughness: 0.7 }), { floorTint: 0, skirting: false }),   // the buildings' outline on the map, in their sandstone
    glass: new THREE.MeshStandardMaterial({ color: '#dfeefa', emissive: new THREE.Color('#cfe4f7'), emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.0 }),
    trim: new THREE.MeshStandardMaterial({ color: '#5b6168', roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide }),
  };
  return pmats;
}

export function PerimeterWalls({ floor, route = null }) {
  const g = useMemo(() => buildPerimeter(floor, route), [floor, route]);
  useEffect(() => () => { for (const x of Object.values(g)) x.dispose(); }, [g]);
  const m = perimeterMaterials();
  const fullRef = useRef(), lowRef = useRef();
  useFrame(({ camera }) => {
    const inside = camera.position.z < CEIL_H - 0.005;
    if (fullRef.current) fullRef.current.visible = inside;
    if (lowRef.current) lowRef.current.visible = !inside;
  });
  return (
    <group raycast={noRay}>
      <group ref={fullRef} visible={false}>
        <mesh geometry={g.full} material={m.wall} castShadow receiveShadow raycast={noRay} />
        <mesh geometry={g.glass} material={m.glass} raycast={noRay} />
        <mesh geometry={g.trim} material={m.trim} raycast={noRay} />
      </group>
      <group ref={lowRef}>
        <mesh geometry={g.low} material={m.low} castShadow receiveShadow raycast={noRay} />
      </group>
    </group>
  );
}
