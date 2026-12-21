// The walls of one floor as 2D segments (for the third-person camera's collision test) and the rooms'
// upper walls, built from the SAME rectangles HospitalRooms draws, so nothing moves: the map data stays
// the source of truth. Pure functions, no React.
import { OPEN_RE, WALL_T, INSET, DOOR_W, doorSide, pieces, ROOM_WALL_H, CEIL_H, isCounterRoom, counterBooths } from '../HospitalRooms.jsx';
import { outdoor as fixtures } from '../../data/floors.js';
import { ENTRY_H } from './perimeter.js';

export { CEIL_H };
// The entrance hall's gallery hangs at the admin's height, or just over the ceiling of the rooms beside it.
export const galleryElev = (meta) => Math.max(meta?.elev ?? 1.35, CEIL_H + 0.02);
// A photo board over the walking line (the founders' busts): its lower edge is at least 2.9 m up, so nobody
// walks into it and the camera passes underneath.
export const boardZ = (p) => Math.max(1.16, p.elev || 0.95);
export const DOOR_TOP = ROOM_WALL_H * 0.85;   // a doorway is lower than the wall: the camera ducks under its head

export const roomRect = (d) => ({ x0: d.x - d.w / 2 + INSET, x1: d.x + d.w / 2 - INSET, y0: d.y - d.d / 2 + INSET, y1: d.y + d.d / 2 - INSET });

// The four wall centre lines of a room, as HospitalRooms lays them out.
function sidesOf(r) {
  const h2 = WALL_T / 2, T = WALL_T;
  return {
    S: { horiz: true, at: r.y0 + h2, a: r.x0, b: r.x1 },
    N: { horiz: true, at: r.y1 - h2, a: r.x0, b: r.x1 },
    W: { horiz: false, at: r.x0 + h2, a: r.y0 + T, b: r.y1 - T },
    E: { horiz: false, at: r.x1 - h2, a: r.y0 + T, b: r.y1 - T },
  };
}
const seg = (s, p, q, door = false) => (s.horiz ? { ax: p, ay: s.at, bx: q, by: s.at, door, head: DOOR_TOP } : { ax: s.at, ay: p, bx: s.at, by: q, door, head: DOOR_TOP });
const rectSegs = (r) => [
  { ax: r.x0, ay: r.y0, bx: r.x1, by: r.y0 }, { ax: r.x1, ay: r.y0, bx: r.x1, by: r.y1 },
  { ax: r.x1, ay: r.y1, bx: r.x0, by: r.y1 }, { ax: r.x0, ay: r.y1, bx: r.x0, by: r.y0 },
];

export function halls(floor) {
  return fixtures.filter((o) => o.floor === floor && o.kind === 'balcony' && o.x1 > o.x0 && o.y1 > o.y0)
    .map((o) => ({ x0: o.x0, x1: o.x1, y0: o.y0, y1: o.y1, elev: galleryElev(o.meta), depth: Math.max(0.3, o.meta?.depth ?? 1.0), sides: String(o.meta?.sides ?? o.meta?.open ?? 'NSEW').toUpperCase() }));   // a new admin balcony has { open: 'S' } until its sides are ticked
}
const inside = (x, y, r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1;

// Collision segments: walls are solid, doorways are portals (the camera may pass, but low).
export function wallSegments(stores, floor) {
  const out = [];
  for (const d of stores) {
    if (!d.w || !d.d) continue;
    if (isCounterRoom(d)) { for (const q of counterBooths({ ...roomRect(d), d })) out.push(...rectSegs(q)); continue; }   // the counters are solid
    if (OPEN_RE.test(d.name || '')) continue;
    const r = roomRect(d);
    if (d.decor || d.categoryId === 'stall') { out.push(...rectSegs(r)); continue; }
    const ds = doorSide({ ...r, door: d.door });
    for (const [k, s] of Object.entries(sidesOf(r))) {
      const front = ds && ds.side === k;
      const parts = pieces(s.a, s.b, front ? ds.t : null);
      for (const [p, q] of parts) out.push(seg(s, p, q));
      if (front && parts.length) {
        const half = Math.min(DOOR_W, (s.b - s.a) * 0.5) / 2, t = Math.max(s.a + half, Math.min(s.b - half, ds.t));
        out.push(seg(s, t - half, t + half, true));
      }
    }
  }
  for (const o of fixtures) if (o.floor === floor && o.kind === 'wall' && o.x1 > o.x0 && o.y1 > o.y0) out.push(...rectSegs(o));
  for (const w of out) { w.len = Math.hypot(w.bx - w.ax, w.by - w.ay) || 1e-6; }
  return out;
}

// How far along P -> C (0..1) the camera can go before it meets a wall (kept `pad` units off it), and
// whether the line passes a doorway.
export function clearAlong(walls, px, py, cx, cy, pad = 0.12) {
  const dx = cx - px, dy = cy - py, L = Math.hypot(dx, dy);
  if (L < 1e-5) return { t: 1, door: false };
  const keep = (pad + WALL_T / 2) / L, reach = 1 + keep;
  let hit = Infinity, doorT = Infinity, head = Infinity;
  const doors = [];
  for (const w of walls) {
    const ex = w.bx - w.ax, ey = w.by - w.ay, den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((w.ax - px) * ey - (w.ay - py) * ex) / den;
    if (t <= 0 || t >= reach) continue;
    const u = ((w.ax - px) * dy - (w.ay - py) * dx) / den, slack = (WALL_T * 0.5 + 0.02) / w.len;
    if (u < -slack || u > 1 + slack) continue;
    if (w.door) { doorT = Math.min(doorT, t); doors.push([t, w.head ?? DOOR_TOP]); } else hit = Math.min(hit, t);
  }
  const lim = Math.min(hit, 1);
  for (const [t, h] of doors) if (t < lim) head = Math.min(head, h);       // the lowest door head the camera has to pass under
  return { t: hit === Infinity ? 1 : Math.max(0, Math.min(1, hit - keep)), door: doorT < lim, head: head === Infinity ? null : head };
}

// Keep a point `r` units off every wall (a camera beside a wall would cut into it with its near plane).
export function pushOff(walls, p, r = 0.14) {
  for (const w of walls) {
    if (w.door) continue;
    const ex = w.bx - w.ax, ey = w.by - w.ay;
    const t = Math.max(0, Math.min(1, ((p.x - w.ax) * ex + (p.y - w.ay) * ey) / (w.len * w.len)));
    const qx = w.ax + ex * t, qy = w.ay + ey * t, dx = p.x - qx, dy = p.y - qy, dd = Math.hypot(dx, dy), need = r + WALL_T / 2;
    if (dd < need && dd > 1e-5) { p.x = qx + (dx / dd) * need; p.y = qy + (dy / dd) * need; }
  }
  return p;
}

// Upper walls: every room wall carried on from the low wall's top to the ceiling (rooms inside a
// double-height hall stop under its gallery), doorways bridged (the doorway head is part of the wall).
export function pushBox(b, cx, cy, z0, sx, sy, z1) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2;
  const F = [
    [[1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]],
    [[-1, 0, 0], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]]],
    [[0, 1, 0], [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]]],
    [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
  ];
  for (const [n, q] of F) for (const k of [0, 1, 2, 0, 2, 3]) { b.pos.push(...q[k]); b.nor.push(...n); }
}
export function upperWalls(stores, floor) {
  const b = { pos: [], nor: [] }, hs = halls(floor);
  const topAt = (x, y) => { const h = hs.find((q) => inside(x, y, q)); return h ? h.elev : CEIL_H; };
  for (const d of stores) {
    if (!d.w || !d.d || d.categoryId === 'stall') continue;
    if (isCounterRoom(d)) {   // the wall over each counter room, from its lintel up to the ceiling
      for (const q of counterBooths({ ...roomRect(d), d })) {
        const t = topAt((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2), h2 = WALL_T / 2;
        pushBox(b, (q.x0 + q.x1) / 2, q.y0 + h2, ROOM_WALL_H, q.x1 - q.x0, WALL_T, t); pushBox(b, (q.x0 + q.x1) / 2, q.y1 - h2, ROOM_WALL_H, q.x1 - q.x0, WALL_T, t);
        pushBox(b, q.x0 + h2, (q.y0 + q.y1) / 2, ROOM_WALL_H, WALL_T, q.y1 - q.y0, t); pushBox(b, q.x1 - h2, (q.y0 + q.y1) / 2, ROOM_WALL_H, WALL_T, q.y1 - q.y0, t);
      }
      continue;
    }
    if (OPEN_RE.test(d.name || '')) continue;
    const r = roomRect(d), top = topAt(d.x, d.y);
    if (d.decor && !d.door) { pushBox(b, d.x, d.y, 0.4, r.x1 - r.x0, r.y1 - r.y0, top); continue; }
    for (const s of Object.values(sidesOf(r))) {
      const L = s.b - s.a, m = (s.a + s.b) / 2;
      if (L <= 0.02) continue;
      if (s.horiz) pushBox(b, m, s.at, ROOM_WALL_H, L, WALL_T, top);
      else pushBox(b, s.at, m, ROOM_WALL_H, WALL_T, L, top);
    }
  }
  for (const o of fixtures) {
    if (o.floor !== floor || o.kind !== 'wall' || !(o.x1 > o.x0 && o.y1 > o.y0)) continue;
    pushBox(b, (o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, ROOM_WALL_H, o.x1 - o.x0, o.y1 - o.y0, topAt((o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2));
  }
  return b;
}

// Rectangle r minus rectangle h, as up to four rectangles.
export function subtractRect(r, h) {
  if (h.x0 >= r.x1 || h.x1 <= r.x0 || h.y0 >= r.y1 || h.y1 <= r.y0) return [r];
  const out = [];
  if (h.y0 > r.y0) out.push({ x0: r.x0, x1: r.x1, y0: r.y0, y1: h.y0 });
  if (h.y1 < r.y1) out.push({ x0: r.x0, x1: r.x1, y0: h.y1, y1: r.y1 });
  const y0 = Math.max(r.y0, h.y0), y1 = Math.min(r.y1, h.y1);
  if (h.x0 > r.x0) out.push({ x0: r.x0, x1: h.x0, y0, y1 });
  if (h.x1 < r.x1) out.push({ x0: h.x1, x1: r.x1, y0, y1 });
  return out.filter((q) => q.x1 - q.x0 > 0.01 && q.y1 - q.y0 > 0.01);
}

// The outer walls as camera-collision segments: glass and masonry are solid, the sliding doors are portals
// (the camera may pass, under the door head). off: shift along the wall's outward normal (-0.08: inside the
// wall; +0.06: outside it, where the outdoor shell stands 12 cm proud of the plate edge).
export function perimeterSegments(runs, off = 0) {
  const out = [];
  for (const r of runs) {
    const ox = r.n[0] * off, oy = r.n[1] * off;
    const push = (s0, s1, door) => {
      if (s1 - s0 < 0.05) return;
      const a = [r.a[0] + ((r.c[0] - r.a[0]) * s0) / r.len + ox, r.a[1] + ((r.c[1] - r.a[1]) * s0) / r.len + oy];
      const b = [r.a[0] + ((r.c[0] - r.a[0]) * s1) / r.len + ox, r.a[1] + ((r.c[1] - r.a[1]) * s1) / r.len + oy];
      out.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], door, head: door ? ENTRY_H : null, len: s1 - s0 });
    };
    const doors = r.doors || r.open || [];
    let s = 0;
    for (const [a, b] of doors) { push(s, a, false); push(a, b, true); s = b; }
    push(s, r.len, false);
  }
  return out;
}
