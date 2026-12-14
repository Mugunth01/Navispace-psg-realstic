// A room whose door opens into a hall or corridor is reached through THAT hall: the route must not
// go round to another path that ends a little nearer the door (the "walks past the door" bug).
import { it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout, walkRects } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { planJourney } from '../utils/journey.js';

configureLayout(seed);
const m = buildModel(toBundle(seed, 'sample'));
const inR = (p, w, e = 0.02) => p[0] >= w.x0 - e && p[0] <= w.x1 + e && p[1] >= w.y0 - e && p[1] <= w.y1 + e;

it('joins every door to the walkway it opens into', () => {
  const bad = [];
  for (const [f, units] of Object.entries(m.unitsByFloor)) for (const u of units) {
    if (!u.door || !u.spur) continue;
    const own = walkRects.filter((w) => w.floor === f && inR(u.door, w, 0));
    if (own.length && !own.some((w) => inR(u.spur, w))) bad.push(u.name);
  }
  expect(bad).toEqual([]);
});

it('walks straight into OPD (MDC) Room 1 from the waiting hall', () => {
  const p = planJourney({ start: m.placeById.get('main-entrance'), dest: m.placeById.get('G-opd-mdc-room-1'), storesFor: (f) => m.unitsByFloor[f] });
  const path = p.steps[0].path;
  expect(Math.max(...path.map((q) => q[1]))).toBeLessThan(1.7);   // never goes north of the room and back
});
