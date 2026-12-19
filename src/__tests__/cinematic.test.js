// The cinematic look (the default on this branch): architecture, gardens and parked vehicles, and the game camera's wall test.
import { it, expect } from 'vitest';
import seed from '../data/hospitalSeed.json';
import { configureLayout, outdoor } from '../data/floors.js';
import { buildOutdoor } from '../three/Outdoor.jsx';
import { CINEMATIC } from '../three/realistic/look.js';
import { wallSegments, clearAlong, pushOff, upperWalls, subtractRect, CEIL_H } from '../three/cinematic/walls.js';

it('is the default look', () => { expect(CINEMATIC).toBe(true); });

it('parks the vehicles the admin asked for: models on the High tier, simple shapes on the Low tier', () => {
  const db = JSON.parse(JSON.stringify(seed));
  db.outdoor.push({ floor_id: 'G', kind: 'parking', name: 'Visitor parking', x: 60, z: 0, w: 12, d: 8, meta: { car: 6, ambulance: 1, bike: 10, scooty: 5 } });
  configureLayout(db);
  const high = buildOutdoor('G', false, true), low = buildOutdoor('G', false, false);
  const count = (k) => high.vehicles.filter((v) => v[0] === k).length;
  expect(count('veh_car_sedan')).toBe(6);
  expect(count('veh_ambulance')).toBe(1);
  expect(count('veh_scooter')).toBe(15);
  db.outdoor.at(-1).meta = null;
  configureLayout(db);
  const empty = buildOutdoor('G', false, false);
  // the Low tier draws them into the ground mesh: many more vertices than the painted bays alone
  expect(low.ground.getAttribute('position').count - empty.ground.getAttribute('position').count).toBeGreaterThan(2000);
});

it('stops the camera in front of a wall and lets it through a doorway', () => {
  const db = JSON.parse(JSON.stringify(seed));
  configureLayout(db);
  const rooms = [
    { id: 'a', name: 'Room A', x: 0, y: 0, w: 4, d: 4, door: [0, -2] },        // door on its south wall
  ];
  const walls = wallSegments(rooms, 'G');
  expect(walls.filter((w) => !w.door).length).toBeGreaterThanOrEqual(5);    // N, E, W + the south wall either side of the door
  expect(walls.filter((w) => w.door).length).toBe(1);
  // from inside the room straight out through the north wall: stopped before it
  const hit = clearAlong(walls, 0, 0, 0, 5);
  expect(hit.t).toBeLessThan(0.4);
  expect(hit.door).toBe(false);
  // out through the doorway: not stopped, but it is a doorway
  const out = clearAlong(walls, 0, 0, 0, -5);
  expect(out.t).toBe(1);
  expect(out.door).toBe(true);
  // a point hugging the east wall is pushed off it
  const p = pushOff(walls, { x: 1.9, y: 0 }, 0.14);
  expect(p.x).toBeLessThan(1.8);
});

it('builds upper walls up to the ceiling and cuts the hall out of the ceiling', () => {
  const rooms = [{ id: 'a', name: 'Room A', x: 0, y: 0, w: 4, d: 4, door: [0, -2] }];
  const b = upperWalls(rooms, 'G');
  const zs = b.pos.filter((_, i) => i % 3 === 2);
  expect(Math.max(...zs)).toBeCloseTo(CEIL_H, 5);
  const parts = subtractRect({ x0: 0, x1: 10, y0: 0, y1: 10 }, { x0: 2, x1: 4, y0: 2, y1: 4 });
  const area = parts.reduce((n, q) => n + (q.x1 - q.x0) * (q.y1 - q.y0), 0);
  expect(area).toBeCloseTo(100 - 4, 5);
  expect(outdoor.length).toBeGreaterThan(0);
});
