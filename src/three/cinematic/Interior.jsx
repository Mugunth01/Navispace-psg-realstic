// Inside the building (cinematic look): a white coffered ceiling with recessed downlights over the
// floor plates, the room walls carried up to it, and the entrance hall's double height (a higher
// coffered ceiling, the gallery's soffit, and the walls round it). Shown only while the camera is
// below the ceiling (walking, street view), so every map view from above is unchanged.
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { plates, walkRects } from '../../data/floors.js';
import { floorWallSurface } from '../realistic/surfaces.js';
import { CEIL_H, halls, upperWalls, subtractRect } from './walls.js';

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
  let foot = plates.filter((p) => p.floor === floor && p.x1 - p.x0 > 0.3 && p.y1 - p.y0 > 0.3).map((p) => ({ x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 }));
  if (!foot.length) {
    const M = 0.12;
    foot = [
      ...stores.filter((d) => d.w && d.d && d.categoryId !== 'garden').map((d) => ({ x0: d.x - d.w / 2 - M, x1: d.x + d.w / 2 + M, y0: d.y - d.d / 2 - M, y1: d.y + d.d / 2 + M })),
      ...walkRects.filter((w) => w.floor === floor && w.kind !== 'outdoor' && w.kind !== 'ramp').map((w) => ({ x0: w.x0 - M, x1: w.x1 + M, y0: w.y0 - M, y1: w.y1 + M })),
    ];
  }
  for (const r of foot) {
    let parts = [r];
    for (const h of hs) parts = parts.flatMap((q) => subtractRect(q, h));
    for (const q of parts) down(low, q, CEIL_H);
  }
  for (const h of hs) {
    const top = h.elev + CEIL_H, D = h.depth, has = (k) => h.sides.includes(k);
    const inner = { x0: has('W') ? h.x0 + D : h.x0, x1: has('E') ? h.x1 - D : h.x1, y0: has('S') ? h.y0 + D : h.y0, y1: has('N') ? h.y1 - D : h.y1 };
    down(high, inner, top);                                                            // the hall's own ceiling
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
