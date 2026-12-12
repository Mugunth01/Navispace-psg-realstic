// Every route from every entrance to every block must stay on corridors / open halls:
// never through another (walled) room, never over a lawn or courtyard, never off the
// building floor or a paved outdoor path.
import { it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout, anchorPlaces } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { routeOnFloor } from '../utils/routing.js';

configureLayout(seed);
const model = buildModel(toBundle(seed, 'sample'));
const units = Object.values(model.unitsByFloor).flat().filter((u) => u.mapped);
const OPEN = /waiting|holding area|resuscitation|billing counters|emergency reception/i;   // same as HospitalRooms OPEN_RE
const rect = (o) => ({ x0: o.x, x1: o.x + o.w, y0: -o.z - o.d, y1: -o.z, name: o.name_en || o.name });
const closed = seed.rooms.filter((r) => !OPEN.test(r.name_en)).map(rect);
const floorish = seed.outdoor.filter((o) => ['plate', 'portico', 'ramp', 'driveway', 'path'].includes(o.kind)).map(rect);
const green = seed.outdoor.filter((o) => ['lawn', 'courtyard'].includes(o.kind)).map(rect);
const inside = (p, r, m = 0.15) => p[0] > r.x0 + m && p[0] < r.x1 - m && p[1] > r.y0 + m && p[1] < r.y1 - m;

it('routes never cut through rooms, gardens or off the floor', () => {
  const bad = new Set();
  for (const a of anchorPlaces) for (const u of units) {
    const path = routeOnFloor(u.floor, model.placeById.get(a.id), u, model.unitsByFloor[u.floor]);
    if (!path) continue;
    for (let i = 1; i < path.length; i++) {
      const [p, q] = [path[i - 1], path[i]], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      for (let t = 0; t <= L; t += 0.2) {
        const pt = [p[0] + (q[0] - p[0]) * t / L, p[1] + (q[1] - p[1]) * t / L];
        for (const r of closed) if (r.name !== u.name && inside(pt, r)) bad.add(`${a.id} -> ${u.name}: through ${r.name}`);
        for (const r of green) if (inside(pt, r)) bad.add(`${a.id} -> ${u.name}: over ${r.name}`);
        if (!floorish.some((r) => inside(pt, r, -0.05))) bad.add(`${a.id} -> ${u.name}: off the floor`);
      }
    }
  }
  expect([...bad]).toEqual([]);
});
