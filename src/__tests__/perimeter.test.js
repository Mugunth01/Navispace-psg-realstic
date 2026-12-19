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
