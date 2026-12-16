// Two blocks joined by a road: a visitor in B Block is walked out of B's entrance, along the road,
// in through A Block's main entrance and on to the room — all on the ground floor.
import { it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout, roadLines } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { planJourney } from '../utils/journey.js';

const db = JSON.parse(JSON.stringify(seed));
db.blocks.push({ id: 'B', name_en: 'B Block', storeys: 2, x: 50, z: -12, w: 22, d: 14, sort: 1 });
db.floors.push({ id: 'B1', level: 1, block_id: 'B', name_en: 'B Block · 1st Floor' });
db.walkways.push({ floor_id: 'G', name: 'B corridor', kind: 'corridor', x: 51, z: -5.6, w: 18, d: 1.2 },
  { floor_id: 'G', name: 'B ramp', kind: 'ramp', x: 46.5, z: -5.6, w: 3.6, d: 1.2 },   // not touching the corridor
  { floor_id: 'B1', name: 'B corridor', kind: 'corridor', x: 51, z: -5.6, w: 18, d: 1.2 });
db.start_points.push({ code: 'b-main', floor_id: 'G', kind: 'entrance', name_en: 'Main Entrance (B Block)', x: 50.4, z: -5, direction: 'both', is_main: true, photo_url: '' });
db.rooms.push({ code: 'cardiology', floor_id: 'G', name_en: 'Cardiology', category: 'opd', x: 60, z: -10, w: 4, d: 4.4, door_side: 'S', door_pos: 0.5, door_width: 1, link_group: null, keywords: '', searchable: true });
for (const f of ['G', 'B1']) db.rooms.push({ code: `b-lift-${f}`, floor_id: f, name_en: 'Lift (B)', category: 'lift', x: 66, z: -10, w: 2.4, d: 2.4, door_side: 'S', door_pos: 0.5, door_width: 1, link_group: 'b-lift', keywords: '', searchable: true });
db.rooms.push({ code: 'b-ward', floor_id: 'B1', name_en: 'B Ward', category: 'inpatient', x: 56, z: -10, w: 4, d: 4.4, door_side: 'S', door_pos: 0.5, door_width: 1, link_group: null, keywords: '', searchable: true });
// curved road from B's entrance round to A's main entrance
db.outdoor.push({ floor_id: 'G', kind: 'road', name: 'Campus road', x: -10, z: -8, w: 62, d: 30, points: [[47, -5], [40, 12], [20, 22], [-7, 19]], width: 2.6 });

configureLayout(db);
const model = buildModel(toBundle(db, 'sample'));
const units = Object.values(model.unitsByFloor).flat();
const P = (id) => model.placeById.get(id) || units.find((u) => u.name === id);
const plan = (a, b) => planJourney({ start: P(a), dest: P(b), storesFor: (f) => model.unitsByFloor[f] });
const len = (p) => p.reduce((n, q, i) => n + (i ? Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);

it('makes the roads routable (the seed avenue + the test road)', () => { expect(roadLines.length).toBe(2); });
it('walks from a B Block room to an A Block room along the road', () => {
  const p = plan('Cardiology', 'Billing');
  expect(p.ok).toBe(true);
  expect(p.steps.map((s) => s.type)).toEqual(['walk']);
  const path = p.steps[0].path;
  // passes the road's far bend (around x 20, y -22) — i.e. it really went outside along the road
  expect(path.some(([x, y]) => Math.hypot(x - 20, y + 22) < 4)).toBe(true);
  expect(len(path)).toBeGreaterThan(60);
});
it('goes from A Block up to B Block\'s first floor: road, then B\'s lift', () => {
  const p = plan('main-entrance', 'B Ward');
  expect(p.ok).toBe(true);
  expect(p.steps.map((s) => s.type)).toEqual(['walk', 'lift', 'walk']);
  expect(p.steps[1]).toMatchObject({ from: 'G', to: 'B1' });
});

// Paths drawn outside the blocks are roads: two side-by-side ones (as drawn on the live site)
// join into one network that both blocks' entrances reach.
it('treats side-by-side outside paths as one road between blocks', () => {
  const d = JSON.parse(JSON.stringify(seed));
  d.blocks.push({ id: 'B', name_en: 'B Block', storeys: 2, x: 46.2, z: -30.6, w: 37.3, d: 48.3, sort: 1 });
  d.walkways.push({ floor_id: 'G', name: 'Walking path', kind: 'corridor', x: 64.7, z: -30.2, w: 4.7, d: 48.1 },
    { floor_id: 'G', name: 'Outdoor footpath', kind: 'outdoor', x: 5.9, z: 17.8, w: 77.6, d: 4.5 },
    { floor_id: 'G', name: 'Outdoor footpath', kind: 'outdoor', x: -11.2, z: 21.7, w: 94.8, d: 3.1 });
  d.start_points.push({ code: 'b-main', floor_id: 'G', kind: 'entrance', name_en: 'Main Entrance (B Block)', x: 66.3, z: 15.2, direction: 'both', is_main: true, photo_url: '' });
  configureLayout(d);
  const m = buildModel(toBundle(d, 'sample'));
  const p = planJourney({ start: m.placeById.get('b-main'), dest: m.placeById.get('G-billing-counters'), storesFor: (f) => m.unitsByFloor[f] });
  expect(p.ok).toBe(true);
  expect(p.steps.map((s) => s.type)).toEqual(['walk']);
});
