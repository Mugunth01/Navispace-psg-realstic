// A second building block with upper floors, as the admin builds it: lifts and stairs linked
// across floors; a route from the ground floor to an upper floor, and between two blocks' upper floors.
import { it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout, lifts, stairCores } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { planJourney } from '../utils/journey.js';

const db = JSON.parse(JSON.stringify(seed));
const B = { id: 'B', name_en: 'B Block', storeys: 3, x: 50, z: -10, w: 20, d: 10, sort: 1 };
db.blocks.push(B);
db.floors.push({ id: 'B1', level: 1, block_id: 'B', name_en: 'B Block · 1st Floor' }, { id: 'B2', level: 2, block_id: 'B', name_en: 'B Block · 2nd Floor' },
  { id: 'A1', level: 1, block_id: 'A', name_en: 'A Block · 1st Floor' });
const room = (code, floor, name, category, x, z, w, d, side, link) => ({ code, floor_id: floor, name_en: name, category, x, z, w, d, door_side: side, door_pos: 0.5, door_width: 1, link_group: link || null, keywords: '', searchable: true });
const walk = (floor, name, x, z, w, d) => ({ floor_id: floor, name, kind: 'corridor', x, z, w, d });
// ground: a path from the psychiatry wing corridor east into block B, then B's own corridor
db.walkways.push(walk('G', 'Path to B', 40, -10.5, 12, 1.2), walk('G', 'B corridor', 51, -10.5, 18, 1.2));
for (const f of ['B1', 'B2']) db.walkways.push(walk(f, 'B corridor', 51, -10.5, 18, 1.2));
for (const f of ['G', 'B1', 'B2']) db.rooms.push(room(`b-lift-${f}`, f, 'Lift (B)', 'lift', 52, -9.3, 2, 2, 'N', 'b-lift'), room(`b-stairs-${f}`, f, 'Stairs (B)', 'stairs', 66, -9.3, 2.5, 2, 'N', 'b-stairs'));
db.rooms.push(room('cardiac-opd', 'B2', 'Cardiac OPD', 'opd', 58, -9.3, 4, 3, 'N'));
db.rooms.push(room('b1-ward', 'B1', 'B1 Ward', 'inpatient', 63, -9.3, 2.5, 3, 'N'));
// A block first floor over the lobby lift
db.walkways.push(walk('A1', 'A1 corridor', -8.53, 5, 2.89, 6));
db.rooms.push({ ...db.rooms.find((r) => r.code === 'lobby-lift'), code: 'lobby-lift-a1', floor_id: 'A1', link_group: 'lobby-lift' });
db.rooms.find((r) => r.code === 'lobby-lift').link_group = 'lobby-lift';
db.rooms.push(room('a1-office', 'A1', 'A1 Office', 'services', -5.6, 6, 2, 2, 'W'));

configureLayout(db);
const model = buildModel(toBundle(db, 'sample'));
const units = Object.values(model.unitsByFloor).flat();
const P = (id) => model.placeById.get(id) || units.find((u) => u.store?.code === id || u.code === id || u.id === id) || units.find((u) => u.name === { 'cardiac-opd': 'Cardiac OPD', 'b1-ward': 'B1 Ward', 'a1-office': 'A1 Office' }[id]);
const plan = (a, b, mode) => planJourney({ start: P(a), dest: P(b), mode, storesFor: (f) => model.unitsByFloor[f] });

it('links lifts and stairs across a block\'s floors', () => {
  expect(lifts.find((l) => l.group === 'b-lift').floors).toEqual(['G', 'B1', 'B2']);
  expect(lifts.find((l) => l.group === 'lobby-lift').floors).toEqual(['G', 'A1']);
  expect(stairCores.find((s) => s.group === 'b-stairs').floors).toEqual(['G', 'B1', 'B2']);
});
it('routes from the main entrance to an upper floor of another block by lift', () => {
  const p = plan('main-entrance', 'cardiac-opd');
  expect(p.ok).toBe(true);
  expect(p.steps.map((s) => s.type)).toEqual(['walk', 'lift', 'walk']);
  expect(p.steps[1]).toMatchObject({ from: 'G', to: 'B2' });
});
it('takes the stairs when they are clearly nearer, and stairs-only mode works', () => {
  const p = plan('main-entrance', 'b1-ward', 'stairs');
  expect(p.ok).toBe(true);
  expect(p.steps[1]).toMatchObject({ type: 'stairs', from: 'G', to: 'B1' });
});
it('goes down one block and up another via the ground floor', () => {
  const p = plan('a1-office', 'cardiac-opd');
  expect(p.ok).toBe(true);
  expect(p.steps.map((s) => s.type)).toEqual(['walk', 'lift', 'walk', 'lift', 'walk']);
  expect(p.steps[1]).toMatchObject({ from: 'A1', to: 'G' });
  expect(p.steps[3]).toMatchObject({ from: 'G', to: 'B2' });
});
