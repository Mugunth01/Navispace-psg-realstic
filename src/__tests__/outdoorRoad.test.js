// @vitest-environment-options { "url": "http://localhost/?look=realistic" }
// Curved roads (joints from the admin) and walking paths off any floor plate are built without errors.
// Run in the realistic look: the cinematic look draws no vehicles (see cinematic.test.js).
import { it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout, outdoor } from '../data/floors.js';
import { buildOutdoor, smoothLine } from '../three/Outdoor.jsx';

it('builds a curved road through its joints and paves stray walking paths', () => {
  const db = JSON.parse(JSON.stringify(seed));
  db.outdoor.push({ floor_id: 'G', kind: 'road', name: 'Road', x: -20, z: 30, w: 40, d: 10, points: [[-18, 32], [0, 38], [18, 32]], width: 2.6 });
  db.walkways.push({ floor_id: 'G', name: 'Between blocks', kind: 'corridor', x: 50, z: 0, w: 10, d: 1.2 });
  configureLayout(db);
  expect(outdoor.find((o) => o.kind === 'road' && o.name === 'Road').pts).toEqual([[-18, -32], [0, -38], [18, -32]]);
  const line = smoothLine([[-18, -32], [0, -38], [18, -32]]);
  expect(line.length).toBeGreaterThan(10);
  expect(line[0]).toEqual([-18, -32]);
  const g = buildOutdoor('G');
  expect(g.ground.getAttribute('position').count).toBeGreaterThan(1000);
});

it('fills a parking area with the vehicles asked for', () => {
  const db = JSON.parse(JSON.stringify(seed));
  db.outdoor.push({ floor_id: 'G', kind: 'parking', name: 'Visitor parking', x: 60, z: 0, w: 12, d: 8, meta: { car: 6, ambulance: 1, bike: 10, scooty: 5 } });
  configureLayout(db);
  const withCars = buildOutdoor('G').ground.getAttribute('position').count;
  db.outdoor.at(-1).meta = null;
  configureLayout(db);
  const empty = buildOutdoor('G').ground.getAttribute('position').count;
  // every vehicle adds boxes (36 vertices each): 7 four-wheelers x 7 boxes + 15 two-wheelers x 5 boxes at least
  expect(withCars - empty).toBeGreaterThan((7 * 7 + 15 * 5) * 36 - 2000);
});
