// Hospital rooms drawn as real rooms: a department-tinted floor, low white walls,
// a glass front on the corridor side with an open doorway and a coloured lintel,
// and the name floating at wall height. All rooms of a floor are merged into a
// handful of meshes (floors+walls, glass, labels, pick plane), so a 130-room floor
// costs ~4 draw calls instead of ~400 and builds in a few milliseconds.
import React, { useMemo, useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { labelAtlas } from './textures.js';
import { walkwayGraph } from '../utils/routing.js';
import { REALISTIC, CINEMATIC } from './realistic/look.js';
import { floorWallSurface } from './realistic/surfaces.js';
import { useTier } from './realistic/tier.js';
import RealFurniture from './realistic/RealFurniture.jsx';
import { walkRects } from '../data/floors.js';

export const ROOM_WALL_H = 0.9;
export const CEIL_H = 1.44;             // indoor ceiling (cinematic look): 3.6 m clear (1 unit = 2.5 m)
export const WALL_T = 0.09;   // wall thickness
export const INSET = 0.05;    // gap to the neighbour's wall
export const DOOR_W = 0.85;
const LINTEL_H = 0.12;
export const CINE_FURN = new Set(['mainrec', 'counter', 'billing', 'pharmacy', 'waiting', 'dining']);
const noRay = () => null;
export const OPEN_RE = /waiting|holding area|resuscitation|billing counters|reception/i;   // open halls: no walls round them
// Cinematic look: billing / cash counters are a room behind a service counter: the counter is their front
// (no door), and a corridor drawn through the hall stays open between the counter rooms.
export const COUNTER_RE = /billing|cashier|cash counter/i;
export const isCounterRoom = (d) => CINEMATIC && !d.decor && d.categoryId !== 'stall' && COUNTER_RE.test(d.name || '');
export const isOpenHall = (d) => OPEN_RE.test(d.name || '') && !isCounterRoom(d);
// Rectangle minus rectangle, as up to four rectangles.
function cutRect(r, h) {
  if (h.x0 >= r.x1 || h.x1 <= r.x0 || h.y0 >= r.y1 || h.y1 <= r.y0) return [r];
  const out = [];
  if (h.y0 > r.y0) out.push({ x0: r.x0, x1: r.x1, y0: r.y0, y1: h.y0 });
  if (h.y1 < r.y1) out.push({ x0: r.x0, x1: r.x1, y0: h.y1, y1: r.y1 });
  const y0 = Math.max(r.y0, h.y0), y1 = Math.min(r.y1, h.y1);
  if (h.x0 > r.x0) out.push({ x0: r.x0, x1: h.x0, y0, y1 });
  if (h.x1 < r.x1) out.push({ x0: h.x1, x1: r.x1, y0, y1 });
  return out.filter((q) => q.x1 - q.x0 > 0.01 && q.y1 - q.y0 > 0.01);
}
// The counter rooms of a billing hall: the hall minus the corridors that run through it (each at least
// 0.9 x 0.9 units), every one with its counter on the hall's door side.
export function counterBooths(r) {
  let parts = [{ x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1 }];
  for (const w of walkRects) {
    if (w.floor !== r.d.floor || w.kind === 'outdoor') continue;
    const ox = Math.min(r.x1, w.x1) - Math.max(r.x0, w.x0), oy = Math.min(r.y1, w.y1) - Math.max(r.y0, w.y0);
    if (ox > 0.2 && oy > 0.2) parts = parts.flatMap((q) => cutRect(q, { x0: w.x0 - 0.04, x1: w.x1 + 0.04, y0: w.y0 - 0.04, y1: w.y1 + 0.04 }));
  }
  return parts.filter((q) => q.x1 - q.x0 >= 0.9 && q.y1 - q.y0 >= 0.9);
}
// Placeholder names left in the admin ("unnamed2", "not sure", "empty"): the room is drawn, but no sign or label carries them.
export const PLACEHOLDER_RE = /^\s*(unnamed|untitled|not sure|empty|tbd|n\/a)\s*\d*\s*$/i;

const col = new THREE.Color();
const tint = (hex, k) => col.set(hex).lerp(new THREE.Color('#ffffff'), k).clone();

// Append an axis-aligned box (centre, size) with one colour to the position/normal/colour arrays.
const FACES = [
  [[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
  [[-1, 0, 0], [[-1, 1, -1], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1]]],
  [[0, 1, 0], [[1, 1, -1], [-1, 1, -1], [-1, 1, 1], [1, 1, 1]]],
  [[0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
  [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
];   // no bottom face: never seen
function pushBox(b, cx, cy, cz, sx, sy, sz, c, top = null) {
  for (const [n, q] of FACES) {
    const cc = top && n[2] === 1 ? top : c;
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const v = q[k];
      b.pos.push(cx + (v[0] * sx) / 2, cy + (v[1] * sy) / 2, cz + (v[2] * sz) / 2);
      b.nor.push(...n); if (cc) b.col.push(cc.r, cc.g, cc.b);
    }
  }
}
function pushQuad(b, x0, y0, x1, y1, z, c) {
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]]) {
    b.pos.push(x, y, z); b.nor.push(0, 0, 1); if (c) b.col.push(c.r, c.g, c.b);
  }
}
const newBuf = () => ({ pos: [], nor: [], col: [], uv: [] });
function toGeo(b) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  if (b.nor.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  if (b.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  if (b.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.computeBoundingSphere();
  return g;
}

// Which wall has the door, and where along it.
export function doorSide(r) {
  if (!r.door) return null;
  const [dx, dy] = r.door;
  const d = [['S', Math.abs(dy - r.y0)], ['N', Math.abs(dy - r.y1)], ['W', Math.abs(dx - r.x0)], ['E', Math.abs(dx - r.x1)]].sort((a, b) => a[1] - b[1])[0][0];
  const t = d === 'S' || d === 'N' ? dx : dy;
  return { side: d, t };
}

// Wall along one side, split by the doorway: [from, to] pieces along the side's axis.
export function pieces(a, b, door) {
  if (door == null) return [[a, b]];
  const half = Math.min(DOOR_W, (b - a) * 0.5) / 2, t = Math.max(a + half, Math.min(b - half, door));
  return [[a, t - half], [t + half, b]].filter(([p, q]) => q - p > 0.04);
}

const FRAME = new THREE.Color('#5b6675'), LEAF = new THREE.Color('#c79a6b'), LEAF_TOP = new THREE.Color('#a87d52');

// One face of a door, facing `side` (+1 / -1 along the wall's normal axis). Atlas: left half a
// single leaf, right half a double door.
function pushDoorFace(b, horiz, at, a0, a1, z0, z1, side, dbl) {
  const u0 = dbl ? 0.5 : 0, u1 = dbl ? 1 : 0.5;
  // left-to-right as seen from that side (see buildDoorSigns for the derivation)
  const lr = horiz ? (side > 0 ? [a1, a0] : [a0, a1]) : (side > 0 ? [a0, a1] : [a1, a0]);
  const P = horiz
    ? [[lr[0], at, z0], [lr[1], at, z0], [lr[1], at, z1], [lr[0], at, z1]]
    : [[at, lr[0], z0], [at, lr[1], z0], [at, lr[1], z1], [at, lr[0], z1]];
  const n = horiz ? [0, side, 0] : [side, 0, 0];
  for (const k of [0, 1, 2, 0, 2, 3]) { b.pos.push(...P[k]); b.nor.push(...n); }
  b.uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
}

// Wood door texture: panelled leaf with a steel push plate and handle, kick plate at the foot.
let doorTex = null;
function woodDoorTexture() {
  if (doorTex) return doorTex;
  const W = 512, H = 512, cv = document.createElement('canvas'); cv.width = W * 2; cv.height = H * 2;   // drawn at 2x: crisp up close
  const g = cv.getContext('2d'); g.scale(2, 2);
  const leaf = (x, w, hinge) => {
    const grd = g.createLinearGradient(x, 0, x + w, 0); grd.addColorStop(0, '#8a5730'); grd.addColorStop(0.5, '#a86e3d'); grd.addColorStop(1, '#83522c');
    g.fillStyle = grd; g.fillRect(x, 0, w, H);
    g.globalAlpha = 0.22; g.strokeStyle = '#4a2c12';
    for (let i = 0; i < 26; i++) { const xx = x + 6 + ((i * 37) % (w - 12)); g.lineWidth = 1 + (i % 3); g.beginPath(); g.moveTo(xx, 0); g.bezierCurveTo(xx + 6, H * 0.3, xx - 6, H * 0.6, xx + 3, H); g.stroke(); }
    g.globalAlpha = 1;
    // two recessed panels
    for (const [y0, y1] of [[H * 0.08, H * 0.46], [H * 0.54, H * 0.86]]) {
      g.fillStyle = 'rgba(70,40,15,.2)'; g.fillRect(x + w * 0.16, y0, w * 0.68, y1 - y0);
      g.strokeStyle = 'rgba(40,22,8,.75)'; g.lineWidth = 2.5; g.strokeRect(x + w * 0.16, y0, w * 0.68, y1 - y0);                 // shadow side of the moulding
      g.strokeStyle = 'rgba(255,226,180,.55)'; g.lineWidth = 1.5; g.strokeRect(x + w * 0.16 + 3, y0 + 3, w * 0.68 - 6, y1 - y0 - 6);   // lit side
    }
    g.fillStyle = '#c9ced4'; g.fillRect(x + 6, H * 0.9, w - 12, H * 0.08);                  // kick plate
    const hx = hinge === 'l' ? x + w - w * 0.14 : x + w * 0.1;                                    // handle on the latch side
    g.fillStyle = '#d7dce2'; g.fillRect(hx, H * 0.4, w * 0.04, H * 0.16);
    g.fillStyle = '#eef1f4'; g.fillRect(hx - w * 0.03, H * 0.47, w * 0.1, H * 0.02);
    g.strokeStyle = '#4a2f16'; g.lineWidth = 4; g.strokeRect(x + 2, 2, w - 4, H - 4);
  };
  leaf(0, 256, 'l');                // single leaf
  leaf(256, 128, 'l'); leaf(384, 128, 'r');   // double door
  doorTex = new THREE.CanvasTexture(cv); doorTex.colorSpace = THREE.SRGBColorSpace; doorTex.anisotropy = 16;
  return doorTex;
}

// A stall / counter booth like the pharmacy Return Counter: dark-brown aluminium frame, cream
// panels below, clear glass above, a counter shelf and a service window on the door side, the door
// beside it, and the name on a sign over the front.
const STALL_FRAME = new THREE.Color('#3a2219'), STALL_PANEL = new THREE.Color('#efe6d4'), STALL_SHELF = new THREE.Color('#b98a5c');
function stallBooth(solid, glass, signs, r) {
  const { d, x0, x1, y0, y1 } = r, H = ROOM_WALL_H * 0.92, P = 0.42, F = 0.035, T = 0.05;
  pushQuad(solid, x0, y0, x1, y1, 0.015, new THREE.Color('#d9d2c4'));
  const ds = doorSide({ ...r, door: d.door }) || { side: 'S', t: (x0 + x1) / 2 };
  const sides = { S: { horiz: true, at: y0 + T / 2, a: x0, b: x1, out: -1 }, N: { horiz: true, at: y1 - T / 2, a: x0, b: x1, out: 1 },
    W: { horiz: false, at: x0 + T / 2, a: y0, b: y1, out: -1 }, E: { horiz: false, at: x1 - T / 2, a: y0, b: y1, out: 1 } };
  const box = (b, h, at, m, z, L, th, hz, c, top) => (h ? pushBox(b, m, at, z, L, th, hz, c, top) : pushBox(b, at, m, z, th, L, hz, c, top));
  for (const [k, sd] of Object.entries(sides)) {
    const front = k === ds.side, L = sd.b - sd.a, m = (sd.a + sd.b) / 2;
    const door = front ? Math.max(sd.a + 0.3, Math.min(sd.b - 0.3, ds.t)) : null;
    // panels below, glass above, split by the door (a full-height glass door in the frame)
    const parts = door == null ? [[sd.a, sd.b]] : [[sd.a, door - 0.25], [door + 0.25, sd.b]].filter(([p, q]) => q - p > 0.05);
    for (const [p, q] of parts) {
      box(solid, sd.horiz, sd.at, (p + q) / 2, P / 2, q - p, T, P, STALL_PANEL);
      box(glass, sd.horiz, sd.at, (p + q) / 2, (P + H) / 2, q - p, T * 0.5, H - P);
      for (const e of [p, q]) box(solid, sd.horiz, sd.at, e, H / 2, F, T * 1.3, H, STALL_FRAME);
      box(solid, sd.horiz, sd.at, (p + q) / 2, P, q - p, T * 1.3, F, STALL_FRAME);
      if (front) box(solid, sd.horiz, sd.at + sd.out * 0.09, (p + q) / 2, P + 0.012, q - p, 0.16, 0.024, STALL_SHELF);   // counter shelf
    }
    if (door != null) {
      box(glass, sd.horiz, sd.at, door, H * 0.42, 0.46, T * 0.4, H * 0.84);
      box(solid, sd.horiz, sd.at, door, H * 0.42, 0.46, T * 0.45, 0.02, STALL_FRAME);
    }
    box(solid, sd.horiz, sd.at, m, H - 0.03, L, T * 1.4, 0.06, STALL_FRAME);              // top rail
    if (front && !PLACEHOLDER_RE.test(d.name || '')) signs.push({ name: d.name || '', horiz: sd.horiz, at: sd.at + sd.out * (T * 0.7 + 0.012), t: m, out: sd.out, w: Math.min(1.3, Math.max(0.7, L * 0.7)) });
  }
}

// Billing counters (cinematic look): each counter room has walls on three sides and, on the hall's door
// side, a service counter instead of a door: a dark plinth, a pale fluted front, a rust-brown counter top
// reaching out over the hall, a glass screen with aluminium mullions and a transaction slot under it,
// and the coloured lintel with the name over the whole front.
const C_PLINTH = new THREE.Color('#2b2f35'), C_PANEL = new THREE.Color('#d8dce1'), C_RIB = new THREE.Color('#c2c8cf'),
  C_TOP = new THREE.Color('#a5532d'), C_ALU = new THREE.Color('#c9d0d8');
function counterRoom(solid, glass, signs, r, cat) {
  const { d } = r, H = ROOM_WALL_H, T = WALL_T, h2 = T / 2;
  const wall = new THREE.Color('#f4f1ea'), cap = wall.clone().multiplyScalar(0.86), lintel = tint(cat, 0).multiplyScalar(0.92);
  pushQuad(solid, r.x0, r.y0, r.x1, r.y1, 0.015, tint(cat, 0.62));            // the whole hall's floor, corridor included
  const ds = doorSide({ ...r, door: d.door }) || { side: 'S', t: (r.x0 + r.x1) / 2 };
  const box = (b, horiz, at, m, z, L, th, hz, c, top) => (horiz ? pushBox(b, m, at, z, L, th, hz, c, top) : pushBox(b, at, m, z, th, L, hz, c, top));
  const booths = counterBooths(r);
  r.booths = booths.map((q) => ({ ...q, side: ds.side }));
  for (const q of booths) {
    const sides = {
      S: { horiz: true, at: q.y0 + h2, a: q.x0, b: q.x1, out: -1 }, N: { horiz: true, at: q.y1 - h2, a: q.x0, b: q.x1, out: 1 },
      W: { horiz: false, at: q.x0 + h2, a: q.y0 + T, b: q.y1 - T, out: -1 }, E: { horiz: false, at: q.x1 - h2, a: q.y0 + T, b: q.y1 - T, out: 1 },
    };
    for (const [k, sd] of Object.entries(sides)) {
      const L = sd.b - sd.a, m = (sd.a + sd.b) / 2;
      if (L < 0.05) continue;
      if (k !== ds.side) { box(solid, sd.horiz, sd.at, m, H / 2, L, T, H, wall, cap); continue; }
      const P = 0.4, G0 = 0.5, G1 = H - LINTEL_H, o = sd.out;
      box(solid, sd.horiz, sd.at, m, 0.02, L, T * 1.4, 0.04, C_PLINTH);                                   // plinth
      box(solid, sd.horiz, sd.at, m, (0.04 + P) / 2, L, T * 1.4, P - 0.04, C_PANEL);                     // fluted front
      for (let t = sd.a + 0.06; t < sd.b - 0.04; t += 0.09) box(solid, sd.horiz, sd.at + o * (T * 0.7 + 0.004), t, (0.06 + P - 0.02) / 2, 0.014, 0.008, P - 0.08, C_RIB);
      box(solid, sd.horiz, sd.at + o * 0.08, m, P + 0.02, L, T * 1.4 + 0.18, 0.04, C_TOP);              // counter top, out over the hall
      box(glass, sd.horiz, sd.at, m, (G0 + G1) / 2, L, T * 0.35, G1 - G0);                                // glass screen
      box(solid, sd.horiz, sd.at, m, G0 - 0.008, L, T * 0.6, 0.016, C_ALU);                              // rail over the slot
      const nb = Math.max(1, Math.round(L / 0.62));
      for (let i = 0; i <= nb; i++) box(solid, sd.horiz, sd.at, sd.a + (L * i) / nb, (P + 0.04 + G1) / 2, 0.03, T * 0.7, G1 - P - 0.04, C_ALU);   // mullions
      box(solid, sd.horiz, sd.at, m, H - LINTEL_H / 2, L, T * 1.3, LINTEL_H, lintel);                    // lintel
      if (!PLACEHOLDER_RE.test(d.name || '')) signs.push({ name: d.name || '', horiz: sd.horiz, at: sd.at + o * (T * 0.65 + 0.012), t: m, out: o, w: Math.min(1.6, Math.max(0.7, L * 0.6)) });
    }
  }
}

export function buildRooms(stores, wallColor) {
  const solid = newBuf(), glass = newBuf(), pick = newBuf(), doorQ = newBuf(), owner = [], signs = [];
  const wall = new THREE.Color(wallColor), wallCap = new THREE.Color(wallColor).multiplyScalar(0.86);
  const rooms = stores.map((d) => {
    const x0 = d.x - d.w / 2 + INSET, x1 = d.x + d.w / 2 - INSET, y0 = d.y - d.d / 2 + INSET, y1 = d.y + d.d / 2 - INSET;
    return { d, x0, x1, y0, y1 };
  });
  rooms.forEach((r, idx) => {
    const { d, x0, x1, y0, y1 } = r;
    const cat = d.decor ? '#cfc9bd' : d.color || '#c9d3de';
    const cap = CINEMATIC && !d.decor ? tint(cat, 0).multiplyScalar(0.8) : wallCap;      // the wall tops, seen from above: the department's colour
    if (d.decor && !(CINEMATIC && d.door)) {
      // Staff / service areas: a plain low block, not a room you walk into.
      pushBox(solid, d.x, d.y, 0.2, x1 - x0, y1 - y0, 0.4, tint(cat, 0.1), tint(cat, 0.35));
      return;
    }
    if (isCounterRoom(d)) { counterRoom(solid, glass, signs, r, cat); pushQuad(pick, x0, y0, x1, y1, ROOM_WALL_H, null); owner.push(idx); return; }
    if (isOpenHall(d)) {
      // Waiting halls / holding areas are open to the corridor: tinted floor and a thin coloured edge, no walls.
      pushQuad(solid, x0, y0, x1, y1, 0.015, tint(cat, 0.62));
      const e = 0.06, ec = tint(cat, 0.15);
      pushQuad(solid, x0, y0, x1, y0 + e, 0.02, ec); pushQuad(solid, x0, y1 - e, x1, y1, 0.02, ec);
      pushQuad(solid, x0, y0, x0 + e, y1, 0.02, ec); pushQuad(solid, x1 - e, y0, x1, y1, 0.02, ec);
      pushQuad(pick, x0, y0, x1, y1, ROOM_WALL_H, null);
      owner.push(idx);
      return;
    }
    if (d.categoryId === 'stall') { stallBooth(solid, glass, signs, r); pushQuad(pick, x0, y0, x1, y1, ROOM_WALL_H, null); owner.push(idx); return; }
    pushQuad(solid, x0, y0, x1, y1, 0.015, tint(cat, CINEMATIC ? 0 : 0.5));
    const ds = doorSide({ ...r, door: d.door });
    const H = ROOM_WALL_H, T = WALL_T, h2 = T / 2;
    const lintel = tint(cat, -0.0).multiplyScalar(0.92);
    const sides = {
      S: { horiz: true, at: y0 + h2, a: x0, b: x1 },
      N: { horiz: true, at: y1 - h2, a: x0, b: x1 },
      W: { horiz: false, at: x0 + h2, a: y0 + T, b: y1 - T },
      E: { horiz: false, at: x1 - h2, a: y0 + T, b: y1 - T },
    };
    for (const [k, s] of Object.entries(sides)) {
      const front = ds && ds.side === k;
      for (const [p, q] of pieces(s.a, s.b, front ? ds.t : null)) {
        const m = (p + q) / 2, L = q - p;
        if (front && !d.decor) {
          // glass panels + a slim frame at the bottom (a staff / service room keeps a plain wall beside its door)
          if (s.horiz) { pushBox(glass, m, s.at, H / 2, L, T * 0.6, H - LINTEL_H); pushBox(solid, m, s.at, 0.04, L, T, 0.08, cap); }
          else { pushBox(glass, s.at, m, H / 2, T * 0.6, L, H - LINTEL_H); pushBox(solid, s.at, m, 0.04, T, L, 0.08, cap); }
        } else if (s.horiz) pushBox(solid, m, s.at, H / 2, L, T, H, wall, cap);
        else pushBox(solid, s.at, m, H / 2, T, L, H, wall, cap);
      }
      if (front) {
        // coloured lintel over the whole front, doorway included
        const L = s.b - s.a, m = (s.a + s.b) / 2;
        if (s.horiz) pushBox(solid, m, s.at, H - LINTEL_H / 2, L, T * 1.3, LINTEL_H, lintel);
        else pushBox(solid, s.at, m, H - LINTEL_H / 2, T * 1.3, L, LINTEL_H, lintel);
        // A real doorway: dark frame (two jambs), a door leaf standing open into the room,
        // and a small name plate on the corridor side above the opening.
        const half = Math.min(DOOR_W, L * 0.5) / 2, t = Math.max(s.a + half, Math.min(s.b - half, ds.t));
        const out = { S: -1, N: 1, W: -1, E: 1 }[k];                   // corridor side of this wall
        const inward = -out, jh = H - LINTEL_H, J = 0.05;
        for (const e of [t - half, t + half]) {
          if (s.horiz) pushBox(solid, e, s.at, jh / 2, J, T * 1.5, jh, FRAME);
          else pushBox(solid, s.at, e, jh / 2, T * 1.5, J, jh, FRAME);
        }
        // Wooden door closing the opening, clear glass transom above it (up to the lintel).
        const dw = half * 2 - J, dh = jh * 0.8;
        if (s.horiz) { pushBox(solid, t, s.at, dh / 2, dw, T * 0.45, dh, LEAF, LEAF_TOP); pushBox(glass, t, s.at, (dh + jh) / 2, dw, T * 0.4, jh - dh); pushBox(solid, t, s.at, dh + 0.008, dw, T * 0.7, 0.016, FRAME); }
        else { pushBox(solid, s.at, t, dh / 2, T * 0.45, dw, dh, LEAF, LEAF_TOP); pushBox(glass, s.at, t, (dh + jh) / 2, T * 0.4, dw, jh - dh); pushBox(solid, s.at, t, dh + 0.008, T * 0.7, dw, 0.016, FRAME); }
        const dbl = dw > 0.72;
        for (const side of [1, -1]) pushDoorFace(doorQ, s.horiz, s.at + side * (T * 0.225 + 0.003), t - dw / 2, t + dw / 2, 0, dh, side, dbl);
        if (!PLACEHOLDER_RE.test(d.name || '')) signs.push({ name: d.name || '', horiz: s.horiz, at: s.at + out * (T * 0.65 + 0.012), t, out, w: Math.min(1.1, Math.max(0.7, half * 2 + 0.25)) });
      }
    }
    pushQuad(pick, x0, y0, x1, y1, H, null);
    owner.push(idx);
  });
  return { solid: toGeo(solid), glass: toGeo(glass), pick: toGeo(pick), doors: toGeo(doorQ), owner, rooms, signs };
}

// Labels: the floor's room names in one atlas texture.
export function buildLabels(rooms) {
  const labelled = rooms.filter((r) => (!r.d.decor || r.d.name) && !PLACEHOLDER_RE.test(r.d.name || ''));
  const atlas = labelAtlas(labelled.map((r) => ({ name: r.d.name || '', sub: r.d.decor ? '' : r.d.subtitle || '', w: +((r.x1 - r.x0) * 0.94).toFixed(2), d: +((r.y1 - r.y0) * 0.94).toFixed(2) })));
  const lab = newBuf();
  labelled.forEach((r, i) => {
    const u = atlas.rects[i];
    if (!u) return;
    const walled = !isOpenHall(r.d) && !(r.d.decor && !(CINEMATIC && r.d.door));
    const z = walled ? ROOM_WALL_H + 0.03 : r.d.decor ? 0.42 : 0.03;   // open halls: name painted on the floor
    const k = z < 0.1 ? 0.3 : 0.47;   // floor-painted names in open halls are smaller, so they never fill a street-level view
    const w = (r.x1 - r.x0) * k, h = (r.y1 - r.y0) * k, cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
    pushQuad(lab, cx - w, cy - h, cx + w, cy + h, z, null);
    lab.uv.push(u.u0, u.v0, u.u1, u.v0, u.u1, u.v1, u.u0, u.v0, u.u1, u.v1, u.u0, u.v1);
  });
  return { geo: toGeo(lab), texture: atlas.texture };
}

// Door name plates: one small atlas, one plate per room, on the lintel above the door.
const SIGN_PX = [512, 72], SIGN_COLS = 4;
export function buildDoorSigns(signs) {
  if (!signs.length) return null;
  const rows = Math.ceil(signs.length / SIGN_COLS);
  const cv = document.createElement('canvas'); cv.width = SIGN_PX[0] * SIGN_COLS; cv.height = SIGN_PX[1] * rows;
  const g = cv.getContext('2d');
  const geo = newBuf();
  signs.forEach((sg, i) => {
    const cx = (i % SIGN_COLS) * SIGN_PX[0], cy = Math.floor(i / SIGN_COLS) * SIGN_PX[1];
    g.fillStyle = '#1f3b5c'; g.fillRect(cx, cy, SIGN_PX[0], SIGN_PX[1]);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 38; g.font = `700 ${fs}px Inter, system-ui, sans-serif`;
    while (fs > 18 && g.measureText(sg.name).width > SIGN_PX[0] - 28) { fs -= 2; g.font = `700 ${fs}px Inter, system-ui, sans-serif`; }
    g.fillText(sg.name, cx + SIGN_PX[0] / 2, cy + SIGN_PX[1] / 2 + 2, SIGN_PX[0] - 24);
    const u0 = cx / cv.width, u1 = (cx + SIGN_PX[0]) / cv.width, v1 = 1 - cy / cv.height, v0 = 1 - (cy + SIGN_PX[1]) / cv.height;
    // Vertical plate facing the corridor; reading left-to-right from the corridor side.
    const hw = sg.w / 2, z0 = ROOM_WALL_H - LINTEL_H - 0.01, z1 = z0 + sg.w * (SIGN_PX[1] / SIGN_PX[0]);
    let P;
    if (sg.horiz) { const y = sg.at, a = sg.out > 0 ? [sg.t + hw, sg.t - hw] : [sg.t - hw, sg.t + hw]; P = [[a[0], y, z0], [a[1], y, z0], [a[1], y, z1], [a[0], y, z1]]; geo.nor.push(...Array(6).fill([0, sg.out, 0]).flat()); }
    else { const x = sg.at, a = sg.out > 0 ? [sg.t - hw, sg.t + hw] : [sg.t + hw, sg.t - hw]; P = [[x, a[0], z0], [x, a[1], z0], [x, a[1], z1], [x, a[0], z1]]; geo.nor.push(...Array(6).fill([sg.out, 0, 0]).flat()); }
    for (const k of [0, 1, 2, 0, 2, 3]) geo.pos.push(...P[k]);
    geo.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true;
  return { geo: toGeo(geo), texture: tex };
}

// ---- Furniture -------------------------------------------------------------
// A few recognisable pieces per room, picked from the room name: counters at
// desks and cash counters, shelves in pharmacies, chair rows in waiting areas,
// beds in emergency and wards, a desk and couch in consulting rooms, a scanner in
// imaging, benches in labs. Every piece is a box, so the whole floor's furniture
// is ONE instanced mesh.
export const FURN = [
  ['mainrec', /^main reception$|^reception$/i],
  ['pharmacy', /^pharmacy$|pharmacy counter|optical store|gift|shop/i],
  ['counter', /registration|counter|billing|insurance|help you|admission|reception|enquiry|help desk|records|mrd|wheelchair desk|nurse station|ambulance desk|mlc desk|relations|collection|it help|security|social worker/i],
  ['dining', /food court|cafeteria|canteen|coffee|juice|bakery|ice cream/i],
  ['waiting', /waiting|lounge|play area|prayer|seating|conference|training/i],
  ['scanner', /x-ray|\bct\b|mri|ultrasound|doppler|mammo|dexa|fluoro|cath lab|nuclear|pet-ct|opg|echo|ecg|tmt/i],
  ['beds', /ward|icu|observation|resuscitation|recovery|day care|trauma|dressing|plaster|dialysis|\bot\b|procedure|injection|triage|decontam|labour|nicu|hdu|vaccination|phlebotomy/i],
  ['lab', /lab|patholog|biochem|haemat|microbio|blood bank|serology|cytology|molecular|histo|transfusion|sample|urine/i],
  ['consult', /^dr\.?\s|office|superintendent|physio|therapy|audiology|rehab|dietit|nutrition|education/i],
];
const FC = {
  wood: new THREE.Color('#c9a77c'), top: new THREE.Color('#efe7da'), dark: new THREE.Color('#2b3442'), chair: new THREE.Color('#4f6d8f'),
  bed: new THREE.Color('#b8c4d2'), sheet: new THREE.Color('#ffffff'), machine: new THREE.Color('#e9edf2'), shelf: new THREE.Color('#7fa7c9'),
  bench: new THREE.Color('#d7dde4'), couch: new THREE.Color('#6aa59a'), table: new THREE.Color('#e3d5bd'),
  white: new THREE.Color('#f3f2ee'), orange: new THREE.Color('#c9652e'), pillar: new THREE.Color('#dea36a'), logoA: new THREE.Color('#1f9d8a'), logoB: new THREE.Color('#e5484d'),
  marble: new THREE.Color('#d9c29a'), fluted: new THREE.Color('#f7f6f2'), saree: new THREE.Color('#7b1e3a'), sareeB: new THREE.Color('#c99a2e'), hair: new THREE.Color('#15110f'),
  blouse: new THREE.Color('#1f2a44'), monitor: new THREE.Color('#1b1f26'),
  scrub: new THREE.Color('#2a9d8f'), coat: new THREE.Color('#f5f7fa'), skin: new THREE.Color('#8d5a3c'), sign: new THREE.Color('#1f4e79'),
};

// Clear lines through open halls: every corridor centre line, plus the short link from each
// door to its nearest centre line, keeps an aisle so the route never runs over a chair.
export const AISLE = 0.36;
export const segDist = (p, [a, b]) => {
  const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2)) : 0;
  return Math.hypot(a[0] + t * (b[0] - a[0]) - p[0], a[1] + t * (b[1] - a[1]) - p[1]);
};
export function aisleLines(rooms, segs) {
  const lines = [...segs];
  for (const r of rooms) {
    const dr = r.d.door; if (!dr) continue;
    if (r.d.spur) { lines.push([dr, r.d.spur]); continue; }      // the router's own door link
    let best = null;
    for (const sg of segs) {
      const [a, b] = sg, L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      const t = L2 ? Math.max(0, Math.min(1, ((dr[0] - a[0]) * (b[0] - a[0]) + (dr[1] - a[1]) * (b[1] - a[1])) / L2)) : 0;
      const q = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], dd = Math.hypot(q[0] - dr[0], q[1] - dr[1]);
      if (!best || dd < best.d) best = { q, d: dd };
    }
    if (best && best.d < 1.3) lines.push([dr, best.q]);
  }
  return lines;
}

// Every edge of the routing graph (corridor centre lines and their joins).
export function graphEdges(floor) {
  const g = walkwayGraph(floor), out = [];
  for (const [u, list] of g.adj) for (const [v] of list) if (u < v) out.push([g.nodes.get(u), g.nodes.get(v)]);
  return out;
}

export function buildFurniture(rooms, segs = [], opts = {}) {
  const all = buildFurnitureRaw(rooms, opts);
  if (!segs.length) return all;
  const lines = aisleLines(rooms, segs);
  return all.filter(([x, y, , sx, sy]) => { const r = AISLE + Math.max(sx, sy) / 2; return !lines.some((l) => segDist([x, y], l) < r); });
}

function buildFurnitureRaw(rooms, opts = {}) {
  const out = [];   // [x, y, z(centre), sx, sy, sz, rot, colour]
  for (const r of rooms) {
    const d = r.d;
    if (d.decor || !d.door) continue;
    if (r.booths) {
      // Billing counters (cinematic look): a monitor on the counter at every window, a chair behind it.
      if (opts.only && !opts.only.has('billing')) continue;
      for (const q of r.booths) {
        const horiz = q.side === 'S' || q.side === 'N', L = horiz ? q.x1 - q.x0 : q.y1 - q.y0;
        const o = { S: [0, -1], N: [0, 1], W: [-1, 0], E: [1, 0] }[q.side], front = { S: q.y0, N: q.y1, W: q.x0, E: q.x1 }[q.side];
        const rot = Math.atan2(o[1], o[0]) - Math.PI / 2, nb = Math.max(1, Math.round(L / 0.62));
        for (let i = 0; i < nb; i++) {
          const t = (horiz ? q.x0 : q.y0) + (i + 0.5) * (L / nb);
          const at = (inward) => (horiz ? [t, front - o[1] * inward] : [front - o[0] * inward, t]);
          const [mx, my] = at(0.17), [cx, cy] = at(0.48);
          out.push([mx, my, 0.44 + 0.07, horiz ? 0.18 : 0.02, horiz ? 0.02 : 0.18, 0.13, 0, FC.monitor]);
          out.push([cx, cy, 0.085, 0.2, 0.2, 0.17, rot, FC.chair], [cx - o[0] * 0.09, cy - o[1] * 0.09, 0.27, horiz ? 0.2 : 0.04, horiz ? 0.04 : 0.2, 0.2, 0, FC.chair]);
        }
      }
      continue;
    }
    const type = FURN.find(([, re]) => re.test(d.name || ''))?.[0];
    if (!type || (opts.only && !opts.only.has(type))) continue;
    const ds = doorSide({ ...r, door: d.door });
    if (!ds) continue;
    // Room frame: b runs from the back wall (b=0) to the door wall (b=D); a runs across (-W/2..W/2).
    const horiz = ds.side === 'S' || ds.side === 'N';
    const W = (horiz ? r.x1 - r.x0 : r.y1 - r.y0) - 0.3, D = (horiz ? r.y1 - r.y0 : r.x1 - r.x0) - 0.3;
    if (W < 0.9 || D < 0.9) continue;
    const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
    const f = { S: [0, -1], N: [0, 1], W: [-1, 0], E: [1, 0] }[ds.side], rt = [f[1], -f[0]];
    const rot = Math.atan2(f[1], f[0]) - Math.PI / 2;     // local +y faces the door
    // a: across, b: from the back wall; sizes: across x deep x high; z0: height of the bottom
    const put = (a, b, sa, sb, h, c, z0 = 0) => {
      const bb = b - D / 2;   // centre-relative, + towards the door
      out.push([cx + rt[0] * a + f[0] * bb, cy + rt[1] * a + f[1] * bb, z0 + h / 2, sa, sb, h, rot, c]);
    };
    const doorA = (ds.t - (horiz ? cx : cy)) * (horiz ? rt[0] : rt[1]);   // where the doorway is, across
    const chair = (a, b, back = 1) => { put(a, b, 0.2, 0.2, 0.17, FC.chair); put(a, b - back * 0.09, 0.2, 0.04, 0.2, FC.chair, 0.17); };
    const n = (len, step) => Math.max(1, Math.floor(len / step));
    // A seated member of staff (body + head) facing the counter.
    const staff = (a, b, i) => { if (opts.people === false) return; put(a, b, 0.17, 0.12, 0.26, i % 2 ? FC.scrub : FC.coat, 0.17); put(a, b, 0.11, 0.11, 0.11, FC.skin, 0.45); };
    // Counter body: white front, orange top, cross logo near one end, pillars at both ends when there's room.
    const reception = (L, bc) => {
      // built from short sections, so a route aisle through the hall leaves a pass-through gap
      const kk = Math.max(1, Math.round(L / 0.4)), sl = L / kk;
      for (let i = 0; i < kk; i++) { const a = -L / 2 + (i + 0.5) * sl; put(a, bc, sl + 0.002, 0.26, 0.4, FC.white); put(a, bc, sl + 0.01, 0.32, 0.04, FC.orange, 0.4); }
      const la = -L / 2 + 0.22;
      put(la, bc + 0.135, 0.16, 0.01, 0.045, FC.logoA, 0.16); put(la, bc + 0.135, 0.045, 0.012, 0.16, FC.logoB, 0.105);
      if (W > L + 0.7) for (const k of [-1, 1]) put(k * (L / 2 + 0.2), bc, 0.15, 0.15, ROOM_WALL_H, FC.pillar);
    };
    // Rows of chairs on the public side, facing the counter.
    const queue = (b0, b1, L) => {
      for (let b = b0; b < b1; b += 0.34) for (let i = 0, k = n(L, 0.3); i < k; i++) {
        const a = -L / 2 + (i + 0.5) * (L / k);
        if (Math.abs(a - doorA) < 0.45 && b > D - 0.6) continue;
        chair(a, b, -1);
      }
    };
    // A receptionist standing behind the desk: saree (pleated lower part, pallu over the shoulder),
    // dark blouse, arms, head with a hair bun. ~1.6 m tall.
    const receptionist = (a, b) => {
      if (opts.people === false) return;
      put(a, b, 0.17, 0.12, 0.34, FC.saree);                          // lower saree
      put(a, b, 0.15, 0.1, 0.03, FC.sareeB, 0.08);                      // border band
      put(a, b, 0.14, 0.09, 0.2, FC.blouse, 0.34);                     // blouse / torso
      put(a + 0.04, b - 0.005, 0.07, 0.1, 0.22, FC.saree, 0.33);       // pallu over the shoulder
      for (const k of [-1, 1]) put(a + k * 0.09, b + 0.02, 0.035, 0.05, 0.17, FC.skin, 0.36);   // arms
      put(a, b, 0.024, 0.03, 0.03, FC.skin, 0.54);                      // neck
      put(a, b, 0.1, 0.1, 0.11, FC.skin, 0.57);                         // head
      put(a, b - 0.025, 0.105, 0.06, 0.08, FC.hair, 0.61);              // hair
      put(a, b - 0.075, 0.06, 0.05, 0.06, FC.hair, 0.58);               // bun
    };
    switch (type) {
      case 'mainrec': {
        // The main hall's reception (like Sri Ramakrishna's / PSG's): a long white fluted front
        // with a stone top, two monitors, receptionists standing behind, the name panel on the
        // back wall in warm marble.
        const L = Math.min(W * 0.9, 3.2), bc = D * 0.55;
        const kk = Math.max(1, Math.round(L / 0.4)), sl = L / kk;
        for (let i = 0; i < kk; i++) {
          const a = -L / 2 + (i + 0.5) * sl;
          put(a, bc, sl + 0.002, 0.3, 0.42, FC.fluted);
          for (let j = 0; j < 4; j++) put(a - sl / 2 + (j + 0.5) * (sl / 4), bc + 0.152, 0.012, 0.006, 0.4, FC.white, 0.01);   // fluting
          put(a, bc, sl + 0.01, 0.36, 0.035, FC.marble, 0.42);
        }
        put(0, 0.05, Math.min(W - 0.2, L + 0.6), 0.05, 0.5, FC.marble, 0.2);                  // marble back panel
        put(0, 0.08, Math.min(1.1, L * 0.45), 0.02, 0.1, FC.wood, 0.55);                      // "Reception" letters panel
        const m = Math.max(1, Math.min(3, Math.round(L / 1.1)));
        for (let i = 0; i < m; i++) {
          const a = -L / 2 + (i + 0.5) * (L / m);
          put(a + 0.12, bc - 0.05, 0.18, 0.02, 0.13, FC.monitor, 0.47);                       // monitor
          receptionist(a - 0.08, bc - 0.32);
        }
        break;
      }
      case 'counter': {
        // Reception style: white counter, warm orange top, a small cross logo on the front,
        // tan pillars at the ends, staff with monitors behind, chairs in front.
        const L = Math.min(W * 0.75, 2.4), bc = D * 0.55;
        reception(L, bc);
        const k = n(L, 0.7);
        for (let i = 0; i < k; i++) { const a = -L / 2 + (i + 0.5) * (L / k); put(a, bc - 0.02, 0.2, 0.04, 0.14, FC.dark, 0.44); chair(a, D * 0.3); staff(a, D * 0.33, i); }
        put(0, 0.06, Math.min(L, 1.4), 0.04, 0.32, FC.sign, 0.62);                  // token / department board on the back wall
        queue(bc + 0.42, D - 0.3, L);
        break;
      }
      case 'pharmacy': {
        const L = Math.min(W * 0.8, 2.6);
        reception(L, D * 0.6);
        for (let i = 0, k = n(L, 0.8); i < k; i++) { const a = -L / 2 + (i + 0.5) * (L / k); put(a, D * 0.6 - 0.02, 0.2, 0.04, 0.14, FC.dark, 0.44); staff(a, D * 0.42, i + 1); }
        queue(D * 0.6 + 0.42, D - 0.3, L);
        for (let i = 0; i < n(W, 0.9); i++) put(-W / 2 + (i + 0.5) * (W / n(W, 0.9)), 0.12, W / n(W, 0.9) - 0.06, 0.18, 0.72, FC.shelf);
        break;
      }
      case 'waiting': case 'dining': {
        const rows = Math.max(1, Math.min(4, Math.floor((D * 0.75) / 0.55))), cols = Math.max(1, Math.min(8, Math.floor((W - 0.2) / 0.3)));
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const a = -W / 2 + 0.25 + (i + 0.5) * ((W - 0.5) / cols), b = 0.3 + j * 0.55;
          if (Math.abs(a - doorA) < 0.5 && b > D - 0.7) continue;     // keep the doorway clear
          if (type === 'dining') { if (i % 2) continue; put(a + 0.15, b, 0.34, 0.34, 0.24, FC.table); chair(a - 0.07, b - 0.22, -1); chair(a + 0.37, b + 0.22, 1); } else chair(a, b);
        }
        break;
      }
      case 'beds': {
        const k = Math.max(1, Math.min(6, Math.floor(W / 0.7)));
        for (let i = 0; i < k; i++) {
          const a = -W / 2 + (i + 0.5) * (W / k);
          put(a, 0.5, 0.42, 0.88, 0.16, FC.bed, 0.06); put(a, 0.52, 0.38, 0.8, 0.05, FC.sheet, 0.22); put(a, 0.16, 0.3, 0.14, 0.06, FC.sheet, 0.27);
        }
        break;
      }
      case 'scanner': {
        put(0, 0.45, Math.min(0.9, W * 0.5), 0.5, 0.62, FC.machine); put(0, 0.45, Math.min(0.5, W * 0.3), 0.52, 0.32, FC.dark, 0.15);
        put(0, 1.05, 0.34, 0.95, 0.3, FC.bed); put(0, 1.05, 0.3, 0.9, 0.04, FC.sheet, 0.3);
        break;
      }
      case 'lab': {
        put(0, 0.17, W - 0.1, 0.3, 0.38, FC.bench); put(0, 0.17, W - 0.06, 0.34, 0.04, FC.top, 0.38);
        if (D > 1.6) { put(0, D * 0.55, Math.min(W * 0.6, 1.8), 0.4, 0.38, FC.bench); put(0, D * 0.55, Math.min(W * 0.6, 1.8) + 0.04, 0.44, 0.04, FC.top, 0.38); }
        break;
      }
      default: {   // consult / office
        const a = doorA > 0 ? -W * 0.18 : W * 0.18;
        put(a, D * 0.4, 0.62, 0.32, 0.3, FC.wood); put(a, D * 0.4, 0.66, 0.36, 0.03, FC.top, 0.3);
        chair(a, D * 0.4 - 0.32, -1); chair(a - 0.16, D * 0.4 + 0.32); chair(a + 0.16, D * 0.4 + 0.32);
        if (/^dr\.?\s/i.test(d.name)) put(-a * 1.6, 0.3, 0.36, 0.8, 0.22, FC.couch);
      }
    }
  }
  return out;
}

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const FURN_MAT = new THREE.MeshStandardMaterial({ roughness: 0.7 });
function Furniture({ rooms, floor, only = null, people = true }) {
  const items = useMemo(() => buildFurniture(rooms, floor ? graphEdges(floor) : [], { only, people }), [rooms, floor, only, people]);
  const ref = React.useRef();
  useEffect(() => {
    if (!ref.current || !items.length) return;   // nothing drawn on this floor
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1);
    items.forEach(([x, y, h, sx, sy, sz, rot, c], i) => {
      ref.current.setMatrixAt(i, m.compose(p.set(x, y, h), q.setFromAxisAngle(z, rot), s.set(sx, sy, sz)));
      ref.current.setColorAt(i, c);
    });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [items]);
  if (!items.length) return null;
  return <instancedMesh frustumCulled={false} key={items.length} ref={ref} args={[UNIT_BOX, FURN_MAT, items.length]} raycast={noRay} />;
}

// plan: the indoor top view of the cinematic look (medium 3D): the light box furniture instead of the models.
export default function HospitalRooms({ stores, destId, selectedId, onPick, late = true, noPick = false, plan = false }) {
  const tier = useTier();
  const wallColor = '#f4f1ea';
  const built = useMemo(() => buildRooms(stores, wallColor), [stores, wallColor]);
  useEffect(() => () => { for (const g of [built.solid, built.glass, built.pick, built.doors]) g.dispose(); }, [built]);
  const labels = useMemo(() => buildLabels(built.rooms), [built]);
  useEffect(() => () => { labels.geo.dispose(); labels.texture.dispose(); }, [labels]);
  const signs = useMemo(() => buildDoorSigns(built.signs), [built]);
  useEffect(() => () => { if (signs) { signs.geo.dispose(); signs.texture.dispose(); } }, [signs]);
  const mats = useMemo(() => ({
    solid: REALISTIC ? floorWallSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), { floorTint: CINEMATIC ? 0.85 : 0.42 }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
    glass: new THREE.MeshStandardMaterial({ color: '#bfe2f2', transparent: true, opacity: 0.38, roughness: 0.08, metalness: 0.1, depthWrite: false }),
    pick: new THREE.MeshBasicMaterial({ visible: false }),
    door: new THREE.MeshStandardMaterial({ map: woodDoorTexture(), roughness: 0.6 }),
  }), []);
  const byId = useMemo(() => new Map(built.rooms.map((r) => [r.d.id, r])), [built]);
  // Cinematic look: inside, under the ceiling, the names lying on the wall tops would float in mid-air
  // (the door signs name the rooms there).
  const labelRef = useRef();
  useFrame(({ camera }) => { if (CINEMATIC && labelRef.current) labelRef.current.visible = camera.position.z > CEIL_H - 0.02; });
  const roomAt = (e) => { const i = e.faceIndex == null ? -1 : built.owner[Math.floor(e.faceIndex / 2)]; return built.rooms[i]?.d; };
  return (
    <group>
      <mesh geometry={built.solid} material={mats.solid} castShadow receiveShadow raycast={noRay} />
      <mesh geometry={built.doors} material={mats.door} raycast={noRay} />
      <mesh geometry={built.glass} material={mats.glass} raycast={noRay} renderOrder={2} />
      <mesh ref={labelRef} geometry={labels.geo} raycast={noRay} renderOrder={3}>
        <meshBasicMaterial map={labels.texture} transparent depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
      </mesh>
      {signs && (
        <mesh geometry={signs.geo} raycast={noRay} renderOrder={1}>
          <meshBasicMaterial map={signs.texture} toneMapped={false} side={THREE.FrontSide} />
        </mesh>
      )}
      {late && (CINEMATIC
        // cinematic look: the public counters and seating only (reception desk, counters, billing, pharmacy, waiting
        // and dining halls), never anyone sitting at them
        ? (tier === 'high' && !plan ? <RealFurniture rooms={built.rooms} floor={stores[0]?.floor} only={CINE_FURN} people={false} /> : <Furniture rooms={built.rooms} floor={stores[0]?.floor} only={CINE_FURN} people={false} />)
        : (REALISTIC && tier === 'high' ? <RealFurniture rooms={built.rooms} floor={stores[0]?.floor} /> : <Furniture rooms={built.rooms} floor={stores[0]?.floor} />))}
      <mesh geometry={built.pick} material={mats.pick} raycast={noPick ? noRay : THREE.Mesh.prototype.raycast}
        onClick={(e) => { const d = roomAt(e); if (d) { e.stopPropagation(); onPick(d.id); } }}
        onPointerMove={(e) => { e.stopPropagation(); document.body.style.cursor = roomAt(e) ? 'pointer' : 'auto'; }}
        onPointerOut={() => { document.body.style.cursor = 'auto'; }} />
      {[...new Set([selectedId, destId])].map((id) => {
        const r = id && byId.get(id);
        if (!r) return null;
        const dest = id === destId;
        return (
          <group key={id} raycast={noRay}>
            <mesh position={[(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 0.03]}>
              <planeGeometry args={[r.x1 - r.x0 - 0.1, r.y1 - r.y0 - 0.1]} />
              <meshBasicMaterial color={dest ? '#e5484d' : '#2f80ff'} transparent opacity={CINEMATIC ? 0.12 : 0.28} depthWrite={false} />
            </mesh>
            {dest && r.d.door && !CINEMATIC && (   /* game look: the crisp target of DestPin marks the door instead */
              <mesh position={[r.d.door[0], r.d.door[1], CINEMATIC ? 0.03 : 0.06]} renderOrder={19}>
                <circleGeometry args={[0.32, 24]} /><meshBasicMaterial color="#e5484d" depthTest={CINEMATIC} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}
