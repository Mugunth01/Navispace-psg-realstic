// The buildings' outer walls, from the floor plates (the admin's building footprints): every plate edge
// that faces the outside (not buried in a neighbouring plate) is a wall, with openings wherever people can
// actually walk through it: a corridor running out through the edge, a walking line (corridors, roads,
// their links) crossing it, an entrance start point on it, or the current route crossing it.
//
// Every opening is a glass entrance: sliding doors where the walking line (or the route) crosses, fixed
// glass either side, and, where a portico stands against the building, a glass front along it. Pure
// functions: the indoor walls, the glass entrances, the outdoor shell and the camera all use the same
// runs, doors and glass, so inside and outside always match.
import { plates, footprint, walkRects, walkwaySegments, anchorPlaces, outdoor, layoutVersion } from '../../data/floors.js';

const G = 0.12;            // plates closer than this count as joined (the admin's plates rarely meet exactly)
const STEP = 0.2;          // sampling step along an edge
export const ENTRY_W = 2.0; // a walking line through a wall opens 2 units (5 m)
export const ENTRY_H = 0.96; // door head: 2.4 m clear
export const DOOR_W = 1.4;   // a pair of sliding leaves, 3.5 m clear when open
export const SIDE = 0.45;    // fixed glass beside an opening (the leaves slide behind it)

const platesOf = (floor) => footprint(floor).filter((p) => p.x1 - p.x0 > 0.3 && p.y1 - p.y0 > 0.3);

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

const isDoorway = (a) => a.kind === 'entry' || a.kind === 'exit';   // anchor kinds of entrance / exit start points
function segDist(p, a, c) {
  const dx = c[0] - a[0], dy = c[1] - a[1], L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

// Where people cross the run: route crossings first (that is where the guide walks), then walking lines
// and start points' links, then entrance start points standing on (or just off) this wall (each one
// belongs to the one wall nearest it: `mine`).
function crossings(run, floor, route, mine = null) {
  const dir = [(run.c[0] - run.a[0]) / run.len, (run.c[1] - run.a[1]) / run.len];
  const along = (x, y) => (x - run.a[0]) * dir[0] + (y - run.a[1]) * dir[1];
  const across = (x, y) => (x - run.a[0]) * run.n[0] + (y - run.a[1]) * run.n[1];
  const byRoute = [], byLine = [], byAnchor = [];
  if (route) for (let i = 1; i < route.length; i++) { const s = crossAt(run, route[i - 1], route[i]); if (s != null) byRoute.push(s); }
  for (const [p, q] of walkwaySegments(floor)) { const s = crossAt(run, p, q); if (s != null) byLine.push(s); }
  for (const a of anchorPlaces) {
    if (a.floor !== floor) continue;
    if (a.door && Math.hypot(a.door[0] - a.x, a.door[1] - a.y) > 0.02) { const s = crossAt(run, [a.x, a.y], a.door); if (s != null) byLine.push(s); }
    if (!isDoorway(a) || (mine && !mine.includes(a))) continue;
    const s = along(a.x, a.y), d = across(a.x, a.y);
    if (Math.abs(d) < 1.4 && s > -0.5 && s < run.len + 0.5) byAnchor.push(Math.max(0, Math.min(run.len, s)));
  }
  return { byRoute, byLine, byAnchor, along, across };
}

function merge(iv, gap = 0.25) {
  iv.sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of iv) { const last = out[out.length - 1]; if (last && a <= last[1] + gap) last[1] = Math.max(last[1], b); else out.push([a, b]); }
  return out;
}

// Openings of one run, as [s0, s1] distances along it, merged and clipped.
export function openingsOf(run, floor, route = null, mine = null) {
  const iv = [];
  const add = (s0, s1) => { const a = Math.max(0, s0), b = Math.min(run.len, s1); if (b - a > 0.3) iv.push([a, b]); };
  const { byRoute, byLine, byAnchor, along, across } = crossings(run, floor, route, mine);
  // a corridor that runs out through the edge (it reaches well past it: a corridor drawn a few cm wider
  // than its building is not a way out)
  for (const w of walkRects) {
    if (w.floor !== floor) continue;
    const cs = [[w.x0, w.y0], [w.x1, w.y0], [w.x1, w.y1], [w.x0, w.y1]];
    const ac = cs.map(([x, y]) => across(x, y)), al = cs.map(([x, y]) => along(x, y));
    if (Math.min(...ac) < -0.2 && Math.max(...ac) > 0.6) add(Math.min(...al) + 0.04, Math.max(...al) - 0.04);
  }
  for (const s of [...byLine, ...byRoute, ...byAnchor]) add(s - ENTRY_W / 2, s + ENTRY_W / 2);
  const out = merge(iv);
  // stubs of wall shorter than 0.3 next to an end are not worth keeping
  if (out.length && out[0][0] < 0.3) out[0][0] = 0;
  if (out.length && run.len - out[out.length - 1][1] < 0.3) out[out.length - 1][1] = run.len;
  return out;
}

// Sliding doors in each opening, as [d0, d1] along the run: centred where the route crosses (the guide
// walks through the middle of the doors), else where a walking line crosses nearest the middle, else at
// an entrance start point, else in the middle. Crossings closer together than a door share it.
export function doorsOf(run, open, floor, route = null, mine = null) {
  const { byRoute, byLine, byAnchor } = crossings(run, floor, route, mine);
  const doors = [];
  for (const [o0, o1] of open) {
    const inside = (s) => s >= o0 - 0.05 && s <= o1 + 0.05;
    const mid = (o0 + o1) / 2;
    let cs = byRoute.filter(inside);
    if (!cs.length) { const w = byLine.filter(inside).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)); cs = w.length ? w : byAnchor.filter(inside); }
    if (!cs.length) cs = [mid];
    cs.sort((a, b) => a - b);
    const groups = [];
    for (const s of cs) { const g = groups[groups.length - 1]; if (g && s - g[0] <= DOOR_W - 0.3) g[1] = s; else groups.push([s, s]); }
    for (const [a, b] of groups) {
      const w = Math.min(DOOR_W, o1 - o0), c = Math.max(o0 + w / 2, Math.min(o1 - w / 2, (a + b) / 2));
      const d = [Math.max(0, c - w / 2), Math.min(run.len, c + w / 2)];
      const last = doors[doors.length - 1];
      if (last && d[0] < last[1] + 0.1) continue;      // never two doors on top of each other
      doors.push(d);
    }
  }
  return doors;
}

// Glass along the run: every opening with fixed glass each side, and the run's stretch along a portico
// that stands against the building (a glass front onto the covered forecourt).
export function glassOf(run, open, floor) {
  const dir = [(run.c[0] - run.a[0]) / run.len, (run.c[1] - run.a[1]) / run.len];
  const along = (x, y) => (x - run.a[0]) * dir[0] + (y - run.a[1]) * dir[1];
  const across = (x, y) => (x - run.a[0]) * run.n[0] + (y - run.a[1]) * run.n[1];
  const iv = open.map(([a, b]) => [a - SIDE, b + SIDE]);
  for (const o of outdoor) {
    if (o.floor !== floor || o.kind !== 'portico' || !(o.x1 > o.x0 && o.y1 > o.y0)) continue;
    const cs = [[o.x0, o.y0], [o.x1, o.y0], [o.x1, o.y1], [o.x0, o.y1]];
    const ac = cs.map(([x, y]) => across(x, y)), al = cs.map(([x, y]) => along(x, y));
    if (Math.max(...ac) > 0.3 && Math.min(...ac) < 0.3) iv.push([Math.min(...al), Math.max(...al)]);
  }
  const out = merge(iv.map(([a, b]) => [Math.max(0, a), Math.min(run.len, b)]).filter(([a, b]) => b - a > 0.05), 0.3);
  if (out.length && out[0][0] < 0.4) out[0][0] = 0;
  if (out.length && run.len - out[out.length - 1][1] < 0.4) out[out.length - 1][1] = run.len;
  return out;
}

// Every outer wall of the floor with its openings, doors and glass: [{ a, c, n, len, open, doors, glass }].
// The indoor walls, the glass entrances, the shell and the camera all ask for the same floor and route in
// the same frame: the last few answers are kept (until the layout changes).
const cache = [];
export function perimeter(floor, route = null) {
  const hit = cache.find((c) => c.floor === floor && c.route === route && c.v === layoutVersion);
  if (hit) return hit.runs;
  const base = perimeterRuns(floor);
  // each entrance / exit start point belongs to the one wall nearest it
  const own = base.map(() => []);
  for (const a of anchorPlaces) {
    if (a.floor !== floor || !isDoorway(a)) continue;
    let best = -1, bd = 1.4;
    base.forEach((r, i) => { const d = segDist([a.x, a.y], r.a, r.c); if (d < bd) { bd = d; best = i; } });
    if (best >= 0) own[best].push(a);
  }
  const runs = base.map((r, i) => {
    const open = openingsOf(r, floor, route, own[i]);
    return { ...r, open, doors: doorsOf(r, open, floor, route, own[i]), glass: glassOf(r, open, floor) };
  });
  cache.unshift({ floor, route, v: layoutVersion, runs });
  cache.length = Math.min(cache.length, 6);
  return runs;
}

// Point at distance s along a run.
export const runAt = (r, s) => [r.a[0] + ((r.c[0] - r.a[0]) * s) / r.len, r.a[1] + ((r.c[1] - r.a[1]) * s) / r.len];

// The complement of a list of intervals on [0, len].
export function gaps(iv, len) {
  const out = []; let s = 0;
  for (const [a, b] of iv) { if (a - s > 0.02) out.push([s, a]); s = Math.max(s, b); }
  if (len - s > 0.02) out.push([s, len]);
  return out;
}
// Solid stretches (no way through): everything but the doors. Glass is solid too.
export const solidsOf = (r) => gaps(r.doors, r.len);
// Masonry: everything but the glass.
export const wallsOf = (r) => gaps(r.glass, r.len);

// The glass and doors of the canonical runs that lie on a given line (another wall built along the same
// edge, e.g. the outdoor shell 12 cm proud of the plate): intervals along that line.
export function onLine(runs, a, c, n, key = 'glass', tol = 0.3) {
  const L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, dir = [(c[0] - a[0]) / L, (c[1] - a[1]) / L];
  const along = (p) => (p[0] - a[0]) * dir[0] + (p[1] - a[1]) * dir[1];
  const across = (p) => (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1];
  const iv = [];
  for (const r of runs) {
    if (r.n[0] !== n[0] || r.n[1] !== n[1]) continue;
    if (Math.abs(across(r.a)) > tol) continue;
    for (const [s0, s1] of r[key]) {
      const p = along(runAt(r, s0)), q = along(runAt(r, s1));
      const lo = Math.max(0, Math.min(p, q)), hi = Math.min(L, Math.max(p, q));
      if (hi - lo > 0.02) iv.push([lo, hi]);
    }
  }
  return merge(iv, 0.05);
}

// Named entrances: the admin's entrance / exit start points, matched to the door nearest them (within
// 3 units). Returns Map(doorKey -> place) where doorKey = `${runIndex}:${doorIndex}`.
export function namedDoors(runs, floor) {
  const named = new Map();
  for (const a of anchorPlaces) {
    if (a.floor !== floor || !isDoorway(a)) continue;
    let best = null;
    runs.forEach((r, i) => r.doors.forEach(([d0, d1], j) => {
      const m = runAt(r, (d0 + d1) / 2), d = Math.hypot(m[0] - a.x, m[1] - a.y);
      if (d < 3 && (!best || d < best.d)) best = { d, key: `${i}:${j}` };
    }));
    if (best && (!named.has(best.key) || named.get(best.key).d > best.d)) named.set(best.key, { ...a, d: best.d });
  }
  return named;
}

// The covered forecourt of a main portico: its rectangle outside the building and where its pillars stand
// (Exterior.jsx draws it; the camera keeps clear of the pillars).
export function forecourt(o) {
  // which edge touches the building (the back of the portico)
  const onB = (x, y) => plates.some((p) => p.floor === o.floor && x > p.x0 && x < p.x1 && y > p.y0 && y < p.y1);
  const back = onB((o.x0 + o.x1) / 2, o.y1 + 0.3) ? 'N' : onB((o.x0 + o.x1) / 2, o.y0 - 0.3) ? 'S' : onB(o.x0 - 0.3, (o.y0 + o.y1) / 2) ? 'W' : 'E';
  // Only the part outside the building is the forecourt: the admin's portico runs a little way into the
  // floor plate, and the building's front (its glass, cinematic/Entrances.jsx) stands on the plate edge.
  const own = plates.filter((p) => p.floor === o.floor && p.x1 > o.x0 && p.x0 < o.x1 && p.y1 > o.y0 && p.y0 < o.y1);
  let { x0, x1, y0, y1 } = o;
  if (own.length) {
    if (back === 'N') y1 = Math.min(y1, ...own.map((p) => p.y0)) - 0.12;
    if (back === 'S') y0 = Math.max(y0, ...own.map((p) => p.y1)) + 0.12;
    if (back === 'E') x1 = Math.min(x1, ...own.map((p) => p.x0)) - 0.12;
    if (back === 'W') x0 = Math.max(x0, ...own.map((p) => p.x1)) + 0.12;
  }
  const w = Math.max(0.2, x1 - x0), d = Math.max(0.2, y1 - y0), horiz = back === 'N' || back === 'S';
  const n = Math.max(2, Math.round((horiz ? w : d) / 2.6));
  const pillars = Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n; return horiz ? [x0 + t * w, back === 'N' ? y0 : y1] : [back === 'E' ? x0 : x1, y0 + t * d]; });
  return { x0, x1, y0, y1, back, pillars };
}
