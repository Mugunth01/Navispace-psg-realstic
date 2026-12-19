// The buildings' outer walls, from the floor plates (the admin's building footprints): every plate edge
// that faces the outside (not buried in a neighbouring plate) is a wall, with openings wherever people can
// actually walk through it: a corridor running out through the edge, a walking line (corridors, roads,
// their links) crossing it, an entrance start point on it, or the current route crossing it. Pure
// functions: the indoor walls, the outdoor shell and the camera all use the same runs and openings.
import { plates, walkRects, walkwaySegments, anchorPlaces } from '../../data/floors.js';

const G = 0.12;            // plates closer than this count as joined (the admin's plates rarely meet exactly)
const STEP = 0.2;          // sampling step along an edge
export const ENTRY_W = 2.0; // a walking line through a wall opens 2 units (5 m): a double door with its frame

const platesOf = (floor) => plates.filter((p) => p.floor === floor && p.x1 - p.x0 > 0.3 && p.y1 - p.y0 > 0.3);

// Outside-facing stretches of every plate edge on the floor: [{ a, c, n, len }], n points outward.
export function perimeterRuns(floor) {
  const P = platesOf(floor), runs = [];
  const covered = (x, y, self) => P.some((q) => q !== self && x > q.x0 - G && x < q.x1 + G && y > q.y0 - G && y < q.y1 + G);
  for (const p of P) {
    const edges = [
      { a: [p.x0, p.y0], c: [p.x1, p.y0], n: [0, -1] }, { a: [p.x1, p.y1], c: [p.x0, p.y1], n: [0, 1] },
      { a: [p.x0, p.y1], c: [p.x0, p.y0], n: [-1, 0] }, { a: [p.x1, p.y0], c: [p.x1, p.y1], n: [1, 0] },
    ];
    for (const e of edges) {
      const L = Math.hypot(e.c[0] - e.a[0], e.c[1] - e.a[1]), n = Math.max(1, Math.ceil(L / STEP));
      const at = (t) => [e.a[0] + (e.c[0] - e.a[0]) * t, e.a[1] + (e.c[1] - e.a[1]) * t];
      let start = null;
      const flush = (t1) => { if (start != null && (t1 - start) * L > 0.15) runs.push({ a: at(start), c: at(t1), n: e.n, len: (t1 - start) * L }); start = null; };
      for (let i = 0; i < n; i++) {
        const m = at((i + 0.5) / n), out = [m[0] + e.n[0] * (G + 0.06), m[1] + e.n[1] * (G + 0.06)];
        if (covered(out[0], out[1], p)) flush(i / n); else if (start == null) start = i / n;
      }
      flush(1);
    }
  }
  return runs;
}

// Crossing of segment p->q with the run's line, as a distance along the run (or null).
function crossAt(run, p, q) {
  const dx = run.c[0] - run.a[0], dy = run.c[1] - run.a[1], ex = q[0] - p[0], ey = q[1] - p[1];
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((p[0] - run.a[0]) * ey - (p[1] - run.a[1]) * ex) / den, u = ((p[0] - run.a[0]) * dy - (p[1] - run.a[1]) * dx) / den;
  if (u < -0.01 || u > 1.01 || t < -0.05 || t > 1.05) return null;
  return t * run.len;
}

// Openings of one run, as [s0, s1] distances along it, merged and clipped.
export function openingsOf(run, floor, route = null) {
  const dir = [(run.c[0] - run.a[0]) / run.len, (run.c[1] - run.a[1]) / run.len];
  const along = (x, y) => (x - run.a[0]) * dir[0] + (y - run.a[1]) * dir[1];
  const across = (x, y) => (x - run.a[0]) * run.n[0] + (y - run.a[1]) * run.n[1];
  const iv = [];
  const add = (s0, s1) => { const a = Math.max(0, s0), b = Math.min(run.len, s1); if (b - a > 0.3) iv.push([a, b]); };
  const lineCross = (p, q) => { const s = crossAt(run, p, q); if (s != null) add(s - ENTRY_W / 2, s + ENTRY_W / 2); };
  // a corridor that runs out through the edge (it reaches both sides of it)
  for (const w of walkRects) {
    if (w.floor !== floor) continue;
    const cs = [[w.x0, w.y0], [w.x1, w.y0], [w.x1, w.y1], [w.x0, w.y1]];
    const ac = cs.map(([x, y]) => across(x, y)), al = cs.map(([x, y]) => along(x, y));
    if (Math.min(...ac) < -0.2 && Math.max(...ac) > 0.2) add(Math.min(...al) + 0.04, Math.max(...al) - 0.04);
  }
  for (const [p, q] of walkwaySegments(floor)) lineCross(p, q);
  // start points: an entrance on (or just off) the wall, and any start point's link to the walking lines
  for (const a of anchorPlaces) {
    if (a.floor !== floor) continue;
    if (a.door && Math.hypot(a.door[0] - a.x, a.door[1] - a.y) > 0.02) lineCross([a.x, a.y], a.door);
    if (a.kind !== 'entrance') continue;
    const s = along(a.x, a.y), d = across(a.x, a.y);
    if (Math.abs(d) < 1.4 && s > -0.5 && s < run.len + 0.5) add(s - ENTRY_W / 2, s + ENTRY_W / 2);
  }
  if (route) for (let i = 1; i < route.length; i++) lineCross(route[i - 1], route[i]);
  iv.sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of iv) { const last = out[out.length - 1]; if (last && a <= last[1] + 0.25) last[1] = Math.max(last[1], b); else out.push([a, b]); }
  // stubs of wall shorter than 0.3 next to an end are not worth keeping
  if (out.length && out[0][0] < 0.3) out[0][0] = 0;
  if (out.length && run.len - out[out.length - 1][1] < 0.3) out[out.length - 1][1] = run.len;
  return out;
}

// Every outer wall of the floor with its openings: [{ a, c, n, len, open: [[s0, s1]…] }].
export function perimeter(floor, route = null) {
  return perimeterRuns(floor).map((r) => ({ ...r, open: openingsOf(r, floor, route) }));
}

// Point at distance s along a run.
export const runAt = (r, s) => [r.a[0] + ((r.c[0] - r.a[0]) * s) / r.len, r.a[1] + ((r.c[1] - r.a[1]) * s) / r.len];

// Solid stretches of a run between its openings.
export function solidsOf(r) {
  const out = []; let s = 0;
  for (const [a, b] of r.open) { if (a - s > 0.02) out.push([s, a]); s = b; }
  if (r.len - s > 0.02) out.push([s, r.len]);
  return out;
}
