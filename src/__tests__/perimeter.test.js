// The cinematic look closes every building with outer walls: from the floor plates, with openings
// wherever people walk through. Checked on the live map snapshot (19 Dec 2026).
import { it, expect } from 'vitest';
import live from '../data/livePlan.json';
import { configureLayout, plates, walkwaySegments, anchorPlaces } from '../data/floors.js';
import { perimeter, solidsOf } from '../three/cinematic/perimeter.js';

it('walls the outside of every building on the ground floor, leaving the walking lines open', () => {
  configureLayout(live);
  const runs = perimeter('G');
  expect(runs.length).toBeGreaterThan(20);
  const total = runs.reduce((n, r) => n + r.len, 0), open = runs.reduce((n, r) => n + r.open.reduce((m, [a, b]) => m + b - a, 0), 0);
  expect(open / total).toBeLessThan(0.35);                 // mostly wall
  expect(runs.filter((r) => r.open.length).length).toBeGreaterThan(5);   // several entrances
  // no walking line passes through a solid stretch
  const bad = [];
  for (const r of runs) for (const [s0, s1] of solidsOf(r)) {
    const A = [r.a[0] + ((r.c[0] - r.a[0]) * s0) / r.len, r.a[1] + ((r.c[1] - r.a[1]) * s0) / r.len];
    const B = [r.a[0] + ((r.c[0] - r.a[0]) * s1) / r.len, r.a[1] + ((r.c[1] - r.a[1]) * s1) / r.len];
    for (const [p, q] of walkwaySegments('G')) {
      const d1 = (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]), d2 = (B[0] - A[0]) * (q[1] - A[1]) - (B[1] - A[1]) * (q[0] - A[0]);
      const d3 = (q[0] - p[0]) * (A[1] - p[1]) - (q[1] - p[1]) * (A[0] - p[0]), d4 = (q[0] - p[0]) * (B[1] - p[1]) - (q[1] - p[1]) * (B[0] - p[0]);
      if (d1 * d2 < -1e-9 && d3 * d4 < -1e-9) bad.push([p, q]);
    }
  }
  expect(bad).toEqual([]);
  // walls exist on the upper floors too (whole plate outlines)
  expect(plates.some((p) => p.floor === 'C1')).toBe(true);
  expect(perimeter('C1').length).toBeGreaterThanOrEqual(4);
  expect(anchorPlaces.length).toBe(10);
});

// Glass entrances (19 Dec, evening): every way in is a glass bay with sliding doors where people cross.
import { onPlates, plateJoins, entrances, onIndoorRamp } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { planJourney } from '../utils/journey.js';
import { trimDoorLink } from '../utils/routing.js';
import { runAt, wallsOf, namedDoors, ENTRY_H } from '../three/cinematic/perimeter.js';
import { perimeterSegments, clearAlong } from '../three/cinematic/walls.js';

it('joins two wings where a room stands in the gap between their plates', () => {
  configureLayout(live);
  expect(plateJoins.filter((j) => j.floor === 'G' && !j.ramp).length).toBe(3);
  // Lift2 (west entrance) and the MRI power room were outside the plates; now they are inside a building
  const room = (code) => live.rooms.find((r) => r.code === code);
  for (const code of ['lift2-2', 'power-room-mri']) {
    const r = room(code); expect(r).toBeTruthy();
    expect(onPlates('G', r.x + r.w / 2, -r.z - r.d / 2)).toBe(true);
  }
});

it('counts the ramp between the spine and the lab link as inside the building (ceiling, walls, no gates)', () => {
  configureLayout(live);
  const ramps = plateJoins.filter((j) => j.ramp);
  expect(ramps.length).toBe(1);                                     // the A block ramp, drawn twice (walkway + outdoor) = one
  const e = live.start_points.find((p) => p.code === 'ramp-entrance');
  expect(onIndoorRamp('G', e.x, -e.z)).toBe(true);                 // no entrance gate is drawn on it
  expect(onPlates('G', 3, 19.5)).toBe(true);                        // the middle of the ramp is indoors
});

it('puts sliding doors where people cross, glass round them, and every named entrance on a door', () => {
  configureLayout(live);
  const runs = perimeter('G');
  const doors = runs.flatMap((r) => r.doors.map((d) => ({ r, d })));
  expect(doors.length).toBeGreaterThanOrEqual(15);
  for (const { r, d } of doors) {
    expect(d[1] - d[0]).toBeGreaterThan(0.3);
    expect(r.glass.some(([g0, g1]) => g0 <= d[0] + 1e-6 && g1 >= d[1] - 1e-6)).toBe(true);    // every door sits in glass
  }
  // no glass, no masonry gap: the walls and the glass together cover each run exactly
  for (const r of runs) {
    const w = wallsOf(r).reduce((n, [a, b]) => n + b - a, 0), g = r.glass.reduce((n, [a, b]) => n + b - a, 0);
    expect(Math.abs(w + g - r.len)).toBeLessThan(0.05);
  }
  // the admin's entrances: all but the one drawn in the middle of C Block land on a door
  const named = [...namedDoors(runs, 'G').values()].map((p) => p.id);
  expect(named.length).toBeGreaterThanOrEqual(entrances.filter((e) => e.floor === 'G').length - 1);
  // the main portico's front is glass from end to end
  const front = runs.find((r) => r.n[1] === -1 && Math.abs(r.a[1] + 17.41) < 0.05 && r.a[0] < -15);
  expect(front).toBeTruthy();
  const xs = front.glass.map(([a, b]) => [runAt(front, a)[0], runAt(front, b)[0]]);
  expect(xs.some(([a, b]) => a <= -11.3 && b >= -5.5)).toBe(true);
});

it('centres the doors on the route, so the guide walks through the middle of them', () => {
  configureLayout(live);
  const model = buildModel(toBundle(live, 'sample'));
  for (const [from, to] of [['west-portico', 'G-pharmacy'], ['emergency-entrance', 'G-emergency-registration'], ['ramp-entrance', 'G-cardio']]) {
    const plan = planJourney({ start: model.placeById.get(from), dest: model.placeById.get(to), storesFor: (f) => model.unitsByFloor[f] });
    expect(plan.ok).toBe(true);
    const route = trimDoorLink(plan.steps[0].path);
    const runs = perimeter('G', route);
    let crossings = 0;
    for (const r of runs) {
      const L = r.len, dir = [(r.c[0] - r.a[0]) / L, (r.c[1] - r.a[1]) / L];
      for (let i = 1; i < route.length; i++) {
        const p = route[i - 1], q = route[i], ap = (p[0] - r.a[0]) * r.n[0] + (p[1] - r.a[1]) * r.n[1], aq = (q[0] - r.a[0]) * r.n[0] + (q[1] - r.a[1]) * r.n[1];
        if (ap * aq > 0 || (ap === 0 && aq === 0)) continue;
        if (Math.abs(ap) < 1e-9 && Math.abs(aq) < 1e-9) continue;
        const t = ap / (ap - aq), x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, s = (x - r.a[0]) * dir[0] + (y - r.a[1]) * dir[1];
        if (s < -0.01 || s > L + 0.01) continue;
        crossings++;
        const d = r.doors.find(([a, b]) => s >= a - 1e-6 && s <= b + 1e-6);
        expect(d, `${from} -> ${to} crosses a wall outside a door`).toBeTruthy();
        expect(Math.abs((d[0] + d[1]) / 2 - s)).toBeLessThan(0.36);
      }
    }
    expect(crossings, `${from} -> ${to}`).toBeGreaterThan(0);
  }
});

it('lets the camera through the sliding doors under their head, and not through the glass', () => {
  configureLayout(live);
  const runs = perimeter('G'), segs = perimeterSegments(runs, -0.08);
  const r = runs.find((x) => x.doors.length && x.glass.some(([a, b]) => b - a > 3));
  const [d0, d1] = r.doors[0], c = runAt(r, (d0 + d1) / 2), m = (d0 + d1) / 2;
  const inP = [c[0] - r.n[0] * 1.2, c[1] - r.n[1] * 1.2], outP = [c[0] + r.n[0] * 1.5, c[1] + r.n[1] * 1.5];
  const through = clearAlong(segs, inP[0], inP[1], outP[0], outP[1]);
  expect(through.t).toBe(1);
  expect(through.head).toBeCloseTo(ENTRY_H, 5);
  // beside the door, in the fixed glass: blocked
  const [g0] = r.glass.find(([a, b]) => a <= d0 && b >= d1);
  if (d0 - g0 > 0.3) {
    const g = runAt(r, (g0 + d0) / 2), a = [g[0] - r.n[0] * 1.2, g[1] - r.n[1] * 1.2], b = [g[0] + r.n[0] * 1.5, g[1] + r.n[1] * 1.5];
    expect(clearAlong(segs, a[0], a[1], b[0], b[1]).t).toBeLessThan(0.6);
  }
  expect(m).toBeGreaterThan(0);
});
