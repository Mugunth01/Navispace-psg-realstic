// The building's floor plates (slab drawn only where the building is) and the
// outdoor features round it, all from nav_outdoor: porticos (canopy on pillars),
// the ramp (sloped deck with rails and arrows), the drop-off drive, lawns with
// the courtyard, duct grilles and the campus road. Plus event pins. Every kind is merged or
// instanced, so the whole outside adds a handful of draw calls.
import React, { useMemo, useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { REALISTIC, CINEMATIC } from './realistic/look.js';
import { groundSurface, floorWallSurface } from './realistic/surfaces.js';
import { useTier } from './realistic/tier.js';
import OutdoorModels from './realistic/OutdoorModels.jsx';
import { plates, outdoor, BOUNDS, walkRects, smoothLine, blocks, onIndoorRamp } from '../data/floors.js';
export { smoothLine };
import { tileTexture, floorText } from './textures.js';

const noRay = () => null;
const C = (h) => new THREE.Color(h);

// Flat ground items that overlap (a lawn over a road edge, a parking area beside a drive) would
// share the same height and flicker; each item is lifted by a hair (ZB) so the order is stable.
let ZB = 0;
function quad(b, x0, y0, x1, y1, z, c, uv) {
  if (z < 0) z += ZB;
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]]) {
    b.pos.push(x, y, z); if (c) b.col.push(c.r, c.g, c.b); if (uv) b.uv.push(x / 2.2, y / 2.2);
  }
}
function box(b, x0, y0, x1, y1, z0, z1, c, top) {
  const f = (pts, cc) => { for (const k of [0, 1, 2, 0, 2, 3]) { b.pos.push(...pts[k]); b.col.push(cc.r, cc.g, cc.b); } };
  f([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], top || c);
  f([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c);
  f([[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], c);
  f([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], c);
  f([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], c);
}
const geo = (b) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  if (b.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  if (b.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
};
const buf = () => ({ pos: [], col: [], uv: [] });
// Any four-cornered patch (a, b, c, d counter-clockwise) at height z.
function quad4(b, a, c1, c2, d, z, c) {
  for (const p of [a, c1, c2, a, c2, d]) { b.pos.push(p[0], p[1], z); b.col.push(c.r, c.g, c.b); }
}
// A road along a (curved) centre line: kerb, asphalt, dashed centre line.
function curvedRoad(b, pts, width, arrows) {
  const L = smoothLine(pts), n = L.length, hw = width / 2;
  const nor = L.map((p, i) => {
    const a = L[Math.max(0, i - 1)], c = L[Math.min(n - 1, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], m = Math.hypot(dx, dy) || 1;
    return [-dy / m, dx / m];
  });
  const off = (i, k) => [L[i][0] + nor[i][0] * k, L[i][1] + nor[i][1] * k];
  let run = 0;
  for (let i = 0; i < n - 1; i++) {
    quad4(b, off(i, -hw), off(i + 1, -hw), off(i + 1, hw), off(i, hw), -0.05, COL.kerb);
    quad4(b, off(i, -hw + 0.1), off(i + 1, -hw + 0.1), off(i + 1, hw - 0.1), off(i, hw - 0.1), -0.045, COL.asphalt);
    const seg = Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]);
    if (Math.floor(run / 0.8) % 2 === 0) quad4(b, off(i, -0.04), off(i + 1, -0.04), off(i + 1, 0.04), off(i, 0.04), -0.04, COL.line);
    run += seg;
  }
  for (const p of pts) quad4(b, [p[0] - hw, p[1] - hw], [p[0] + hw, p[1] - hw], [p[0] + hw, p[1] + hw], [p[0] - hw, p[1] + hw], -0.0455, COL.asphalt);
  const mid = L[Math.floor(n / 2)], nx = L[Math.min(n - 1, Math.floor(n / 2) + 1)];
  if (mid && nx && arrows) arrows.push([mid[0], mid[1], Math.atan2(nx[1] - mid[1], nx[0] - mid[0])]);
}

// ---- Floor plates -----------------------------------------------------------
let plateMatR = null;
const realFloorMat = () => plateMatR || (plateMatR = floorWallSurface(new THREE.MeshStandardMaterial({ color: '#f4f2ee', roughness: 0.28, metalness: 0.02 }), { floorTint: 0, skirting: false, floorMaxZ: 0.2 }));
export function Plates({ floor, pal }) {
  const { top, side } = useMemo(() => {
    const t = buf(), s = buf(), edge = C(pal.slabEdge);
    for (const p of plates.filter((x) => x.floor === floor)) {
      quad(t, p.x0, p.y0, p.x1, p.y1, 0, null, true);
      box(s, p.x0, p.y0, p.x1, p.y1, -0.5, -0.01, edge);
    }
    return { top: geo(t), side: geo(s) };
  }, [floor, pal.slabEdge]);
  useEffect(() => () => { top.dispose(); side.dispose(); }, [top, side]);
  const tile = useMemo(() => tileTexture(pal.floor, pal.grout, [1, 1]), [pal]);   // UVs are world units / 2.2: one tile per 5.5 m
  return (
    <group>
      <mesh geometry={side} raycast={noRay} renderOrder={-3}><meshStandardMaterial vertexColors roughness={0.9} /></mesh>
      <mesh geometry={top} receiveShadow raycast={noRay} renderOrder={-2}>{REALISTIC ? <primitive object={realFloorMat()} attach="material" /> : <meshStandardMaterial map={tile} roughness={0.35} metalness={0.05} />}</mesh>
    </group>
  );
}

// ---- Outdoor ----------------------------------------------------------------
const COL = {
  ground: C('#262c34'), pave: C('#d9d3c6'), asphalt: C('#3f4650'), line: C('#f4f1e8'), kerb: C('#7d858f'),
  lawn: C('#7fb069'), court: C('#cfe0c0'), path: C('#e7e1d4'), grille: C('#5b6470'), ramp: C('#d8d0c0'), rail: C('#8f99a6'),
  canopy: C('#f3f6f9'), pillar: C('#e6e1d7'), yellow: C('#f2c94c'),
};

// Campus road all round the site: asphalt with kerbs, a footpath on the building side,
// dashed centre line and arrows. Driveways are extended out to meet it.
const ROAD = { gap: 1.2, foot: 0.9, w: 2.6 };
function roadRect(b, x0, y0, x1, y1) {
  quad(b, x0, y0, x1, y1, -0.05, COL.kerb);
  quad(b, x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, -0.045, COL.asphalt);
}
function campusRoad(b, arrows) {
  const { gap, foot, w } = ROAD;
  const i0 = BOUNDS.minX - gap, i1 = BOUNDS.maxX + gap, j0 = BOUNDS.minY - gap, j1 = BOUNDS.maxY + gap;   // inner edge
  // footpath ring
  for (const [a, c, e, f] of [[i0 - foot, j0 - foot, i1 + foot, j0], [i0 - foot, j1, i1 + foot, j1 + foot], [i0 - foot, j0, i0, j1], [i1, j0, i1 + foot, j1]]) quad(b, a, c, e, f, -0.048, COL.path);
  const o0 = i0 - foot, o1 = i1 + foot, p0 = j0 - foot, p1 = j1 + foot;   // road inner edge
  roadRect(b, o0 - w, p0 - w, o1 + w, p0);       // south
  roadRect(b, o0 - w, p1, o1 + w, p1 + w);       // north
  roadRect(b, o0 - w, p0 - w, o0, p1 + w);       // west
  roadRect(b, o1, p0 - w, o1 + w, p1 + w);       // east
  const cs = p0 - w / 2, cn = p1 + w / 2, cw = o0 - w / 2, ce = o1 + w / 2;
  for (let x = o0; x < o1; x += 1.6) { quad(b, x, cs - 0.04, x + 0.8, cs + 0.04, -0.04, COL.line); quad(b, x, cn - 0.04, x + 0.8, cn + 0.04, -0.04, COL.line); }
  for (let y = p0; y < p1; y += 1.6) { quad(b, cw - 0.04, y, cw + 0.04, y + 0.8, -0.04, COL.line); quad(b, ce - 0.04, y, ce + 0.04, y + 0.8, -0.04, COL.line); }
  for (let x = o0 + 4; x < o1 - 4; x += 9) arrows.push([x, cs - w / 4, Math.PI], [x + 4.5, cn + w / 4, 0]);
}
// Asphalt link from a drive / portico that sits at the edge of the site out to the campus road.
function toRoad(b, x0, y0, x1, y1) {
  const e = ROAD.gap + ROAD.foot, near = 3;
  if (x0 - BOUNDS.minX < near) roadRect(b, BOUNDS.minX - e - 0.1, y0 + 0.4, x0, y1 - 0.4);
  if (BOUNDS.maxX - x1 < near) roadRect(b, x1, y0 + 0.4, BOUNDS.maxX + e + 0.1, y1 - 0.4);
  if (y0 - BOUNDS.minY < near) roadRect(b, x0 + 0.4, BOUNDS.minY - e - 0.1, x1 - 0.4, y0);
  if (BOUNDS.maxY - y1 < near) roadRect(b, x0 + 0.4, y1, x1 - 0.4, BOUNDS.maxY + e + 0.1);
}

// ---- Parking area filled with the vehicles the admin asked for ---------------------------
// Bays are laid in rows across the area (1 unit = 2.5 m): cars and ambulances take a 1 x 2 bay,
// bikes and scooters a 0.36 x 0.8 bay in their own rows. Which bay gets which vehicle is shuffled
// with a seed from the area's id, so it stays the same between visits.
const CAR_COL = ['#f4f4f2', '#dfe2e7', '#c5c9d0', '#8d939c', '#1b1d22', '#1f3b7a', '#8c2a2a', '#e8e3d3'];
const TWO_COL = ['#1b1d22', '#8c2a2a', '#1f3b7a', '#d9dce1', '#2c6e49', '#c0392b'];
function seeded(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; }; }
function car(b, x, y, ang, colour, amb) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const B = (u0, v0, u1, v1, z0, z1, col) => {       // box in the bay's frame (u across, v along), axis-aligned when ang is 0 / 90°
    const P = (u, v) => [x + u * c - v * s, y + u * s + v * c];
    const a = P(u0, v0), d2 = P(u1, v1);
    box(b, Math.min(a[0], d2[0]), Math.min(a[1], d2[1]), Math.max(a[0], d2[0]), Math.max(a[1], d2[1]), z0, z1, col);
  };
  if (amb) {
    B(-0.36, -0.82, 0.36, 0.82, 0.06, 0.62, C('#fbfbf8'));
    B(-0.37, -0.1, 0.37, 0.1, 0.3, 0.4, C('#e5484d'));
    B(-0.3, 0.6, 0.3, 0.8, 0.62, 0.7, C('#2f80ff'));
    B(-0.32, 0.5, 0.32, 0.82, 0.36, 0.55, C('#26313d'));
  } else {
    B(-0.34, -0.78, 0.34, 0.78, 0.06, 0.3, C(colour));
    B(-0.3, -0.42, 0.3, 0.38, 0.3, 0.52, C('#26313d'));
    B(-0.28, -0.38, 0.28, 0.34, 0.52, 0.54, C(colour));
  }
  for (const [u, v] of [[-0.35, -0.5], [0.35, -0.5], [-0.35, 0.52], [0.35, 0.52]]) B(u - 0.03, v - 0.13, u + 0.03, v + 0.13, 0, 0.14, C('#111316'));
}
function twoWheeler(b, x, y, ang, colour, scooty) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const B = (u0, v0, u1, v1, z0, z1, col) => {
    const P = (u, v) => [x + u * c - v * s, y + u * s + v * c];
    const a = P(u0, v0), d2 = P(u1, v1);
    box(b, Math.min(a[0], d2[0]), Math.min(a[1], d2[1]), Math.max(a[0], d2[0]), Math.max(a[1], d2[1]), z0, z1, col);
  };
  B(-0.035, -0.34, 0.035, -0.18, 0, 0.13, C('#111316')); B(-0.035, 0.2, 0.035, 0.36, 0, 0.13, C('#111316'));   // wheels
  if (scooty) { B(-0.08, -0.26, 0.08, 0.16, 0.08, 0.24, C(colour)); B(-0.07, 0.16, 0.07, 0.26, 0.08, 0.36, C(colour)); }
  else { B(-0.06, -0.22, 0.06, 0.24, 0.1, 0.22, C(colour)); B(-0.05, -0.24, 0.05, 0.02, 0.22, 0.27, C('#1b1d22')); }
  B(-0.14, 0.24, 0.14, 0.27, 0.32, 0.35, C('#2a2d33'));                                                        // handlebar
}
function parkVehicles(b, o, m, veh = null) {
  const { x0, x1, y0, y1 } = o, w = x1 - x0, d = y1 - y0, horiz = w >= d;
  const L = horiz ? w : d, D = horiz ? d : w, rnd = seeded(String(o.name || '') + L.toFixed(2) + D.toFixed(2));
  const at = (u, v) => (horiz ? [x0 + u, y1 - v] : [x0 + v, y1 - u]);   // u along the long side, v across
  const ang = horiz ? 0 : Math.PI / 2;
  // rows across the area: car rows 2.0 deep, two-wheeler rows 0.9 deep, 0.25 aisle lines between
  const carPerRow = Math.max(1, Math.floor((L - 0.2) / 1.05)), twoPerRow = Math.max(1, Math.floor((L - 0.2) / 0.42));
  let big, small;
  if (m.type === 'car' || m.type === 'bike') {
    // Typed parking: fill about two thirds of the bays that fit, so it reads as a busy, real lot.
    const bike = m.type === 'bike', per = bike ? twoPerRow : carPerRow, rows = Math.max(1, Math.floor((D - 0.15) / (bike ? 1.2 : 2.9)));
    const n = Math.round(per * rows * 0.68);
    const list = Array.from({ length: n }, (_, i) => (bike ? (i % 3 === 2 ? 'scooty' : 'bike') : 'car'));
    big = bike ? [] : list; small = bike ? list : [];
    while (list.length < per * rows) list.push(null);   // the empty bays are still painted
  } else {
    big = [...Array(Math.round(m.car || 0)).fill('car'), ...Array(Math.round(m.ambulance || 0)).fill('amb')];
    small = [...Array(Math.round(m.bike || 0)).fill('bike'), ...Array(Math.round(m.scooty || 0)).fill('scooty')];
  }
  let v = 0.15;
  const line = (vv) => { const [ax, ay] = at(0.05, vv), [bx, by] = at(L - 0.05, vv + 0.04); quad(b, Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), -0.04, COL.line); };
  // bays first (all of them, so empty bays show as painted slots), then vehicles in shuffled bays
  const fill = (list, per, depth, gap, draw) => {
    const rows = Math.ceil(list.length / per); const bays = [];
    for (let r = 0; r < rows && v + depth <= D + 0.01; r++, v += depth + gap) {
      for (let i = 0; i < per; i++) bays.push([0.1 + (i + 0.5) * ((L - 0.2) / per), v + depth / 2]);
      for (let i = 0; i <= per; i++) { const u = 0.1 + i * ((L - 0.2) / per); const [ax, ay] = at(u - 0.02, v), [bx, by] = at(u + 0.02, v + depth * 0.85); quad(b, Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), -0.04, COL.line); }
      line(v + depth + gap / 2 - 0.02);
    }
    for (let i = bays.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [bays[i], bays[j]] = [bays[j], bays[i]]; }
    list.forEach((k, i) => { if (!bays[i] || !k) return; const [px, py] = at(...bays[i]); draw(k, px, py); });
  };
  // Realistic look: the vehicles are collected for the instanced models instead of being drawn as boxes.
  const flip = () => (rnd() < 0.5 ? 0 : Math.PI);
  fill(big, carPerRow, 2.0, 0.9, (k, px, py) => { const c = CAR_COL[Math.floor(rnd() * CAR_COL.length)]; if (veh) veh.push(k === 'amb' ? ['veh_ambulance', px, py, ang + flip(), '#ffffff'] : ['veh_car_sedan', px, py, ang + flip(), c]); else car(b, px, py, ang, c, k === 'amb'); });
  fill(small, twoPerRow, 0.85, 0.35, (k, px, py) => { const c = TWO_COL[Math.floor(rnd() * TWO_COL.length)]; if (veh) veh.push(['veh_scooter', px, py, ang + flip(), c]); else twoWheeler(b, px, py, ang, c, k === 'scooty'); });
}

export function buildOutdoor(floor, outside = false, realVehicles = false) {
  const b = buf(), roofs = buf(), labels = [], arrows = [], vehicles = realVehicles ? [] : null;
  ZB = 0;
  // Ramps drawn by the admin as walking paths get the same sloped deck, bands and rails as outdoor
  // ramps (lifted a little so they sit on a building's floor slab).
  const items = [...outdoor.filter((o) => o.floor === floor),
    ...walkRects.filter((w) => w.floor === floor && w.kind === 'ramp').map((w) => ({ ...w, kind: 'ramp', name: w.name || 'Ramp', lift: 0.02 }))];
  const M = 160;   // dark ground right out to the horizon
  // Ground round the whole site, then a paved apron under the building outline.
  quad(b, BOUNDS.minX - M, BOUNDS.minY - M, BOUNDS.maxX + M, BOUNDS.maxY + M, -0.1, COL.ground);
  campusRoad(b, arrows);
  // Inside each block's outline the ground is paved (no black holes where a wing has no plate).
  if (floor === 'G') for (const k of blocks) quad(b, k.x0, k.y0, k.x1, k.y1, -0.08, COL.pave);
  for (const p of plates.filter((x) => x.floor === floor)) quad(b, p.x0 - 0.8, p.y0 - 0.8, p.x1 + 0.8, p.y1 + 0.8, -0.07, COL.pave);
  // A walking path that runs where no floor plate is (i.e. outside the buildings) is outside road:
  // asphalt with a kerb, like the roads. Inside a block's outline it is an indoor corridor whose
  // floor plate is missing: paved, not a road.
  const inBlock = (x, y) => blocks.some((k) => x >= k.x0 - 0.05 && x <= k.x1 + 0.05 && y >= k.y0 - 0.05 && y <= k.y1 + 0.05);
  const onPlate = (x, y) => plates.some((p) => p.floor === floor && x >= p.x0 - 0.05 && x <= p.x1 + 0.05 && y >= p.y0 - 0.05 && y <= p.y1 + 0.05);
  let wi = 0;
  for (const w of walkRects.filter((x) => x.floor === floor && x.kind !== 'ramp')) {
    const pts = []; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 2; j++) pts.push([w.x0 + (w.x1 - w.x0) * i / 6, w.y0 + (w.y1 - w.y0) * j / 2]);
    if (pts.every(([x, y]) => onPlate(x, y))) continue;
    // each path gets its own hair of height, so two overlapping paths never fight for the pixel
    ZB = ((wi++ % 16) + 1) * 0.0002;
    if (pts.every(([x, y]) => inBlock(x, y))) { quad(b, w.x0 - 0.3, w.y0 - 0.3, w.x1 + 0.3, w.y1 + 0.3, -0.066, COL.pave); continue; }
    if (w.kind === 'outdoor') {   // a footpath: light paving with a kerb, under gardens and porticos
      quad(b, w.x0, w.y0, w.x1, w.y1, -0.062, COL.kerb);
      quad(b, w.x0 + 0.08, w.y0 + 0.08, w.x1 - 0.08, w.y1 - 0.08, -0.059, COL.path);
      continue;
    }
    quad(b, w.x0, w.y0, w.x1, w.y1, -0.047, COL.kerb);
    quad(b, w.x0 + 0.08, w.y0 + 0.08, w.x1 - 0.08, w.y1 - 0.08, -0.042, COL.asphalt);
  }
  ZB = 0;
  let zi = 0;
  for (const o of items) {
    const { x0, x1, y0, y1 } = o;
    ZB = ((zi++ % 20) + 1) * 0.00025;
    if ((o.kind === 'road' || o.kind === 'driveway') && o.pts) { curvedRoad(b, o.pts, o.width || 2.6, arrows); continue; } const w = x1 - x0, d = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const horiz = w >= d;
    switch (o.kind) {
      case 'gate': {
        // Campus gate: two pillars, a boom bar and a name board.
        const along = horiz;
        const p1 = along ? [x0, cy] : [cx, y0], p2 = along ? [x1, cy] : [cx, y1];
        for (const [px, py] of [p1, p2]) box(b, px - 0.22, py - 0.22, px + 0.22, py + 0.22, -0.05, 1.3, COL.pillar);
        if (along) box(b, x0 + 0.22, cy - 0.04, x1 - 0.22, cy + 0.04, 0.85, 0.93, C('#e5484d'));
        else box(b, cx - 0.04, y0 + 0.22, cx + 0.04, y1 - 0.22, 0.85, 0.93, C('#e5484d'));
        labels.push({ text: (o.name || 'GATE').toUpperCase(), color: '#ffffff', x: cx, y: cy, w: Math.min(4, Math.max(w, d) * 0.6), d: 0.6, rot: along ? 0 : Math.PI / 2, z: 0.05 });
        break;
      }
      case 'site': break;   // the campus boundary only widens the ring road (BOUNDS)
      case 'road':
      case 'driveway': {
        toRoad(b, x0, y0, x1, y1);
        quad(b, x0, y0, x1, y1, -0.045, COL.kerb);
        quad(b, x0 + 0.12, y0 + 0.12, x1 - 0.12, y1 - 0.12, -0.04, COL.asphalt);
        // dashed centre line and direction arrows along the drive
        if (horiz) { for (let x = x0 + 1; x < x1 - 1; x += 1.6) quad(b, x, cy - 0.04, x + 0.8, cy + 0.04, -0.035, COL.line); for (let x = x0 + 2.5; x < x1 - 2; x += 5) arrows.push([x, cy - d / 4, 0], [x + 2.5, cy + d / 4, Math.PI]); }
        else { for (let y = y0 + 1; y < y1 - 1; y += 1.6) quad(b, cx - 0.04, y, cx + 0.04, y + 0.8, -0.035, COL.line); }
        labels.push({ text: (o.name || 'DRIVE').toUpperCase(), color: '#ffffff', x: cx, y: cy, w: Math.min(6, w * 0.4), d: 0.7, rot: horiz ? 0 : Math.PI / 2 });
        break;
      }
      case 'lawn': {
        quad(b, x0, y0, x1, y1, -0.05, COL.lawn);
        break;
      }
      case 'courtyard': {
        quad(b, x0, y0, x1, y1, -0.05, COL.court);
        quad(b, cx - 0.4, y0, cx + 0.4, y1, -0.045, COL.path);
        quad(b, x0, cy - 0.4, x1, cy + 0.4, -0.045, COL.path);
        labels.push({ text: (o.name || 'COURTYARD').toUpperCase(), color: '#3f6b35', x: cx, y: cy + d * 0.3, w: Math.min(5, w * 0.4), d: 0.6, rot: 0 });
        break;
      }
      case 'path': {
        // Paved footpath with a kerb edge.
        quad(b, x0, y0, x1, y1, -0.045, COL.kerb);
        quad(b, x0 + 0.08, y0 + 0.08, x1 - 0.08, y1 - 0.08, -0.04, COL.path);
        break;
      }
      case 'shaft': {
        quad(b, x0, y0, x1, y1, -0.04, COL.grille);
        for (let x = x0 + 0.25; x < x1; x += 0.35) quad(b, x, y0 + 0.05, x + 0.06, y1 - 0.05, -0.035, COL.rail);
        break;
      }
      case 'ramp': {
        // Deck with anti-slip bands, rails on both sides and direction arrows.
        const n = Math.max(6, Math.round((horiz ? w : d) / 0.9));
        for (let i = 0; i < n; i++) {
          const t0 = i / n, t1 = (i + 1) / n, top = i % 2 ? COL.ramp : COL.yellow.clone().lerp(COL.ramp, 0.55);
          // the deck rises along the ramp (stays under the route ribbon at 0.14), so it reads as a slope, not a flat path
          const lf = o.lift || 0, h0 = lf + 0.02 + 0.08 * t0, h1 = lf + 0.02 + 0.08 * t1;
          if (horiz) box(b, x0 + w * t0, y0, x0 + w * t1, y1, -0.06, (h0 + h1) / 2, COL.kerb, top);
          else box(b, x0, y0 + d * t0, x1, y0 + d * t1, -0.06, (h0 + h1) / 2, COL.kerb, top);
        }
        const rl = (o.lift || 0) + 0.75;
        if (CINEMATIC && onIndoorRamp(floor, cx, cy)) {
          // Inside the building (walls and ceiling round it): just the ramp, with a handrail at hand height on each side.
          const hz = (o.lift || 0) + 0.06, L = horiz ? w : d;
          for (const side of [0, 1]) {
            const a0 = horiz ? (side ? y1 - 0.06 : y0 + 0.02) : (side ? x1 - 0.06 : x0 + 0.02);
            if (horiz) box(b, x0, a0, x1, a0 + 0.04, hz + 0.33, hz + 0.37, COL.rail); else box(b, a0, y0, a0 + 0.04, y1, hz + 0.33, hz + 0.37, COL.rail);
            for (let k = 0; k <= Math.round(L / 1.2); k++) {
              const t = Math.min(L - 0.03, Math.max(0.0, (k * L) / Math.round(L / 1.2) - 0.015));
              if (horiz) box(b, x0 + t, a0 + 0.01, x0 + t + 0.03, a0 + 0.03, hz, hz + 0.34, COL.rail); else box(b, a0 + 0.01, y0 + t, a0 + 0.03, y0 + t + 0.03, hz, hz + 0.34, COL.rail);
            }
          }
          if (horiz) for (let x = x1 - 1.4; x > x0 + 0.8; x -= 2.4) arrows.push([x, cy, Math.PI]);
          break;
        }
        if (horiz) { box(b, x0, y0, x1, y0 + 0.07, 0, rl, COL.rail); box(b, x0, y1 - 0.07, x1, y1, 0, rl, COL.rail); for (let x = x1 - 1.4; x > x0 + 0.8; x -= 2.4) arrows.push([x, cy, Math.PI]); }
        else { box(b, x0, y0, x0 + 0.07, y1, 0, rl, COL.rail); box(b, x1 - 0.07, y0, x1, y1, 0, rl, COL.rail); }
        labels.push({ text: 'RAMP', color: '#1b2a3c', x: cx + (horiz ? w * 0.3 : 0), y: cy, w: 1.6, d: Math.min(0.7, d * 0.5), rot: horiz ? 0 : Math.PI / 2, z: (o.lift || 0) + 0.25 });
        break;
      }
      case 'portico': {
        toRoad(b, x0, y0, x1, y1);
        // Paved drop-off (no canopy over it: the indoor map stays clean; the outside view draws the
        // real double-height portico of the main entrance).
        quad(b, x0, y0, x1, y1, -0.045, COL.pave);
        quad(b, x0 + 0.2, y0 + 0.2, x1 - 0.2, y1 - 0.2, -0.04, C('#e9e4d9'));
        break;
      }
      case 'parking': {
        quad(b, x0, y0, x1, y1, -0.045, COL.asphalt);
        const m = o.meta || {};
        if (m.type === 'car' || m.type === 'bike' || ['car', 'ambulance', 'bike', 'scooty'].some((k) => m[k] > 0)) { parkVehicles(b, o, m, vehicles); break; }
        if (horiz) for (let x = x0 + 0.1; x < x1; x += 1.05) quad(b, x, y0 + 0.1, x + 0.05, y0 + d * 0.45, -0.04, COL.line);
        labels.push({ text: 'PARKING', color: '#ffffff', x: cx, y: cy, w: Math.min(4, w * 0.5), d: 0.7, rot: horiz ? 0 : Math.PI / 2 });
        break;
      }
      default:
    }
  }
  ZB = 0;
  return { ground: geo(b), roofs: geo(roofs), labels, arrows, vehicles: vehicles || [] };
}

const MAT = {
  ground: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
  roof: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, transparent: true, opacity: 0.55, depthWrite: false }),
  arrow: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
};
// Realistic look: the ground's vertex colours pick grass, asphalt or paver textures in the shader.
if (REALISTIC) groundSurface(MAT.ground, [[COL.ground, 1], [COL.lawn, 1], [COL.court, 3], [COL.asphalt, 2], [COL.pave, 3], [COL.path, 3], [COL.ramp, 3]]);
const ARROW = (() => { const s = new THREE.Shape(); s.moveTo(0.45, 0); s.lineTo(-0.15, 0.28); s.lineTo(-0.05, 0); s.lineTo(-0.15, -0.28); s.closePath(); return new THREE.ShapeGeometry(s); })();

function Instances({ items, geometry, material, at }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !items.length) return;   // nothing drawn on this floor
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1);
    items.forEach((it, i) => { const [x, y, h, rot, k] = at(it); ref.current.setMatrixAt(i, m.compose(p.set(x, y, h), q.setFromAxisAngle(z, rot || 0), s.setScalar(k || 1))); });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [items, at]);
  if (!items.length) return null;
  return <instancedMesh frustumCulled={false} key={items.length} ref={ref} args={[geometry, material, items.length]} raycast={noRay} />;
}
const arrowAt = (a) => [a[0], a[1], -0.03, a[2], 1];

export function Outdoor({ floor, plain = false }) {
  const tier = useTier();
  const real = REALISTIC && tier === 'high';
  const o = useMemo(() => buildOutdoor(floor, false, real), [floor, real]);
  useEffect(() => () => { o.ground.dispose(); o.roofs.dispose(); }, [o]);
  return (
    <group raycast={noRay}>
      <mesh geometry={o.ground} material={MAT.ground} receiveShadow raycast={noRay} renderOrder={-4} />
      <mesh geometry={o.roofs} material={MAT.roof} raycast={noRay} renderOrder={4} />
      <Instances items={o.arrows} geometry={ARROW} material={MAT.arrow} at={arrowAt} />
      {real && <group visible={!plain}><OutdoorModels floor={floor} vehicles={o.vehicles} /></group>}{/* the top view is a clean plan: no trees, lamps or cars */}
      {o.labels.map((l, i) => (
        <mesh key={i} position={[l.x, l.y, l.z ?? -0.025]} rotation={[0, 0, l.rot]} raycast={noRay}>
          <planeGeometry args={[l.w, l.d]} />
          <meshBasicMaterial map={floorText(l.text, l.color, l.w, l.d)} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

// ---- Event pins ---------------------------------------------------------------
// A pulsing ring on the block plus a floating tag; tapping it opens the block.
function Pulse({ x, y, color }) {
  const ref = useRef();
  useFrame(({ clock }) => {
    const t = (clock.elapsedTime % 1.8) / 1.8;
    if (ref.current) { ref.current.scale.setScalar(0.6 + t * 1.6); ref.current.material.opacity = 0.65 * (1 - t); }
  });
  return (
    <mesh ref={ref} position={[x, y, 0.08]} raycast={noRay} renderOrder={20}>
      <ringGeometry args={[0.55, 0.8, 40]} />
      <meshBasicMaterial color={color} transparent depthTest={false} />
    </mesh>
  );
}
// Kept mounted and only hidden (off this floor, while walking a route, in the outdoor view):
// unmounting a drei <Html> throws React 19's removeChild error.
export function EventPins({ floor, events, kinds, onPick, hidden = false }) {
  const all = events.filter((e) => e.place && e.place.x != null);
  return all.map((e) => {
    const k = kinds(e), show = !hidden && e.place.floor === floor;
    return (
      <group key={e.id} visible={show}>
        <Pulse x={e.place.x} y={e.place.y} color={k.color} />
        <Html center position={[e.place.x, e.place.y, 1.9]} zIndexRange={[6, 4]} style={{ display: show ? 'block' : 'none' }}>
          <button type="button" className="evPin" style={{ '--ev': k.color }} onClick={() => onPick?.(e.place.id)}>
            <k.Icon size={14} aria-hidden="true" /> {e.title}
          </button>
        </Html>
      </group>
    );
  });
}
