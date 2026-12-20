// The third-person camera of the cinematic look, as pure functions (no React, no three.js): given where the
// guide stands and how the visitor turned the view, where may the camera be? It is the only thing that places
// the camera while following, dragging included, so nothing can carry it into a room, a lift or a counter.
import { graphEdges, buildFurniture, isOpenHall, CINE_FURN } from '../HospitalRooms.jsx';
import { lifts, stairs, photoPoints, outdoor } from '../../data/floors.js';
import { CEIL_H, halls, wallSegments, perimeterSegments, clearAlong, pushOff, boardZ, roomRect } from './walls.js';
import { perimeter, forecourt } from './perimeter.js';

// dist: normal distance behind him; turn: the distance while the view is turned away from straight behind (close
// to him, so it swings round inside the corridor); camZ: height; ahead: how far past him it looks.
export const CINE = { dist: 1.5, distMobile: 1.7, turn: 0.66, camZ: 1.0, lookZ: 0.48, ahead: 0.7, shoulder: 0.16, min: 0.6, max: 2.6 };
export const PITCH_MIN = -0.45, PITCH_MAX = 0.2;      // + lowers the camera, - raises it
const HEAD = 0.70;                                     // top of the guide's head
const TOP_Z = CEIL_H - 0.12;                           // the highest the camera goes indoors
const NEAR = 0.35;                                     // a doorway this close to the guide is open to the camera

const rect = (x0, y0, x1, y1, more) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]
  .map(([ax, ay, bx, by]) => ({ ax, ay, bx, by, len: Math.hypot(bx - ax, by - ay) || 1e-6, ...more }));
const crosses = (w, route) => {
  for (let i = 1; i < (route?.length || 0); i++) {
    const [px, py] = route[i - 1], [qx, qy] = route[i], ex = w.bx - w.ax, ey = w.by - w.ay, dx = qx - px, dy = qy - py;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((w.ax - px) * ey - (w.ay - py) * ex) / den, u = ((w.ax - px) * dy - (w.ay - py) * dx) / den;
    if (t >= -0.01 && t <= 1.01 && u >= -0.02 && u <= 1.02) return true;
  }
  return false;
};

// Everything the camera must stay clear of on a floor: room walls and doors, the buildings' outer walls, lifts,
// stairs, tall furniture in the open halls, the shrine, and what hangs low (gallery edges, photo boards).
//   top   the thing ends at this height (the camera passes over it)
//   pass  a doorway the guide walks through on this route; any other door is as solid as the wall
//   area  ignored while the guide is on it (climbing the stairs)
export function cameraWalls(stores, floor, route = null) {
  const runs = perimeter(floor, route);
  const out = [...wallSegments(stores || [], floor), ...perimeterSegments(runs, -0.08), ...perimeterSegments(runs, 0.06)];
  for (const w of out) if (w.door) w.pass = crosses(w, route);
  for (const l of lifts) if (l.floors.includes(floor)) out.push(...rect(l.x - 0.47, l.y - 0.47, l.x + 0.47, l.y + 0.47));
  for (const s of stairs) {
    if (s.floor !== floor) continue;
    const area = { x0: s.x - s.w / 2, x1: s.x + s.w / 2, y0: s.y - s.d / 2, y1: s.y + s.d / 2 };
    out.push(...rect(area.x0, area.y0, area.x1, area.y1, { top: 0.95, area }));
  }
  for (const p of photoPoints) {
    if (p.floor !== floor) continue;
    if (p.style === 'shrine') { const r = Math.max(0.2, p.w / 2); out.push(...rect(p.x - r, p.y - r, p.x + r, p.y + r, { top: 1.02 })); continue; }
    const c = Math.cos(p.rot), s = Math.sin(p.rot), h = p.w / 2 + 0.12;
    const seg = { ax: p.x - c * h, ay: p.y - s * h, bx: p.x + c * h, by: p.y + s * h, len: h * 2 };
    out.push(p.style === 'ledge' ? { ...seg, door: true, pass: true, head: boardZ(p) - 0.04 } : { ...seg, top: 1.5 });
  }
  for (const h of halls(floor)) {
    const D = h.depth, has = (k) => h.sides.includes(k);
    const x0 = has('W') ? h.x0 + D : h.x0, x1 = has('E') ? h.x1 - D : h.x1, y0 = has('S') ? h.y0 + D : h.y0, y1 = has('N') ? h.y1 - D : h.y1;
    out.push(...rect(x0, y0, x1, y1, { door: true, pass: true, head: h.elev - 0.23 }));       // under the gallery's edge beam
  }
  const open = (stores || []).filter((d) => d.w && d.d && isOpenHall(d)).map((d) => ({ d, ...roomRect(d) }));
  for (const [x, y, z, sx, sy, sz, rot] of buildFurniture(open, graphEdges(floor), { only: CINE_FURN, people: false })) {
    const top = z + sz / 2;
    if (top < 0.5) continue;                                                              // chairs, the counter itself
    const c = Math.cos(rot), s = Math.sin(rot), P = (u, v) => [x + c * u * sx / 2 - s * v * sy / 2, y + s * u * sx / 2 + c * v * sy / 2];
    const q = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)];
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; out.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], len: Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6, top }); }
  }
  for (const o of outdoor) if (o.floor === floor && o.kind === 'portico' && /main/i.test(o.name || '')) {
    for (const [x, y] of forecourt(o).pillars) out.push(...rect(x - 0.18, y - 0.18, x + 0.18, y + 0.18));
  }
  for (const o of outdoor) if (o.floor === floor && o.kind === 'arch') {                     // the arch's pillars, seen from the avenue
    const horiz = o.x1 - o.x0 >= o.y1 - o.y0;
    out.push(...(horiz ? [...rect(o.x0, o.y0, o.x0 + 0.5, o.y1), ...rect(o.x1 - 0.5, o.y0, o.x1, o.y1)] : [...rect(o.x0, o.y0, o.x1, o.y0 + 0.5), ...rect(o.x0, o.y1 - 0.5, o.x1, o.y1)]));
  }
  return out;
}

// The walls that matter round the guide right now, below camera height z.
export function nearWalls(walls, px, py, reach, z) {
  const out = [];
  for (const w of walls) {
    if (w.top != null && w.top + 0.06 < z) continue;
    if (w.area && px > w.area.x0 - 0.3 && px < w.area.x1 + 0.3 && py > w.area.y0 - 0.3 && py < w.area.y1 + 0.3) continue;
    const ex = w.bx - w.ax, ey = w.by - w.ay;
    const t = Math.max(0, Math.min(1, ((px - w.ax) * ex + (py - w.ay) * ey) / (w.len * w.len)));
    const d = Math.hypot(px - w.ax - ex * t, py - w.ay - ey * t);
    if (d > reach) continue;
    out.push(w.door && !w.pass && d > NEAR ? { ...w, door: false } : w);
  }
  return out;
}

const mix = (a, b, k) => a + (b - a) * k;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Where the camera goes for a wanted view. yaw: the direction it looks (radians), want: the wanted distance,
// pitch: PITCH_MIN..PITCH_MAX, base: the normal distance, indoors: stay under the ceiling, gz: the guide's height
// (ramps, stairs). keep (0..1): how far out of `want` the last frame was, and rate: how quickly it may ease back
// out (1 = at once); coming in is always immediate.
export function followPose({ walls, px, py, gz = 0, yaw, want, pitch = 0, base = CINE.dist, indoors = true, keep = null, rate = 1 }) {
  const dx = Math.cos(yaw), dy = Math.sin(yaw), sh = CINE.shoulder * Math.min(1, want / base);
  let z = CINE.camZ - 0.16 * clamp((base - want) / (base - CINE.turn), 0, 1) + Math.max(0, want - base) * 0.3 - pitch * Math.max(1, want) * 0.8;
  if (indoors) z = Math.min(z, TOP_Z);
  const near = walls?.length ? nearWalls(walls, px, py, want + 0.6, z) : [];
  // Look a little to both sides as well: turning towards a corner, the camera is already on its way in.
  let free = want, head = null;
  for (const a of [0, 0.2, -0.2, 0.42, -0.42]) {
    const c = Math.cos(yaw + a), s = Math.sin(yaw + a);
    const hit = clearAlong(near, px, py, px - c * want + s * sh, py - s * want - c * sh);
    free = Math.min(free, hit.t * want + Math.abs(a) * 0.55);
    if (!a) head = hit.head;
  }
  const k0 = free / want, k = keep == null || k0 < keep ? k0 : mix(keep, k0, rate);
  const full = { x: px - dx * want + dy * sh, y: py - dy * want - dx * sh };
  const p = { x: mix(px, full.x, k), y: mix(py, full.y, k) };
  if (near.length) {
    const q = pushOff(near, pushOff(near, { ...p }, 0.13), 0.13);                          // off a wall beside it ...
    const L = Math.hypot(q.x - px, q.y - py) || 1e-6;
    if (clearAlong(near, px, py, q.x, q.y, 0.02).t >= 1 || L < 0.05) { p.x = q.x; p.y = q.y; }  // ... but never through another
  }
  const d = Math.hypot(p.x - px, p.y - py);
  // No room behind him: rise and look down over him instead of pressing into his back.
  const up = clamp((0.58 - d) / 0.34, 0, 1);
  z = mix(z, Math.max(z, TOP_Z), up);
  if (head != null && up < 1) z = Math.min(z, Math.max(head - 0.08, up > 0 ? HEAD + 0.2 : 0));
  const look = Math.min(1, d / base);
  return {
    x: p.x, y: p.y, z: Math.max(z, 0.3) + gz, k, dist: d, up,
    tx: px + dx * CINE.ahead * look + dy * sh * 0.5 * look, ty: py + dy * CINE.ahead * look - dx * sh * 0.5 * look,
    tz: mix(0.55, CINE.lookZ, look) + gz,
  };
}
