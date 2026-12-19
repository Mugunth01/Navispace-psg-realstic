// What the admin adds shows correctly in 3D: a new balcony's gallery sides, staff rooms' doors, the
// billing hall's counter rooms, and the stairwell opening that keeps a stair climb under the ceiling.
import { it, expect } from 'vitest';
import live from '../data/livePlan.json';
import { configureLayout, walkRects, stairs } from '../data/floors.js';
import { toBundle } from '../data/api/index.js';
import { buildModel } from '../data/model.js';
import { halls, CEIL_H } from '../three/cinematic/walls.js';
import { buildInterior } from '../three/cinematic/Interior.jsx';
import { counterBooths, isCounterRoom } from '../three/HospitalRooms.jsx';

const plan = () => JSON.parse(JSON.stringify(live));

it("draws a new admin balcony's gallery on the side the admin shows ticked", () => {
  const db = plan();
  // "+ Balcony" in the admin saves { open: 'S', elev: 1.35 } until a side is ticked
  db.outdoor.push({ id: 't-bal', floor_id: 'G', kind: 'balcony', name: 'Balcony', x: 30, z: -40, w: 8, d: 1.2, points: null, width: null, meta: { open: 'S', elev: 1.35 } });
  configureLayout(db);
  const h = halls('G').find((x) => Math.abs(x.x0 - 30) < 0.01);
  expect(h.sides).toBe('S');
  // the hall the live plan already has keeps its four sides
  expect(halls('G').some((x) => x.sides === 'NSEW')).toBe(true);
});

it('gives staff rooms (Restricted Room, Power Room) a door but no route', () => {
  const db = plan();
  configureLayout(db);
  const model = buildModel(toBundle(db, 'sample'));
  const units = Object.values(model.unitsByFloor).flat();
  for (const name of ['Restricted Room', 'Power Room']) {
    const u = units.find((x) => x.name === name);
    expect(u.decor).toBe(true);
    expect(u.mapped).toBe(false);
    expect(Array.isArray(u.door)).toBe(true);
  }
});

it('splits the billing hall into counter rooms and keeps the corridor through it open', () => {
  const db = plan();
  configureLayout(db);
  const model = buildModel(toBundle(db, 'sample'));
  const hall = model.unitsByFloor.G.find((x) => /billing counters/i.test(x.name || ''));
  expect(isCounterRoom(hall)).toBe(true);
  const r = { d: hall, x0: hall.x - hall.w / 2, x1: hall.x + hall.w / 2, y0: hall.y - hall.d / 2, y1: hall.y + hall.d / 2 };
  const booths = counterBooths(r);
  expect(booths.length).toBeGreaterThanOrEqual(2);
  const corridors = walkRects.filter((w) => w.floor === 'G' && w.kind !== 'outdoor');
  for (const b of booths) for (const w of corridors) {
    const ox = Math.min(b.x1, w.x1) - Math.max(b.x0, w.x0), oy = Math.min(b.y1, w.y1) - Math.max(b.y0, w.y0);
    expect(ox > 0.2 && oy > 0.2).toBe(false);            // no booth stands in a walking path (edges may touch)
  }
});

it('opens the ceiling over a staircase into a shaft, so a climb stays indoors', () => {
  const db = plan();
  db.blocks.push({ id: 'T', name_en: 'Test Block', name_ta: '', storeys: 2, x: 52, z: -50, w: 20, d: 14, sort: 9 });
  db.floors.push({ id: 'T1', level: 1, block_id: 'T', name_en: 'Test Block 1st Floor', name_ta: '' });
  db.outdoor.push({ id: 't-plate', floor_id: 'G', kind: 'plate', name: 'Test Block', x: 52, z: -50, w: 20, d: 14, points: null, width: null, meta: null });
  db.walkways.push({ id: 't-cor', floor_id: 'G', name: 'Test corridor', kind: 'corridor', x: 52.4, z: -43.75, w: 19.2, d: 1.5 });
  db.rooms.push({ id: 't-st', code: 't-stairs', floor_id: 'G', name_en: 'Staircase', name_ta: '', category: 'stairs', x: 60, z: -49.8, w: 4, d: 3, door_side: 'S', door_pos: 0.5, door_width: null, link_group: 't-stairs', keywords: '', searchable: true, room_no: null });
  configureLayout(db);
  const st = stairs.find((s) => s.id === 't-stairs');
  const g = buildInterior('G', []);
  const pos = g.low.getAttribute('position').array;
  let cap = 0, under = 0;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const inside = x > st.x - st.w / 2 + 0.01 && x < st.x + st.w / 2 - 0.01 && y > st.y - st.d / 2 + 0.01 && y < st.y + st.d / 2 - 0.01;
    const onRect = x > st.x - st.w / 2 - 0.01 && x < st.x + st.w / 2 + 0.01 && y > st.y - st.d / 2 - 0.01 && y < st.y + st.d / 2 + 0.01;
    if (onRect && Math.abs(z - (CEIL_H + 0.9)) < 1e-4) cap++;
    if (inside && Math.abs(z - CEIL_H) < 1e-4) under++;
  }
  expect(cap).toBe(6);       // the shaft's own ceiling, one level up
  expect(under).toBe(0);     // no ceiling across the stairs at the ordinary height
  const sides = g.sides.getAttribute('position').array;
  let shaft = 0;
  for (let i = 0; i < sides.length; i += 3) {
    const x = sides[i], y = sides[i + 1], z = sides[i + 2];
    const onEdge = x > st.x - st.w / 2 - 0.01 && x < st.x + st.w / 2 + 0.01 && y > st.y - st.d / 2 - 0.01 && y < st.y + st.d / 2 + 0.01;
    if (onEdge && Math.abs(z - (CEIL_H + 0.9)) < 1e-4) shaft++;
  }
  expect(shaft).toBe(4 * 3);  // the shaft's four walls reach the shaft ceiling (two triangles each, three top corners)
});
