// The route line must never pass over furniture (chairs in waiting halls, counters …).
import { it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout, anchorPlaces, walkwaySegments } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { routeOnFloor } from '../utils/routing.js';
import { buildFurniture, graphEdges } from '../three/HospitalRooms.jsx';

configureLayout(seed);
const model = buildModel(toBundle(seed, 'sample'));
const units = Object.values(model.unitsByFloor).flat().filter((u) => u.mapped);
const rooms = units.map((d) => ({ d, x0: d.x - d.w / 2 + 0.05, x1: d.x + d.w / 2 - 0.05, y0: d.y - d.d / 2 + 0.05, y1: d.y + d.d / 2 - 0.05 }));
const items = buildFurniture(rooms, graphEdges('G'));

it('route never runs over furniture', () => {
  const hits = new Set();
  for (const a of anchorPlaces) for (const u of units) {
    const path = routeOnFloor('G', model.placeById.get(a.id), u, model.unitsByFloor.G);
    if (!path) continue;
    for (let i = 1; i < path.length; i++) {
      const [p, q] = [path[i - 1], path[i]], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const near = items.filter(([fx, fy]) => fx > Math.min(p[0], q[0]) - 1 && fx < Math.max(p[0], q[0]) + 1 && fy > Math.min(p[1], q[1]) - 1 && fy < Math.max(p[1], q[1]) + 1);
      for (let t = 0; t <= L; t += 0.1) {
        const x = p[0] + (q[0] - p[0]) * t / L, y = p[1] + (q[1] - p[1]) * t / L;
        for (const [fx, fy, , sx, sy] of near) if (Math.hypot(fx - x, fy - y) < Math.max(sx, sy) / 2 + 0.12) hits.add(`${u.name} @${fx.toFixed(1)},${fy.toFixed(1)}`);
      }
    }
  }
  expect([...hits].slice(0, 20)).toEqual([]);
}, 120000);
