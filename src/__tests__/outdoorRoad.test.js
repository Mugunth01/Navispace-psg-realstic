// Curved roads (joints from the admin) and walking paths off any floor plate are built without errors.
import { it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout, outdoor } from '../data/floors.js';
import { buildOutdoor, smoothLine } from '../three/Outdoor.jsx';

it('builds a curved road through its joints and paves stray walking paths', () => {
  const db = JSON.parse(JSON.stringify(seed));
  db.outdoor.push({ floor_id: 'G', kind: 'road', name: 'Road', x: -20, z: 30, w: 40, d: 10, points: [[-18, 32], [0, 38], [18, 32]], width: 2.6 });
  db.walkways.push({ floor_id: 'G', name: 'Between blocks', kind: 'corridor', x: 50, z: 0, w: 10, d: 1.2 });
  configureLayout(db);
  expect(outdoor.find((o) => o.kind === 'road').pts).toEqual([[-18, -32], [0, -38], [18, -32]]);
  const line = smoothLine([[-18, -32], [0, -38], [18, -32]]);
  expect(line.length).toBeGreaterThan(10);
  expect(line[0]).toEqual([-18, -32]);
  const g = buildOutdoor('G');
  expect(g.ground.getAttribute('position').count).toBeGreaterThan(1000);
});
