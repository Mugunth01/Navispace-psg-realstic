// Glass entrances (cinematic look). Every door in the buildings' outer walls is one glass bay, the same
// object seen from inside and from outside: a pair of sliding glass leaves that open as the guide (or the
// camera) comes near, fixed glass each side and a glass transom up to the ceiling, slim aluminium frames,
// and a green EXIT sign over the doors on the inside. Outside, every door gets a canopy, and the admin's
// named entrances carry their name on it (on the transom where a portico already covers the door).
//
// Doors and glass come from perimeter.js (the same runs the indoor walls, the outdoor shell and the camera
// use), so nothing here can drift from the walls. The leaves are two instanced meshes: the whole floor's
// entrances cost a handful of draw calls.
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { perimeter, runAt, gaps, namedDoors, ENTRY_H, DOOR_W } from './perimeter.js';
import { outdoor } from '../../data/floors.js';
import { CEIL_H, halls } from './walls.js';

const noRay = () => null;
const PT = 0.16;        // indoor wall thickness, all inside the plate edge (Interior.jsx)
const OUT = 0.12;       // the outdoor shell stands this far proud of the plate edge (Exterior.jsx)
const LEAF_PLANE = -0.1;    // the leaves run just inside the fixed glass and the door posts, so they slide behind them

const buf = () => ({ pos: [], nor: [], uv: [] });
const toGeo = (b, uv = false) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.computeBoundingSphere();
  return g;
};
// A point s along the run, d out from the edge (outward +), at height z.
const P = (r, s, d, z) => { const m = runAt(r, s); return [m[0] + r.n[0] * d, m[1] + r.n[1] * d, z]; };
function quad(b, q, nn, uvs = null) {
  const u = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], v = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
  const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const ord = c[0] * nn[0] + c[1] * nn[1] + c[2] * nn[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
  for (const k of ord) { b.pos.push(...q[k]); b.nor.push(...nn); if (uvs) b.uv.push(...uvs[k]); }
}
// A box along the run from s0 to s1, d0..d1 across (outward +), z0..z1 (no bottom face).
function boxRun(b, r, s0, s1, d0, d1, z0, z1) {
  const u = [(r.c[0] - r.a[0]) / r.len, (r.c[1] - r.a[1]) / r.len, 0], n = [r.n[0], r.n[1], 0];
  quad(b, [P(r, s0, d1, z0), P(r, s1, d1, z0), P(r, s1, d1, z1), P(r, s0, d1, z1)], n);
  quad(b, [P(r, s0, d0, z0), P(r, s1, d0, z0), P(r, s1, d0, z1), P(r, s0, d0, z1)], [-n[0], -n[1], 0]);
  quad(b, [P(r, s0, d0, z1), P(r, s1, d0, z1), P(r, s1, d1, z1), P(r, s0, d1, z1)], [0, 0, 1]);
  quad(b, [P(r, s0, d0, z0), P(r, s1, d0, z0), P(r, s1, d1, z0), P(r, s0, d1, z0)], [0, 0, -1]);
  quad(b, [P(r, s0, d0, z0), P(r, s0, d1, z0), P(r, s0, d1, z1), P(r, s0, d0, z1)], [-u[0], -u[1], 0]);
  quad(b, [P(r, s1, d0, z0), P(r, s1, d1, z0), P(r, s1, d1, z1), P(r, s1, d0, z1)], [u[0], u[1], 0]);
}
const pane = (b, r, s0, s1, d, z0, z1) => quad(b, [P(r, s0, d, z0), P(r, s1, d, z0), P(r, s1, d, z1), P(r, s0, d, z1)], [r.n[0], r.n[1], 0]);

// Height of the inside at a point: the ceiling, or a double-height hall's ceiling.
function topFn(floor) {
  const hs = halls(floor);
  return (x, y) => { const h = hs.find((q) => x >= q.x0 - 0.3 && x <= q.x1 + 0.3 && y >= q.y0 - 0.3 && y <= q.y1 + 0.3); return h ? h.elev + CEIL_H : CEIL_H; };
}

// Everything about the floor's entrances, from the perimeter: static glass and frames, the doors (for the
// sliding leaves and signs) and the canopies outside.
export function buildEntrances(floor, route = null) {
  const runs = perimeter(floor, route), topAt = topFn(floor), named = namedDoors(runs, floor);
  const porticos = outdoor.filter((o) => o.floor === floor && o.kind === 'portico' && o.x1 > o.x0 && o.y1 > o.y0);
  const glass = buf(), frame = buf(), doors = [];
  runs.forEach((r, i) => {
    const u = [(r.c[0] - r.a[0]) / r.len, (r.c[1] - r.a[1]) / r.len];
    for (const [g0, g1] of r.glass) {
      const m = runAt(r, (g0 + g1) / 2), top = topAt(m[0], m[1]);
      const din = r.doors.map((d, j) => [d, j]).filter(([[a, b]]) => a >= g0 - 0.02 && b <= g1 + 0.02);
      const fixed = gaps(din.map(([[a, b]]) => [a - g0, b - g0]), g1 - g0).map(([a, b]) => [a + g0, b + g0]);
      for (const [a, b] of fixed) {
        pane(glass, r, a, b, 0, 0.05, top - 0.04);
        const nm = Math.floor((b - a) / 0.95);           // mullions about every 2.4 m
        for (let k = 1; k <= nm; k++) { const s = a + ((b - a) * k) / (nm + 1); boxRun(frame, r, s - 0.022, s + 0.022, -0.035, 0.035, 0.05, top - 0.04); }
      }
      for (const [[a, b]] of din) {
        if (top - 0.04 > ENTRY_H + 0.08) pane(glass, r, a, b, 0, ENTRY_H + 0.06, top - 0.04);           // transom glass
        boxRun(frame, r, a - 0.03, a + 0.02, -0.07, 0.04, 0, ENTRY_H + 0.06);                          // door posts
        boxRun(frame, r, b - 0.02, b + 0.03, -0.07, 0.04, 0, ENTRY_H + 0.06);
        boxRun(frame, r, a, b, -0.07, 0.04, ENTRY_H, ENTRY_H + 0.06);                                    // door head
        boxRun(frame, r, a, b, -0.07, 0.04, 0, 0.012);                                                   // threshold
      }
      boxRun(frame, r, g0, g1, -0.04, 0.04, 0, 0.05);                       // sill
      boxRun(frame, r, g0, g1, -PT, OUT, top - 0.04, top);                  // head beam across the wall's depth
      if (top - 0.04 > ENTRY_H + 0.08) boxRun(frame, r, g0, g1, -0.035, 0.035, ENTRY_H, ENTRY_H + 0.05);   // transom bar
      boxRun(frame, r, g0, g0 + 0.07, -PT, OUT, 0, top);                    // jambs close the wall's depth
      boxRun(frame, r, g1 - 0.07, g1, -PT, OUT, 0, top);
      for (const [[a, b], j] of din) {
        const c = runAt(r, (a + b) / 2), key = `${i}:${j}`, place = named.get(key) || null;
        const o = [c[0] + r.n[0] * 0.5, c[1] + r.n[1] * 0.5];
        const portico = porticos.some((q) => o[0] > q.x0 - 0.1 && o[0] < q.x1 + 0.1 && o[1] > q.y0 - 0.1 && o[1] < q.y1 + 0.1);
        doors.push({ key, run: i, c, u, n: r.n, w: (b - a) / 2, top, portico, room: [Math.max(0, a - g0 - 0.1), Math.max(0, g1 - b - 0.1)],
          name: place ? place.name : null, main: !!place?.main, emergency: !!place && /emergency/i.test(place.name), noExit: place?.direction === 'in' });
      }
    }
  });
  return { glass: toGeo(glass), frame: toGeo(frame), doors };
}

// ---- materials and sign textures (shared, made once) ----
let mats = null;
function materials() {
  if (mats) return mats;
  mats = {
    glass: new THREE.MeshStandardMaterial({ color: '#9fd0f2', emissive: new THREE.Color('#1d4f7a'), emissiveIntensity: 0.18, transparent: true, opacity: 0.26,
      roughness: 0.1, metalness: 0.15, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 }),
    frame: new THREE.MeshStandardMaterial({ color: '#c9d0d8', roughness: 0.32, metalness: 0.75 }),
    leafGlass: new THREE.MeshStandardMaterial({ color: '#a9d8f7', emissive: new THREE.Color('#1d4f7a'), emissiveIntensity: 0.16, transparent: true, opacity: 0.22,
      roughness: 0.1, metalness: 0.15, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 }),
    canopy: new THREE.MeshStandardMaterial({ color: '#eef1f4', roughness: 0.4, metalness: 0.35 }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.9, 2.4), toneMapped: true }),
  };
  return mats;
}
function signCanvas(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function runner(g, x, y, s) {    // running figure (exit pictogram), white on green
  g.save(); g.translate(x, y); g.scale(s, s);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.arc(14, -38, 10, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(8, -22); g.lineTo(-2, 12); g.lineTo(20, 28); g.moveTo(-2, 12); g.lineTo(-22, 36); g.moveTo(6, -14); g.lineTo(30, -2); g.moveTo(6, -14); g.lineTo(-16, -6); g.stroke();
  g.restore();
}
// EXIT (green, running figure) and NO EXIT (red) on one texture: top half / bottom half.
let exitTex = null;
function exitTexture() {
  if (exitTex) return exitTex;
  exitTex = signCanvas(512, 320, (g, W) => {
    for (const [i, bg, text] of [[0, '#0e9f4f', 'EXIT'], [1, '#d63a3f', 'NO EXIT']]) {
      const y = i * 160;
      g.fillStyle = bg; g.fillRect(0, y, W, 160);
      g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(8, y + 8, W - 16, 4); g.fillRect(8, y + 148, W - 16, 4);
      if (i === 0) { runner(g, 92, y + 90, 1.25); }
      g.fillStyle = '#fff'; g.font = '800 92px "Barlow Condensed", Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, i === 0 ? 300 : W / 2, y + 84, i === 0 ? 300 : W - 40);
    }
  });
  return exitTex;
}
// Entrance names on one atlas: one row per named door (dark board, white letters, a coloured stripe).
function nameAtlas(list) {
  const rows = Math.max(1, list.length), H = 128;
  const t = signCanvas(1024, H * rows, (g, W) => {
    list.forEach((d, i) => {
      const y = i * H;
      g.fillStyle = '#15191e'; g.fillRect(0, y, W, H);
      g.fillStyle = d.emergency ? '#e5484d' : '#2f80ff'; g.fillRect(0, y + H - 10, W, 10);
      if (d.emergency) { g.fillStyle = '#e5484d'; g.fillRect(22, y + 20, 78, 78); g.fillStyle = '#fff'; g.fillRect(52, y + 30, 18, 58); g.fillRect(32, y + 50, 58, 18); }
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const text = d.name.replace(/\s*\(.*\)\s*/g, '').toUpperCase();
      let fs = 70; g.font = `800 ${fs}px Inter, system-ui, sans-serif`;
      const room = W - (d.emergency ? 150 : 60);
      while (fs > 22 && g.measureText(text).width > room) { fs -= 4; g.font = `800 ${fs}px Inter, system-ui, sans-serif`; }
      g.fillText(text, d.emergency ? 120 + room / 2 : W / 2, y + H / 2 - 4);
    });
  });
  return t;
}

// Leaf geometry, in the leaf's own frame (x along the wall, y outward, z up), centred on x = 0.
function leafGeometries(w) {
  const gl = buf(), fr = buf();
  const r = { a: [-w / 2, 0], c: [w / 2, 0], n: [0, 1], len: w };   // a one-leaf "run" in local space
  pane(gl, r, 0.045, w - 0.045, 0, 0.06, ENTRY_H - 0.05);
  boxRun(fr, r, 0, 0.045, -0.02, 0.02, 0.012, ENTRY_H - 0.01);      // stiles
  boxRun(fr, r, w - 0.045, w, -0.02, 0.02, 0.012, ENTRY_H - 0.01);
  boxRun(fr, r, 0, w, -0.02, 0.02, 0.012, 0.06);                     // bottom rail
  boxRun(fr, r, 0, w, -0.02, 0.02, ENTRY_H - 0.05, ENTRY_H - 0.01);  // top rail
  return { glass: toGeo(gl), frame: toGeo(fr) };
}

// The glass bays and their sliding doors (indoors and out: the same object from both sides).
export function GlassEntrances({ floor, route = null, guide = null, signs = true }) {
  const data = useMemo(() => buildEntrances(floor, route), [floor, route]);
  useEffect(() => () => { data.glass.dispose(); data.frame.dispose(); }, [data]);
  const m = materials();
  const leaf = useMemo(() => leafGeometries(DOOR_W / 2), []);
  useEffect(() => () => { leaf.glass.dispose(); leaf.frame.dispose(); }, [leaf]);
  // EXIT / NO EXIT signs over the doors, on the inside face of the transom
  const exits = useMemo(() => {
    const b = buf();
    for (const d of data.doors) {
      const W = 0.37, r = { a: [d.c[0] - d.u[0] * W / 2, d.c[1] - d.u[1] * W / 2], c: [d.c[0] + d.u[0] * W / 2, d.c[1] + d.u[1] * W / 2], n: [-d.n[0], -d.n[1]], len: W };
      const z0 = ENTRY_H + 0.07, z1 = z0 + W * 160 / 512, v0 = d.noExit ? 0 : 0.5, v1 = d.noExit ? 0.5 : 1;
      // facing inward (local n = -outward), a hair inside the transom glass, just above the door head
      quad(b, [P(r, 0, 0.045, z0), P(r, W, 0.045, z0), P(r, W, 0.045, z1), P(r, 0, 0.045, z1)], [r.n[0], r.n[1], 0], [[1, v0], [0, v0], [0, v1], [1, v1]]);
    }
    return toGeo(b, true);
  }, [data]);
  useEffect(() => () => exits.dispose(), [exits]);
  const exitMat = useMemo(() => new THREE.MeshBasicMaterial({ map: exitTexture(), toneMapped: false }), []);
  useEffect(() => () => exitMat.dispose(), [exitMat]);

  const glassRef = useRef(), frameRef = useRef(), guideRef = useRef(null), state = useRef(null);
  guideRef.current = guide;
  if (!state.current || state.current.data !== data) state.current = { data, open: data.doors.map(() => 0), dirty: true };
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), z: new THREE.Vector3(0, 0, 1) }), []);
  useFrame(({ camera }, dt) => {
    const st = state.current, g = guideRef.current, gi = glassRef.current, fr = frameRef.current;
    if (!gi || !fr) return;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 3.2);
    let changed = st.dirty;
    st.data.doors.forEach((d, i) => {
      const near = (g && Math.hypot(g[0] - d.c[0], g[1] - d.c[1]) < 2.2) || (camera.position.z < 2.2 && Math.hypot(camera.position.x - d.c[0], camera.position.y - d.c[1]) < 1.5);
      const want = near ? 1 : 0, o = st.open[i] + (want - st.open[i]) * k;
      const snapped = Math.abs(want - o) < 0.002 ? want : o;
      if (snapped !== st.open[i]) { st.open[i] = snapped; changed = true; }
    });
    if (!changed) return;
    st.dirty = false;
    st.data.doors.forEach((d, i) => {
      const ang = Math.atan2(d.u[1], d.u[0]);
      tmp.q.setFromAxisAngle(tmp.z, ang);
      for (const [j, side] of [[0, -1], [1, 1]]) {
        const off = side * (d.w / 2 + st.open[i] * Math.min(d.w - 0.06, d.room[j]));   // never past the end of the glass
        tmp.p.set(d.c[0] + d.u[0] * off + d.n[0] * LEAF_PLANE, d.c[1] + d.u[1] * off + d.n[1] * LEAF_PLANE, 0);
        tmp.m.compose(tmp.p, tmp.q, tmp.s);
        gi.setMatrixAt(i * 2 + j, tmp.m); fr.setMatrixAt(i * 2 + j, tmp.m);
      }
    });
    gi.instanceMatrix.needsUpdate = true; fr.instanceMatrix.needsUpdate = true;
  });
  const n = Math.max(1, data.doors.length * 2);
  return (
    <group raycast={noRay}>
      <mesh geometry={data.frame} material={m.frame} raycast={noRay} />
      <mesh geometry={data.glass} material={m.glass} raycast={noRay} renderOrder={3} />
      <instancedMesh key={'f' + n} ref={frameRef} args={[leaf.frame, m.frame, n]} count={data.doors.length * 2} frustumCulled={false} raycast={noRay} />
      <instancedMesh key={'g' + n} ref={glassRef} args={[leaf.glass, m.leafGlass, n]} count={data.doors.length * 2} frustumCulled={false} raycast={noRay} renderOrder={3} />
      {signs && <mesh geometry={exits} material={exitMat} raycast={noRay} />}
    </group>
  );
}

// Outside: a canopy over every door (none where a portico already covers it), the entrance's name on
// the canopy's front for the admin's named entrances (on the transom under a portico).
export function EntranceCanopies({ floor, route = null }) {
  const data = useMemo(() => buildEntrances(floor, route), [floor, route]);
  useEffect(() => () => { data.glass.dispose(); data.frame.dispose(); }, [data]);
  const m = materials();
  const built = useMemo(() => {
    const slab = buf(), lamps = buf(), signs = buf();
    const list = data.doors.filter((d) => d.name);
    const atlas = list.length ? nameAtlas(list) : null;
    for (const d of data.doors) {
      const w = d.w * 2 + 0.7, half = w / 2;
      const r = { a: [d.c[0] - d.u[0] * half, d.c[1] - d.u[1] * half], c: [d.c[0] + d.u[0] * half, d.c[1] + d.u[1] * half], n: d.n, len: w };
      const row = list.indexOf(d), rows = Math.max(1, list.length);
      const uv = row >= 0 ? [[0, 1 - (row + 1) / rows], [1, 1 - (row + 1) / rows], [1, 1 - row / rows], [0, 1 - row / rows]] : null;
      if (d.portico) {
        // under a portico: the name goes on the transom, outside face, over the doors
        if (uv && d.top - 0.07 > ENTRY_H + 0.3) {
          const sw = Math.min(w - 0.5, 1.45), sr = { ...r, a: [d.c[0] - d.u[0] * sw / 2, d.c[1] - d.u[1] * sw / 2], c: [d.c[0] + d.u[0] * sw / 2, d.c[1] + d.u[1] * sw / 2], len: sw };
          const z0 = ENTRY_H + 0.12, z1 = z0 + sw * 128 / 1024;
          quad(signs, [P(sr, 0, 0.03, z0), P(sr, sw, 0.03, z0), P(sr, sw, 0.03, z1), P(sr, 0, 0.03, z1)], [d.n[0], d.n[1], 0], uv);
        }
        continue;
      }
      const z0 = Math.max(CEIL_H, ENTRY_H + 0.2) + 0.01, z1 = z0 + 0.07, D = 0.95;
      boxRun(slab, r, 0, w, OUT, OUT + D, z0, z1);                                   // the canopy slab
      boxRun(slab, r, 0, w, OUT + D - 0.02, OUT + D + 0.02, z0 - 0.06, z1 + 0.18);   // its front fascia
      for (const t of [0.25, 0.75]) {                                                // two downlights
        const s = w * t;
        quad(lamps, [P(r, s - 0.07, OUT + D * 0.5 - 0.07, z0 - 0.002), P(r, s + 0.07, OUT + D * 0.5 - 0.07, z0 - 0.002), P(r, s + 0.07, OUT + D * 0.5 + 0.07, z0 - 0.002), P(r, s - 0.07, OUT + D * 0.5 + 0.07, z0 - 0.002)], [0, 0, -1]);
      }
      if (uv) {
        const sw = w - 0.12, sr = { ...r, a: [d.c[0] - d.u[0] * sw / 2, d.c[1] - d.u[1] * sw / 2], c: [d.c[0] + d.u[0] * sw / 2, d.c[1] + d.u[1] * sw / 2], len: sw };
        const sh = Math.min(0.24, sw * 128 / 1024), zz0 = z1 + 0.18 - sh - 0.01;
        quad(signs, [P(sr, 0, OUT + D + 0.024, zz0), P(sr, sw, OUT + D + 0.024, zz0), P(sr, sw, OUT + D + 0.024, zz0 + sh), P(sr, 0, OUT + D + 0.024, zz0 + sh)], [d.n[0], d.n[1], 0],
          [[uv[0][0], uv[0][1]], [uv[1][0], uv[1][1]], [uv[2][0], uv[2][1]], [uv[3][0], uv[3][1]]]);
      }
    }
    return { slab: toGeo(slab), lamps: toGeo(lamps), signs: toGeo(signs, true), atlas };
  }, [data]);
  useEffect(() => () => { built.slab.dispose(); built.lamps.dispose(); built.signs.dispose(); built.atlas?.dispose(); }, [built]);
  const signMat = useMemo(() => (built.atlas ? new THREE.MeshBasicMaterial({ map: built.atlas, toneMapped: false }) : null), [built]);
  useEffect(() => () => signMat?.dispose(), [signMat]);
  return (
    <group raycast={noRay}>
      <mesh geometry={built.slab} material={m.canopy} raycast={noRay} />
      <mesh geometry={built.lamps} material={m.lamp} raycast={noRay} />
      {signMat && <mesh geometry={built.signs} material={signMat} raycast={noRay} />}
    </group>
  );
}
